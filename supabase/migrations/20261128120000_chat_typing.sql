-- Migration 2026-11-28: Chat „tippt gerade …“ (supabase/schema/87_chat_typing.sql)
-- Rein additiv: neue Tabelle private.chat_typing und RPC social_chat_poll; social_messages_get bleibt unverändert.
-- Einspielen: ssh claude-pcnico 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < diese Datei

-- =============================================================================
-- 87_chat_typing — „tippt gerade …“ und Lesebestätigungen im Freunde-Chat
-- =============================================================================
-- Lesebestätigungen nutzen das vorhandene messages.read_at (gesetzt von social_messages_mark_read).
--
-- „tippt gerade“: bewusst NICHT über den gemeinsamen Realtime-Kanal 'spioniro-social' – dort lesen alle angemeldeten
-- Clients mit, wer wem schreibt. Stattdessen ein privater Status je (Schreibender, Empfänger) mit kurzer Lebensdauer,
-- den nur der jeweilige Freund abfragen kann.
--
-- social_chat_poll ersetzt im Client die Abfrage social_messages_get im 2-s-Takt des offenen Chats und meldet dabei
-- zugleich den eigenen Tippstatus: eine Kontoprüfung (bcrypt) je Abfrage statt zwei. social_messages_get bleibt
-- unverändert bestehen (ältere Clients). Rein additiv.
-- =============================================================================

create schema if not exists private;

create table if not exists private.chat_typing (
  user_id  uuid not null,                  -- schreibt gerade
  peer_id  uuid not null,                  -- an diesen Freund
  until_at timestamptz not null,           -- gilt bis (kurz, wird beim Tippen erneuert)
  primary key (user_id, peer_id)
);
revoke all on private.chat_typing from public, anon, authenticated;

create or replace function public.social_chat_poll(
  p_username text, p_code text, p_friend_user_id uuid, p_typing boolean default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_msgs jsonb; v_peer boolean;
begin
  v_me := _social_require_account(p_username, p_code);
  if not _social_are_friends(v_me.id, p_friend_user_id) then raise exception 'not friends'; end if;
  if _social_is_blocked(v_me.id, p_friend_user_id) then raise exception 'interaction blocked'; end if;

  -- eigener Status: true = tippt (6 s gültig, wird beim Weitertippen erneuert), false = fertig/abgeschickt, null = unverändert
  if p_typing is true then
    insert into private.chat_typing(user_id, peer_id, until_at) values (v_me.id, p_friend_user_id, now() + interval '6 seconds')
    on conflict (user_id, peer_id) do update set until_at = excluded.until_at;
  elsif p_typing is false then
    delete from private.chat_typing where user_id = v_me.id and peer_id = p_friend_user_id;
  end if;

  select exists (select 1 from private.chat_typing t
                 where t.user_id = p_friend_user_id and t.peer_id = v_me.id and t.until_at > now())
    into v_peer;

  -- dieselbe Auswahl wie social_messages_get (letzte 100 der 24 h), ohne zweite Kontoprüfung
  perform _social_cleanup_expired_messages();
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'sender_id', r.sender_id, 'receiver_id', r.receiver_id, 'text', r.text, 'ciphertext', r.ciphertext,
           'created_at', r.created_at, 'read_at', r.read_at) order by r.id), '[]'::jsonb) into v_msgs
  from (select m.* from messages m
        where ((m.sender_id = v_me.id and m.receiver_id = p_friend_user_id)
            or (m.sender_id = p_friend_user_id and m.receiver_id = v_me.id))
          and m.created_at > now() - interval '24 hours'
        order by m.id desc limit 100) r;

  return jsonb_build_object('messages', v_msgs, 'peer_typing', v_peer);
end $$;

revoke execute on function public.social_chat_poll(text, text, uuid, boolean) from public;
grant execute on function public.social_chat_poll(text, text, uuid, boolean) to anon, authenticated;
