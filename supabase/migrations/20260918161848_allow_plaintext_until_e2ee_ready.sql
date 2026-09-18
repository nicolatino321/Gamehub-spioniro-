-- Allow a temporary plaintext chat only while the recipient has not registered
-- an E2EE public key yet. As soon as that key exists, the server rejects the
-- plaintext RPC and the client retries with the encrypted RPC.

alter table public.messages add column if not exists text text;
alter table public.messages alter column ciphertext drop not null;
alter table public.messages alter column iv drop not null;
alter table public.messages alter column salt drop not null;
alter table public.messages alter column sender_key_id drop not null;
alter table public.messages alter column receiver_key_id drop not null;
alter table public.messages alter column encryption_version drop not null;
alter table public.messages alter column encryption_version drop default;

-- The first E2EE transition assigned version 1 to pre-existing plaintext rows
-- through the temporary column default. They remain plaintext and must not be
-- mistaken for encrypted envelopes.
update public.messages
set encryption_version = null,
    iv = null,
    salt = null,
    sender_key_id = null,
    receiver_key_id = null
where text is not null and ciphertext is null;

alter table public.messages drop constraint if exists messages_payload_check;
alter table public.messages add constraint messages_payload_check check (
  (
    text is not null and char_length(text) between 1 and 300
    and ciphertext is null and iv is null and salt is null
    and sender_key_id is null and receiver_key_id is null and encryption_version is null
  ) or (
    text is null and ciphertext is not null and iv is not null and salt is not null
    and sender_key_id is not null and receiver_key_id is not null and encryption_version = 1
  )
);

create or replace function public.social_message_send(
  p_username text, p_code text, p_receiver_id uuid, p_text text
) returns bigint
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_text text := trim(coalesce(p_text, '')); v_id bigint;
begin
  v_me := _social_require_account(p_username, p_code);
  perform _social_cleanup_expired_messages();
  if not _social_are_friends(v_me.id, p_receiver_id) then raise exception 'not friends'; end if;
  if _social_is_blocked(v_me.id, p_receiver_id) then raise exception 'interaction blocked'; end if;
  if length(v_text) < 1 or length(v_text) > 300 then raise exception 'message must be 1-300 chars'; end if;
  if exists (select 1 from social_e2ee_public_keys k where k.user_id = p_receiver_id) then
    raise exception 'encryption available';
  end if;
  perform _social_rate_limit_check(v_me.id, 'message', 30, interval '1 minute');
  insert into messages (sender_id, receiver_id, text)
    values (v_me.id, p_receiver_id, v_text) returning id into v_id;
  insert into notifications (user_id, type, actor_id, payload)
    values (p_receiver_id, 'message', v_me.id, jsonb_build_object('message_id', v_id));
  return v_id;
end $$;

drop function if exists public.social_messages_get(text, text, uuid, bigint);
create or replace function public.social_messages_get(
  p_username text, p_code text, p_friend_user_id uuid, p_before_id bigint default null
) returns table(
  id bigint, sender_id uuid, receiver_id uuid,
  text text, ciphertext text, iv text, salt text,
  sender_key_id text, receiver_key_id text, encryption_version smallint,
  created_at timestamptz, read_at timestamptz
)
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  perform _social_cleanup_expired_messages();
  if not _social_are_friends(v_me.id, p_friend_user_id) then raise exception 'not friends'; end if;
  if _social_is_blocked(v_me.id, p_friend_user_id) then raise exception 'interaction blocked'; end if;
  return query
  with recent as (
    select m.* from messages m
    where ((m.sender_id = v_me.id and m.receiver_id = p_friend_user_id)
      or (m.sender_id = p_friend_user_id and m.receiver_id = v_me.id))
      and m.created_at > now() - interval '24 hours'
      and (p_before_id is null or m.id < p_before_id)
    order by m.id desc limit 100
  )
  select r.id, r.sender_id, r.receiver_id,
         r.text, r.ciphertext, r.iv, r.salt,
         r.sender_key_id, r.receiver_key_id, r.encryption_version,
         r.created_at, r.read_at
  from recent r order by r.id;
end $$;

revoke execute on function public.social_message_send(text, text, uuid, text) from public;
revoke execute on function public.social_messages_get(text, text, uuid, bigint) from public;
grant execute on function public.social_message_send(text, text, uuid, text) to anon, authenticated;
grant execute on function public.social_messages_get(text, text, uuid, bigint) to anon, authenticated;

notify pgrst, 'reload schema';
