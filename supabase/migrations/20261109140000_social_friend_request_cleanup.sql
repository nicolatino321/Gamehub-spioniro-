-- Social: Mitteilung „Freundschaftsanfrage“ wird gelöscht, sobald die Anfrage beantwortet ist – sonst erschien sie
-- später erneut (z. B. als Popup, wenn eine Spieleinladung eintrifft). Räumt bestehende erledigte Anfrage-Mitteilungen auf.
-- Quelle: supabase/schema/05_social.sql. Idempotent.

create or replace function social_friend_request(
  p_username text, p_code text, p_target_user_id uuid
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_existing friendships%rowtype; v_id uuid;
begin
  v_me := _social_require_account(p_username, p_code);
  if p_target_user_id is null or p_target_user_id = v_me.id then raise exception 'cannot add yourself'; end if;
  if not exists (select 1 from accounts where id = p_target_user_id) then raise exception 'account not found'; end if;
  if _social_is_blocked(v_me.id, p_target_user_id) then raise exception 'interaction blocked'; end if;
  perform _social_rate_limit_check(v_me.id, 'friend_request', 10, interval '1 hour');

  select * into v_existing from friendships
  where (requester_id = v_me.id and addressee_id = p_target_user_id)
     or (requester_id = p_target_user_id and addressee_id = v_me.id)
  for update;

  if found and v_existing.status = 'accepted' then raise exception 'already friends'; end if;
  if found and v_existing.status = 'pending' and v_existing.requester_id = p_target_user_id then
    update friendships set status = 'accepted', updated_at = now() where id = v_existing.id;
    -- Die eigene offene Anfrage-Mitteilung ist damit erledigt → löschen, damit sie nicht erneut aufpoppt
    delete from notifications where user_id = v_me.id and type = 'friend_request'
      and payload->>'friendship_id' = v_existing.id::text;
    insert into notifications (user_id, type, actor_id)
      values (p_target_user_id, 'friend_accepted', v_me.id);
    return v_existing.id;
  end if;
  if found and v_existing.status = 'pending' then return v_existing.id; end if;

  if found then
    update friendships set requester_id = v_me.id, addressee_id = p_target_user_id,
      status = 'pending', created_at = now(), updated_at = now()
    where id = v_existing.id returning id into v_id;
  else
    insert into friendships (requester_id, addressee_id)
      values (v_me.id, p_target_user_id) returning id into v_id;
  end if;
  insert into notifications (user_id, type, actor_id, payload)
    values (p_target_user_id, 'friend_request', v_me.id, jsonb_build_object('friendship_id', v_id));
  return v_id;
end $$;

create or replace function social_friend_respond(
  p_username text, p_code text, p_friendship_id uuid, p_accept boolean
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_friendship friendships%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  select * into v_friendship from friendships where id = p_friendship_id for update;
  if not found or v_friendship.addressee_id <> v_me.id or v_friendship.status <> 'pending' then
    raise exception 'request not found';
  end if;
  if _social_is_blocked(v_me.id, v_friendship.requester_id) then raise exception 'interaction blocked'; end if;
  update friendships set status = case when p_accept then 'accepted' else 'declined' end,
    updated_at = now() where id = p_friendship_id;
  -- Beantwortete Anfrage: Mitteilung löschen, damit sie später (z. B. bei einer Einladung) nicht erneut erscheint
  delete from notifications where user_id = v_me.id and type = 'friend_request'
    and payload->>'friendship_id' = p_friendship_id::text;
  if p_accept then
    insert into notifications (user_id, type, actor_id)
      values (v_friendship.requester_id, 'friend_accepted', v_me.id);
  end if;
end $$;

-- Mitteilungen zu bereits beantworteten oder zurückgezogenen Freundschaftsanfragen entfernen (idempotent)
delete from notifications n where n.type = 'friend_request'
  and not exists (select 1 from friendships f where f.id::text = n.payload->>'friendship_id' and f.status = 'pending');
