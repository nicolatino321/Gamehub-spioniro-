-- Profilbilder in game_rooms-Lobbys (Schätzfragen, 4 Gewinnt …): Avatar-Wert je Mitglied.
-- Wert = Avatar-Key/Emoji oder "custom:<account_id>:<version>" (wie im Account); Darstellung über icons.js.
-- Setzen nur mit eigenem Mitglieds-Token. Idempotent. Quelle: supabase/schema/55_game_rooms.sql
alter table public.game_room_members add column if not exists avatar text;
alter table public.game_room_members drop constraint if exists game_room_members_avatar_len;
alter table public.game_room_members add constraint game_room_members_avatar_len check (avatar is null or char_length(avatar) <= 80);
grant select(avatar) on public.game_room_members to anon, authenticated;

create or replace function public.game_room_set_avatar(p_room_id uuid, p_player_id text, p_member_token uuid, p_avatar text)
returns void language sql security definer set search_path='' as $$
  update public.game_room_members set avatar = nullif(left(trim(coalesce(p_avatar, '')), 80), '')
  where room_id = p_room_id and player_id = p_player_id and member_token = p_member_token
    and avatar is distinct from nullif(left(trim(coalesce(p_avatar, '')), 80), '') $$;
revoke execute on function public.game_room_set_avatar(uuid, text, uuid, text) from public;
grant execute on function public.game_room_set_avatar(uuid, text, uuid, text) to anon, authenticated;
