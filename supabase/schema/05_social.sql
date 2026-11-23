-- =============================================================================
--  ZENTRALE SOCIAL-SCHICHT
-- =============================================================================
--  Die Plattform nutzt eine eigene Account-Anmeldung (Username + 4er-Code) und
--  nicht Supabase Auth. Darum sind alle Social-Tabellen fuer anon/authenticated
--  direkt gesperrt. Ausschliesslich credential-gepruefte RPCs duerfen lesen und
--  schreiben; technische Identitaet ist immer accounts.id.

-- -----------------------------------------------------------------------------
-- Profil, Avatare und Badges
-- -----------------------------------------------------------------------------
create table if not exists avatars (
  id                  text primary key,
  type                text not null check (type in ('emoji', 'image', 'animated')),
  value               text not null,
  name                text not null,
  unlock_requirement  jsonb,
  created_at          timestamptz not null default now()
);

insert into avatars (id, type, value, name) values
  ('frog', 'emoji', '🐸', 'Frosch'),
  ('fox', 'emoji', '🦊', 'Fuchs'),
  ('panda', 'emoji', '🐼', 'Panda'),
  ('monkey', 'emoji', '🐵', 'Affe'),
  ('tiger', 'emoji', '🐯', 'Tiger'),
  ('ghost', 'emoji', '👻', 'Geist'),
  ('robot', 'emoji', '🤖', 'Roboter'),
  ('alien', 'emoji', '👽', 'Alien'),
  ('octopus', 'emoji', '🐙', 'Oktopus'),
  ('lion', 'emoji', '🦁', 'Loewe'),
  ('penguin', 'emoji', '🐧', 'Pinguin'),
  ('wolf', 'emoji', '🐺', 'Wolf'),
  ('unicorn', 'emoji', '🦄', 'Einhorn'),
  ('dragon', 'emoji', '🐲', 'Drache'),
  ('bee', 'emoji', '🐝', 'Biene')
on conflict (id) do update set
  type = excluded.type,
  value = excluded.value,
  name = excluded.name;

-- Breiter, zentral gepflegter Emoji-Katalog. Profilbilder werden nur aus
-- dieser Liste gewählt; freie Texteingabe ist absichtlich nicht vorgesehen.
with catalog(category, emojis) as (values
  ('smile', array['😀','😃','😄','😁','😆','😅','😂','🤣','🙂','🙃','😉','😊','😇','🥰','😘','😋','😛','😜','🤪','🤗','🤭','🤫','🤔','🫡','🤐','😐','😑','😶','😏','😒','🙄','😬','😌','😪','🤤','😴','😷','🤒','🤕','🤠','🥸','🤓','🧐','😕','🫤','😮','😲','🥺','😢','😭','😤','😠','😡','🤯','😳','🥶','🥵','😱','🤗','🫠']::text[]),
  ('animal', array['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🙈','🙉','🙊','🐔','🐧','🐦','🐤','🦆','🦅','🦉','🦇','🐺','🐗','🐴','🦄','🐝','🪲','🐞','🦋','🐌','🐛','🐜','🪰','🪱','🦗','🕷️','🦂','🐢','🐍','🦎','🐙','🦑','🦐','🦀','🐡','🐠','🐟','🐬','🐳','🦈','🐊','🐅','🐆','🦓','🦍','🦧','🐘','🦛','🦏','🐪','🦒','🦘','🦬','🦥','🦦','🦫','🦚','🦜','🦢','🦩']::text[]),
  ('food', array['🍏','🍎','🍐','🍊','🍋','🍌','🍉','🍇','🍓','🫐','🍈','🍒','🍑','🥭','🍍','🥥','🥝','🍅','🥑','🥦','🥬','🥒','🌶️','🫑','🌽','🥕','🫒','🧄','🧅','🥔','🍠','🥐','🥯','🍞','🥖','🥨','🧀','🥚','🍳','🧇','🥞','🥓','🥩','🍗','🌭','🍔','🍟','🍕','🌮','🌯','🥙','🧆','🍣','🍜','🍝','🍦','🍧','🍨','🍩','🍪','🎂','🍰','🧁','🍫','🍬','🍭','☕','🫖','🥤','🧋','🍺','🍷']::text[]),
  ('sport', array['⚽','🏀','🏈','⚾','🥎','🎾','🏐','🏉','🥏','🎱','🪀','🏓','🏸','🏒','🏑','🥍','🏏','🪃','🥅','⛳','🪁','🏹','🎣','🥊','🥋','🎽','🛹','🛼','🛷','⛸️','🥌','🎿','🏂','🏋️','🤸','🏄','🏊','🚴','🏆','🥇','🥈','🥉','🎮','🕹️','🎲','🎯','🎳','♟️','🧩']::text[]),
  ('travel', array['🚗','🚕','🚙','🚌','🚎','🏎️','🚓','🚑','🚒','🚐','🛻','🚚','🚜','🏍️','🛵','🚲','🛴','🚨','🚠','🚂','🚆','🚇','🚊','✈️','🛩️','🛫','🚀','🛸','🚁','⛵','🚤','🛥️','🚢','⚓','🗺️','🗽','🗼','🏰','🏟️','🎡','🎢','⛲','🏖️','🏝️','🏜️','🏕️','⛰️','🏔️','🌋','🌃','🌅','🌄','🌈','🌊']::text[]),
  ('people', array['👋','🤚','🖐️','✋','🖖','👌','🤌','🤏','✌️','🤞','🫰','🤟','🤘','🤙','👈','👉','👆','👇','☝️','👍','👎','✊','👊','🤛','🤜','👏','🙌','🫶','👐','🤲','🤝','🙏','✍️','💅','🤳','💪','🦾','🧠','👀','👁️','👄','🫦','🧑','👩','👨','🧒','👶','🧙','🧚','🧛','🧜','🧝','🦸','🦹','🥷','👷','🧑‍🚀','🧑‍🎨','🧑‍💻','🧑‍🚒']::text[]),
  ('nature', array['🌱','🌿','☘️','🍀','🎍','🪴','🌵','🌴','🌳','🌲','🪵','🌾','🌷','🌹','🥀','🌺','🌸','🌼','🌻','🪻','🍄','🐚','🪨','🌍','🌎','🌏','🌑','🌒','🌓','🌔','🌕','🌖','🌗','🌘','🌙','🌞','🌝','🌛','🌜','☄️','🌠','🌌','☁️','⛅','⛈️','🌤️','🌦️','🌧️','🌨️','🌪️','🌫️','🌬️','💧','☔','🌊']::text[]),
  ('symbol', array['❤️','🩷','🧡','💛','💚','💙','🩵','💜','🤎','🖤','🩶','🤍','💔','❤️‍🔥','❤️‍🩹','💕','💞','💓','💗','💖','💘','💝','💟','☮️','✝️','☪️','🕉️','☯️','☸️','✡️','♾️','⚛️','🆚','💯','‼️','⁉️','❓','❗','⭕','✅','❌','❎','➕','➖','➗','➰','〰️','✔️','☑️','🔘','🔴','🟠','🟡','🟢','🔵','🟣','🟤','⚫','⚪']::text[]),
  ('object', array['⌚','📱','💻','⌨️','🖥️','🖨️','🖱️','📷','📸','🎥','📺','📻','🎙️','🎧','🎤','🎹','🥁','🎷','🎺','🎸','🎻','🪕','🔔','⏰','⌛','💡','🔦','🕯️','🧯','🛒','🎁','🎈','🎉','🎊','🎀','🪄','🔮','🧿','🪬','🎨','🧵','🧶','👑','💍','💎','🔑','🗝️','🛡️','⚔️','🧲','🧪','🔬','🔭','📚','📖','✏️','📝','💰','💳','📦','⚙️','🧸','❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💖','💫','⭐','🌟','✨','⚡','🔥','❄️','☀️','🌙']::text[])
), expanded as (
  select c.category, e.value, e.ordinality
  from catalog c cross join lateral unnest(c.emojis) with ordinality as e(value, ordinality)
)
insert into avatars (id, type, value, name)
select category || '-catalog-' || lpad(ordinality::text, 3, '0'), 'emoji', value, value
from expanded e
where not exists (select 1 from avatars a where a.value = e.value)
on conflict (id) do update set value = excluded.value, name = excluded.name;

insert into avatars (id, type, value, name) values
  ('smile-happy', 'emoji', '😀', 'Fröhlich'),
  ('smile-laugh', 'emoji', '😂', 'Lachen'),
  ('smile-love', 'emoji', '😍', 'Verliebt'),
  ('smile-cool', 'emoji', '😎', 'Cool'),
  ('smile-star', 'emoji', '🤩', 'Begeistert'),
  ('smile-wink', 'emoji', '😉', 'Zwinkern'),
  ('smile-party', 'emoji', '🥳', 'Party'),
  ('smile-think', 'emoji', '🤔', 'Nachdenklich'),
  ('smile-shock', 'emoji', '😱', 'Erschrocken'),
  ('smile-angel', 'emoji', '😇', 'Engel'),
  ('smile-sleep', 'emoji', '😴', 'Müde'),
  ('smile-devil', 'emoji', '😈', 'Frech'),
  ('animal-dog', 'emoji', '🐶', 'Hund'),
  ('animal-cat', 'emoji', '🐱', 'Katze'),
  ('animal-mouse', 'emoji', '🐭', 'Maus'),
  ('animal-rabbit', 'emoji', '🐰', 'Hase'),
  ('animal-bear', 'emoji', '🐻', 'Bär'),
  ('animal-koala', 'emoji', '🐨', 'Koala'),
  ('animal-turtle', 'emoji', '🐢', 'Schildkröte'),
  ('animal-owl', 'emoji', '🦉', 'Eule'),
  ('animal-shark', 'emoji', '🦈', 'Hai'),
  ('animal-dolphin', 'emoji', '🐬', 'Delfin'),
  ('food-pizza', 'emoji', '🍕', 'Pizza'),
  ('food-burger', 'emoji', '🍔', 'Burger'),
  ('food-taco', 'emoji', '🌮', 'Taco'),
  ('food-sushi', 'emoji', '🍣', 'Sushi'),
  ('food-donut', 'emoji', '🍩', 'Donut'),
  ('food-cake', 'emoji', '🎂', 'Torte'),
  ('food-strawberry', 'emoji', '🍓', 'Erdbeere'),
  ('food-banana', 'emoji', '🍌', 'Banane'),
  ('food-watermelon', 'emoji', '🍉', 'Wassermelone'),
  ('food-avocado', 'emoji', '🥑', 'Avocado'),
  ('food-coffee', 'emoji', '☕', 'Kaffee'),
  ('sport-football', 'emoji', '⚽', 'Fußball'),
  ('sport-basketball', 'emoji', '🏀', 'Basketball'),
  ('sport-trophy', 'emoji', '🏆', 'Pokal'),
  ('sport-medal', 'emoji', '🥇', 'Goldmedaille'),
  ('sport-gamepad', 'emoji', '🎮', 'Gamepad'),
  ('sport-target', 'emoji', '🎯', 'Zielscheibe'),
  ('sport-puzzle', 'emoji', '🧩', 'Puzzle'),
  ('sport-chess', 'emoji', '♟️', 'Schach'),
  ('travel-car', 'emoji', '🚗', 'Auto'),
  ('travel-racer', 'emoji', '🏎️', 'Rennwagen'),
  ('travel-rocket', 'emoji', '🚀', 'Rakete'),
  ('travel-plane', 'emoji', '✈️', 'Flugzeug'),
  ('travel-boat', 'emoji', '⛵', 'Segelboot'),
  ('travel-rainbow', 'emoji', '🌈', 'Regenbogen'),
  ('travel-mountain', 'emoji', '🏔️', 'Berg'),
  ('object-fire', 'emoji', '🔥', 'Feuer'),
  ('object-diamond', 'emoji', '💎', 'Diamant'),
  ('object-crown', 'emoji', '👑', 'Krone'),
  ('object-magic', 'emoji', '🪄', 'Zauberstab'),
  ('object-guitar', 'emoji', '🎸', 'Gitarre'),
  ('object-palette', 'emoji', '🎨', 'Farbpalette'),
  ('object-gift', 'emoji', '🎁', 'Geschenk'),
  ('object-lightning', 'emoji', '⚡', 'Blitz'),
  ('object-star', 'emoji', '⭐', 'Stern')
on conflict (id) do update set
  type = excluded.type,
  value = excluded.value,
  name = excluded.name;

alter table accounts add column if not exists avatar_id text;
alter table accounts add column if not exists bio text;
alter table accounts add column if not exists status_text text;
alter table accounts add column if not exists default_join_permission text not null default 'INVITE_ONLY';
alter table accounts add column if not exists show_online_status text not null default 'FRIENDS';
alter table accounts add column if not exists show_current_game text not null default 'FRIENDS';
alter table accounts add column if not exists show_profile text not null default 'EVERYONE';
alter table accounts add column if not exists updated_at timestamptz not null default now();

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'accounts_avatar_id_fkey') then
    alter table accounts add constraint accounts_avatar_id_fkey
      foreign key (avatar_id) references avatars(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'accounts_join_permission_check') then
    alter table accounts add constraint accounts_join_permission_check
      check (default_join_permission in ('NOBODY', 'FRIENDS', 'INVITE_ONLY'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'accounts_show_online_check') then
    alter table accounts add constraint accounts_show_online_check
      check (show_online_status in ('EVERYONE', 'FRIENDS', 'NOBODY'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'accounts_show_game_check') then
    alter table accounts add constraint accounts_show_game_check
      check (show_current_game in ('EVERYONE', 'FRIENDS', 'NOBODY'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'accounts_show_profile_check') then
    alter table accounts add constraint accounts_show_profile_check
      check (show_profile in ('EVERYONE', 'FRIENDS', 'NOBODY'));
  end if;
end $$;
create index if not exists accounts_avatar_id_idx on accounts (avatar_id);
alter table accounts alter column default_join_permission set default 'INVITE_ONLY';

alter table accounts alter column avatar set default '';
update accounts set avatar = ''
where avatar_id is null and avatar = '🐸';
update accounts a
set avatar_id = av.id
from avatars av
where a.avatar_id is null and nullif(a.avatar, '') is not null and av.value = a.avatar;

create or replace function _social_assign_default_avatar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.avatar_id is null and nullif(trim(coalesce(new.avatar, '')), '') is null then
    select a.id into new.avatar_id
    from avatars a where a.type = 'emoji'
    order by md5(coalesce(new.username, '') || ':' || a.id)
    limit 1;
  end if;
  return new;
end $$;
revoke execute on function _social_assign_default_avatar() from public, anon, authenticated;
drop trigger if exists trg_accounts_default_avatar on accounts;
create trigger trg_accounts_default_avatar
  before insert or update of avatar_id, avatar on accounts
  for each row execute procedure _social_assign_default_avatar();

update accounts a set avatar_id = (
  select av.id from avatars av where av.type = 'emoji'
  order by md5(a.username || ':' || av.id) limit 1
)
where a.avatar_id is null and nullif(trim(coalesce(a.avatar, '')), '') is null;

create table if not exists user_badges (
  user_id     uuid not null references accounts(id) on delete cascade,
  badge_type  text not null check (badge_type in ('verified', 'developer')),
  created_at  timestamptz not null default now(),
  primary key (user_id, badge_type)
);

insert into user_badges (user_id, badge_type)
select id, 'verified' from accounts where role in ('dev', 'support')
on conflict do nothing;
insert into user_badges (user_id, badge_type)
select id, 'developer' from accounts where role = 'dev'
on conflict do nothing;

create or replace function _social_sync_role_badges()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role in ('dev', 'support') then
    insert into user_badges (user_id, badge_type) values (new.id, 'verified')
    on conflict do nothing;
  else
    delete from user_badges where user_id = new.id and badge_type = 'verified';
  end if;
  if new.role = 'dev' then
    insert into user_badges (user_id, badge_type) values (new.id, 'developer')
    on conflict do nothing;
  else
    delete from user_badges where user_id = new.id and badge_type = 'developer';
  end if;
  return new;
end $$;
revoke execute on function _social_sync_role_badges() from public, anon, authenticated;
do $$ begin
  create trigger trg_accounts_social_badges
    after insert or update of role on accounts
    for each row execute procedure _social_sync_role_badges();
exception when duplicate_object then null; end $$;

-- -----------------------------------------------------------------------------
-- Freundschaften, Blockierungen, Presence, Einladungen, Chat und Rejoin
-- -----------------------------------------------------------------------------
create table if not exists friendships (
  id            uuid primary key default gen_random_uuid(),
  requester_id  uuid not null references accounts(id) on delete cascade,
  addressee_id  uuid not null references accounts(id) on delete cascade,
  status        text not null default 'pending'
                check (status in ('pending', 'accepted', 'declined')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (requester_id <> addressee_id)
);
create unique index if not exists friendships_pair_uidx
  on friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index if not exists friendships_requester_idx on friendships (requester_id, status);
create index if not exists friendships_addressee_idx on friendships (addressee_id, status);

create table if not exists user_blocks (
  blocker_id  uuid not null references accounts(id) on delete cascade,
  blocked_id  uuid not null references accounts(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked_idx on user_blocks (blocked_id);

create table if not exists presence_sessions (
  user_id          uuid not null references accounts(id) on delete cascade,
  session_id       uuid not null,
  status           text not null default 'ONLINE'
                   check (status in ('ONLINE', 'IN_LOBBY', 'IN_GAME', 'AWAY')),
  game_id          text,
  lobby_id         text,
  match_id         text,
  join_url         text,
  join_permission  text not null default 'INVITE_ONLY'
                   check (join_permission in ('NOBODY', 'FRIENDS', 'INVITE_ONLY')),
  late_join        boolean not null default true,
  lobby_capacity   integer,
  lobby_size       integer,
  last_seen_at     timestamptz not null default now(),
  primary key (user_id, session_id)
);
create index if not exists presence_sessions_active_idx
  on presence_sessions (user_id, last_seen_at desc);
create index if not exists presence_sessions_lobby_idx
  on presence_sessions (game_id, lobby_id)
  where lobby_id is not null;

alter table presence_sessions alter column join_permission set default 'INVITE_ONLY';

create table if not exists game_invites (
  id           uuid primary key default gen_random_uuid(),
  sender_id    uuid not null references accounts(id) on delete cascade,
  receiver_id  uuid not null references accounts(id) on delete cascade,
  game_id      text not null,
  lobby_id     text,
  match_id     text,
  join_url     text not null,
  status       text not null default 'pending'
               check (status in ('pending', 'accepted', 'declined', 'expired')),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default (now() + interval '10 minutes'),
  updated_at   timestamptz not null default now(),
  check (sender_id <> receiver_id)
);
create index if not exists game_invites_receiver_idx
  on game_invites (receiver_id, status, created_at desc);
create index if not exists game_invites_sender_idx
  on game_invites (sender_id, status, created_at desc);
create unique index if not exists game_invites_pending_uidx
  on game_invites (sender_id, receiver_id, game_id, coalesce(lobby_id, ''))
  where status = 'pending';

create table if not exists messages (
  id           bigint generated always as identity primary key,
  sender_id    uuid not null references accounts(id) on delete cascade,
  receiver_id  uuid not null references accounts(id) on delete cascade,
  text         text,
  ciphertext   text,
  iv           text,
  salt         text,
  sender_key_id text,
  receiver_key_id text,
  encryption_version smallint,
  created_at   timestamptz not null default now(),
  read_at      timestamptz,
  check (sender_id <> receiver_id)
);
-- Bestehende Installationen ohne Datenverlust auf E2EE umstellen. Alte
-- Klartextnachrichten werden vom neuen RPC nicht mehr ausgeliefert und durch
-- das bestehende 24-Stunden-Cleanup entfernt. Neue Zeilen enthalten nur noch
-- Ciphertext; die Altspalte bleibt waehrend des Uebergangs nullable bestehen.
alter table messages add column if not exists ciphertext text;
alter table messages add column if not exists iv text;
alter table messages add column if not exists salt text;
alter table messages add column if not exists sender_key_id text;
alter table messages add column if not exists receiver_key_id text;
alter table messages add column if not exists encryption_version smallint;
alter table messages add column if not exists text text;
alter table messages alter column ciphertext drop not null;
alter table messages alter column iv drop not null;
alter table messages alter column salt drop not null;
alter table messages alter column sender_key_id drop not null;
alter table messages alter column receiver_key_id drop not null;
alter table messages alter column encryption_version drop not null;
alter table messages alter column encryption_version drop default;
update messages
set encryption_version = null,
    iv = null,
    salt = null,
    sender_key_id = null,
    receiver_key_id = null
where text is not null and ciphertext is null;
do $$ begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'messages' and column_name = 'text'
  ) then
    alter table messages drop constraint if exists messages_text_check;
    alter table messages alter column text drop not null;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'messages_ciphertext_length_check') then
    alter table messages add constraint messages_ciphertext_length_check
      check (char_length(ciphertext) between 23 and 4096);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'messages_iv_format_check') then
    alter table messages add constraint messages_iv_format_check
      check (iv ~ '^[A-Za-z0-9_-]{16}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'messages_salt_format_check') then
    alter table messages add constraint messages_salt_format_check
      check (salt ~ '^[A-Za-z0-9_-]{22}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'messages_key_ids_format_check') then
    alter table messages add constraint messages_key_ids_format_check
      check (sender_key_id ~ '^[A-Za-z0-9_-]{43}$' and receiver_key_id ~ '^[A-Za-z0-9_-]{43}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'messages_encryption_version_check') then
    alter table messages add constraint messages_encryption_version_check
      check (encryption_version = 1);
  end if;
  alter table messages drop constraint if exists messages_payload_check;
  alter table messages add constraint messages_payload_check check (
    (
      text is not null and char_length(text) between 1 and 300
      and ciphertext is null and iv is null and salt is null
      and sender_key_id is null and receiver_key_id is null and encryption_version is null
    ) or (
      text is null and ciphertext is not null and iv is not null and salt is not null
      and sender_key_id is not null and receiver_key_id is not null and encryption_version = 1
    )
  );
end $$;
create index if not exists messages_conversation_idx
  on messages (least(sender_id, receiver_id), greatest(sender_id, receiver_id), created_at desc);
create index if not exists messages_sender_idx on messages (sender_id);
create index if not exists messages_unread_idx
  on messages (receiver_id, created_at desc) where read_at is null;

create table if not exists social_e2ee_public_keys (
  user_id      uuid primary key references accounts(id) on delete cascade,
  key_id       text not null unique check (key_id ~ '^[A-Za-z0-9_-]{43}$'),
  public_key   jsonb not null,
  algorithm    text not null default 'ECDH-P256' check (algorithm = 'ECDH-P256'),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists notifications (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references accounts(id) on delete cascade,
  type        text not null check (type in ('friend_request', 'friend_accepted', 'game_invite', 'friend_joined', 'message', 'system')),
  actor_id    uuid references accounts(id) on delete cascade,
  payload     jsonb not null default '{}'::jsonb,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists notifications_user_idx on notifications (user_id, created_at desc);
create index if not exists notifications_unread_idx
  on notifications (user_id, created_at desc) where read_at is null;
create index if not exists notifications_actor_idx on notifications (actor_id);

-- Alte, nie weggeklickte Hinweise (z. B. „Freundschaftsanfrage angenommen“) nicht mehr als ungelesen führen (idempotent)
update notifications set read_at = now()
  where read_at is null and type in ('friend_accepted', 'friend_joined', 'system')
    and created_at < now() - interval '3 days';

create table if not exists active_game_sessions (
  user_id       uuid primary key references accounts(id) on delete cascade,
  game_id       text not null,
  lobby_id      text,
  match_id      text,
  player_slot   text,
  join_url      text not null,
  status        text not null default 'ACTIVE'
                check (status in ('ACTIVE', 'RECONNECTING', 'DISCONNECTED', 'LEFT', 'FINISHED')),
  last_seen_at  timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists active_game_sessions_status_idx
  on active_game_sessions (status, last_seen_at desc);

create table if not exists social_rate_limits (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references accounts(id) on delete cascade,
  action      text not null,
  created_at  timestamptz not null default now()
);
create index if not exists social_rate_limits_lookup_idx
  on social_rate_limits (user_id, action, created_at desc);

-- Kein direkter Data-API-Zugriff. Die Anwendung verwendet nur RPCs.
alter table avatars enable row level security;
alter table user_badges enable row level security;
alter table friendships enable row level security;
alter table user_blocks enable row level security;
alter table presence_sessions enable row level security;
alter table game_invites enable row level security;
alter table messages enable row level security;
alter table social_e2ee_public_keys enable row level security;
alter table notifications enable row level security;
alter table active_game_sessions enable row level security;
alter table social_rate_limits enable row level security;

revoke all on avatars, user_badges, friendships, user_blocks, presence_sessions,
  game_invites, messages, social_e2ee_public_keys, notifications, active_game_sessions, social_rate_limits
  from anon, authenticated;

-- -----------------------------------------------------------------------------
-- Interne Hilfsfunktionen
-- -----------------------------------------------------------------------------
create or replace function _social_require_account(p_username text, p_code text)
returns accounts
language plpgsql security definer set search_path = public, extensions as $$
declare v_account accounts%rowtype;
begin
  select * into v_account
  from accounts
  where username = lower(trim(coalesce(p_username, '')));
  if not found then raise exception 'account not found'; end if;
  if coalesce(v_account.locked, false) then raise exception 'account locked'; end if;
  if v_account.locked_until is not null and v_account.locked_until > now() then
    raise exception 'account locked';
  end if;
  if v_account.code_hash is null
     or v_account.code_hash <> crypt(upper(trim(coalesce(p_code, ''))), v_account.code_hash) then
    raise exception 'wrong code';
  end if;
  -- Namensbann: Account unbenutzbar, bis der Name geändert ist (account_login/account_change_name gehen weiter)
  if coalesce(v_account.ban_name, false) then raise exception 'name ban: Bitte zuerst deinen Namen ändern'; end if;
  return v_account;
end $$;

create or replace function _social_are_friends(p_a uuid, p_b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from friendships f
    where f.status = 'accepted'
      and ((f.requester_id = p_a and f.addressee_id = p_b)
        or (f.requester_id = p_b and f.addressee_id = p_a))
  );
$$;

create or replace function _social_is_blocked(p_a uuid, p_b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from user_blocks b
    where (b.blocker_id = p_a and b.blocked_id = p_b)
       or (b.blocker_id = p_b and b.blocked_id = p_a)
  );
$$;

create or replace function _social_rate_limit_check(
  p_user_id uuid, p_action text, p_max integer, p_window interval
) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from social_rate_limits where created_at < now() - interval '1 day';
  if (select count(*) from social_rate_limits
      where user_id = p_user_id and action = p_action and created_at > now() - p_window) >= p_max then
    raise exception 'rate limit exceeded';
  end if;
  insert into social_rate_limits (user_id, action) values (p_user_id, p_action);
end $$;

create or replace function _social_presence_json(p_user_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((
    select jsonb_build_object(
      'status', p.status,
      'game_id', p.game_id,
      'lobby_id', p.lobby_id,
      'match_id', p.match_id,
      'join_url', p.join_url,
      'join_permission', p.join_permission,
      'late_join', p.late_join,
      'lobby_capacity', p.lobby_capacity,
      'lobby_size', p.lobby_size,
      'last_seen_at', p.last_seen_at
    )
    from presence_sessions p
    where p.user_id = p_user_id and p.last_seen_at > now() - interval '90 seconds'
    order by case p.status when 'IN_GAME' then 1 when 'IN_LOBBY' then 2 when 'ONLINE' then 3 else 4 end,
             p.last_seen_at desc
    limit 1
  ), jsonb_build_object('status', 'OFFLINE'));
$$;

-- Interner Profilwert: echte Rang-1-Platzierungen je Time-Trial-Zyklus.
-- Dynamisches SQL hält 05_social.sql auch beim leeren Neuaufbau ausführbar,
-- bevor die Time-Trial-Tabelle später in 30_turborush_time_trials.sql entsteht.
create or replace function _social_turborush_time_trial_wins(p_account_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_default constant jsonb := jsonb_build_object('daily', 0, 'three_hour', 0, 'weekly', 0);
  v_wins jsonb;
begin
  if pg_catalog.to_regclass('public.turborush_time_trial_scores') is null then
    return v_default;
  end if;

  execute $wins$
    with totals as (
      select s.period_type, count(*)::integer as wins
      from public.turborush_time_trial_scores s
      where s.account_id = $1
        and public.turborush_time_trial_period_end(s.period_type, s.period_key)
              <= pg_catalog.now()
        and not exists (
          select 1
          from public.turborush_time_trial_scores better
          where better.period_type = s.period_type
            and better.period_key = s.period_key
            and better.seed = s.seed
            and (better.time_ms, better.updated_at, better.id)
              < (s.time_ms, s.updated_at, s.id)
        )
      group by s.period_type
    )
    select pg_catalog.jsonb_build_object(
      'daily', coalesce(max(t.wins) filter (where t.period_type = 'daily'), 0),
      'three_hour', coalesce(max(t.wins) filter (where t.period_type = 'three_hour'), 0),
      'weekly', coalesce(max(t.wins) filter (where t.period_type = 'weekly'), 0)
    )
    from totals t
  $wins$ into v_wins using p_account_id;

  return coalesce(v_wins, v_default);
end;
$$;

revoke execute on function _social_require_account(text, text) from public, anon, authenticated;
revoke execute on function _social_are_friends(uuid, uuid) from public, anon, authenticated;
revoke execute on function _social_is_blocked(uuid, uuid) from public, anon, authenticated;
revoke execute on function _social_rate_limit_check(uuid, text, integer, interval) from public, anon, authenticated;
revoke execute on function _social_presence_json(uuid) from public, anon, authenticated;
revoke execute on function _social_turborush_time_trial_wins(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- ProfileService
-- -----------------------------------------------------------------------------
create or replace function social_profile_get(
  p_username text, p_code text, p_target_user_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me accounts%rowtype;
  v_target accounts%rowtype;
  v_friend boolean;
  v_presence jsonb;
begin
  v_me := _social_require_account(p_username, p_code);
  select * into v_target from accounts where id = coalesce(p_target_user_id, v_me.id);
  if not found then raise exception 'profile not found'; end if;
  v_friend := _social_are_friends(v_me.id, v_target.id);

  if v_target.id <> v_me.id
     and (v_target.show_profile = 'NOBODY'
       or (v_target.show_profile = 'FRIENDS' and not v_friend)) then
    raise exception 'profile is private';
  end if;

  v_presence := _social_presence_json(v_target.id);
  if v_target.id <> v_me.id
     and (v_target.show_online_status = 'NOBODY'
       or (v_target.show_online_status = 'FRIENDS' and not v_friend)) then
    v_presence := jsonb_build_object('status', 'OFFLINE');
  elsif v_target.id <> v_me.id
     and (v_target.show_current_game = 'NOBODY'
       or (v_target.show_current_game = 'FRIENDS' and not v_friend)) then
    v_presence := v_presence - 'game_id' - 'lobby_id' - 'match_id' - 'join_url'
      - 'join_permission' - 'late_join' - 'lobby_capacity' - 'lobby_size';
  end if;

  return jsonb_build_object(
    'user_id', v_target.id,
    'username', v_target.username,
    'display_name', v_target.display_name,
    'avatar_id', v_target.avatar_id,
    'avatar', coalesce((select value from avatars where id = v_target.avatar_id), nullif(v_target.avatar, '')),
    'bio', v_target.bio,
    'status_text', v_target.status_text,
    'created_at', v_target.created_at,
    'highscores', coalesce(v_target.highscores, '{}'::jsonb),
    'turborush_time_trial_wins', _social_turborush_time_trial_wins(v_target.id),
    'badges', coalesce((select jsonb_agg(ub.badge_type order by ub.badge_type)
                         from user_badges ub where ub.user_id = v_target.id), '[]'::jsonb),
    'presence', v_presence,
    'is_self', v_target.id = v_me.id,
    'is_friend', v_friend,
    'settings', case when v_target.id = v_me.id then jsonb_build_object(
      'default_join_permission', v_target.default_join_permission,
      'show_online_status', v_target.show_online_status,
      'show_current_game', v_target.show_current_game,
      'show_profile', v_target.show_profile
    ) else null end
  );
end $$;

create or replace function social_profile_update(
  p_username text, p_code text, p_patch jsonb
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_avatar avatars%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  if p_patch ? 'avatar' then
    raise exception 'custom avatars disabled';
  elsif p_patch ? 'avatar_id' then
    select * into v_avatar from avatars where id = p_patch->>'avatar_id';
    if not found then raise exception 'avatar not found'; end if;
  end if;

  update accounts set
    avatar_id = case when p_patch ? 'avatar_id' then v_avatar.id else avatar_id end,
    avatar = case when p_patch ? 'avatar_id' then v_avatar.value else avatar end,
    bio = case when p_patch ? 'bio' then nullif(left(trim(p_patch->>'bio'), 160), '') else bio end,
    status_text = case when p_patch ? 'status_text' then nullif(left(trim(p_patch->>'status_text'), 60), '') else status_text end,
    default_join_permission = case when p_patch ? 'default_join_permission'
      then upper(p_patch->>'default_join_permission') else default_join_permission end,
    show_online_status = case when p_patch ? 'show_online_status'
      then upper(p_patch->>'show_online_status') else show_online_status end,
    show_current_game = case when p_patch ? 'show_current_game'
      then upper(p_patch->>'show_current_game') else show_current_game end,
    show_profile = case when p_patch ? 'show_profile'
      then upper(p_patch->>'show_profile') else show_profile end,
    updated_at = now()
  where id = v_me.id;
  return social_profile_get(p_username, p_code, v_me.id);
end $$;

create or replace function social_avatars_get(p_username text, p_code text)
returns table(id text, type text, value text, name text, unlock_requirement jsonb)
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _social_require_account(p_username, p_code);
  return query select a.id, a.type, a.value, a.name, a.unlock_requirement
  from avatars a order by a.created_at, a.id;
end $$;

create or replace function social_user_search(p_username text, p_code text, p_query text)
returns table(user_id uuid, username text, display_name text, avatar text, badges text[], friendship_status text)
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_q text := left(trim(coalesce(p_query, '')), 30);
begin
  v_me := _social_require_account(p_username, p_code);
  if length(v_q) < 2 then return; end if;
  return query
  select a.id, a.username, a.display_name,
         coalesce(av.value, nullif(a.avatar, '')),
         coalesce(array_agg(distinct ub.badge_type) filter (where ub.badge_type is not null), '{}'::text[]),
         f.status
  from accounts a
  left join avatars av on av.id = a.avatar_id
  left join user_badges ub on ub.user_id = a.id
  left join friendships f on (f.requester_id = v_me.id and f.addressee_id = a.id)
                          or (f.addressee_id = v_me.id and f.requester_id = a.id)
  where a.id <> v_me.id
    and not _social_is_blocked(v_me.id, a.id)
    and (a.username ilike '%' || v_q || '%' or a.display_name ilike '%' || v_q || '%')
  group by a.id, a.username, a.display_name, av.value, a.avatar, f.status
  order by (lower(a.username) = lower(v_q)) desc, a.username
  limit 20;
end $$;

-- -----------------------------------------------------------------------------
-- FriendService
-- -----------------------------------------------------------------------------
create or replace function social_friends_get(p_username text, p_code text)
returns table(
  friendship_id uuid, user_id uuid, username text, display_name text, avatar text,
  badges text[], relationship text, direction text, presence jsonb, last_seen_at timestamptz
)
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  return query
  select f.id, a.id, a.username, a.display_name, coalesce(av.value, nullif(a.avatar, '')),
         coalesce((select array_agg(ub.badge_type order by ub.badge_type)
                   from user_badges ub where ub.user_id = a.id), '{}'::text[]),
         f.status,
         case when f.requester_id = v_me.id then 'outgoing' else 'incoming' end,
         case
           when a.show_online_status = 'NOBODY' then jsonb_build_object('status', 'OFFLINE')
           when a.show_online_status = 'FRIENDS' and f.status <> 'accepted' then jsonb_build_object('status', 'OFFLINE')
           when a.show_current_game = 'NOBODY' then _social_presence_json(a.id) - 'game_id' - 'lobby_id' - 'match_id' - 'join_url' - 'join_permission' - 'late_join' - 'lobby_capacity' - 'lobby_size'
           when a.show_current_game = 'FRIENDS' and f.status <> 'accepted' then _social_presence_json(a.id) - 'game_id' - 'lobby_id' - 'match_id' - 'join_url' - 'join_permission' - 'late_join' - 'lobby_capacity' - 'lobby_size'
           else _social_presence_json(a.id)
         end,
         a.last_seen_at
  from friendships f
  join accounts a on a.id = case when f.requester_id = v_me.id then f.addressee_id else f.requester_id end
  left join avatars av on av.id = a.avatar_id
  where (f.requester_id = v_me.id or f.addressee_id = v_me.id)
    and not _social_is_blocked(v_me.id, a.id)
    and f.status in ('pending', 'accepted')
  order by case when f.status = 'accepted' then 0 else 1 end,
           case (_social_presence_json(a.id)->>'status') when 'IN_GAME' then 0 when 'IN_LOBBY' then 1 when 'ONLINE' then 2 when 'AWAY' then 3 else 4 end,
           lower(a.display_name);
end $$;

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
    delete from notifications where user_id = p_target_user_id and type = 'friend_accepted'
      and actor_id = v_me.id and read_at is null;   -- keine doppelten „angenommen“-Mitteilungen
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
    delete from notifications where user_id = v_friendship.requester_id and type = 'friend_accepted'
      and actor_id = v_me.id and read_at is null;   -- keine doppelten „angenommen“-Mitteilungen
    insert into notifications (user_id, type, actor_id)
      values (v_friendship.requester_id, 'friend_accepted', v_me.id);
  end if;
end $$;

-- Mitteilungen zu bereits beantworteten oder zurückgezogenen Freundschaftsanfragen entfernen (idempotent)
delete from notifications n where n.type = 'friend_request'
  and not exists (select 1 from friendships f where f.id::text = n.payload->>'friendship_id' and f.status = 'pending');

create or replace function social_friend_cancel(
  p_username text, p_code text, p_friendship_id uuid
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_friendship friendships%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  select * into v_friendship from friendships where id = p_friendship_id for update;
  if not found or v_friendship.requester_id <> v_me.id or v_friendship.status <> 'pending' then
    raise exception 'request not found';
  end if;

  delete from notifications
  where user_id = v_friendship.addressee_id
    and actor_id = v_me.id
    and type = 'friend_request'
    and payload->>'friendship_id' = p_friendship_id::text;
  delete from friendships where id = p_friendship_id;
end $$;

create or replace function social_friend_remove(
  p_username text, p_code text, p_friend_user_id uuid
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  delete from friendships
  where (requester_id = v_me.id and addressee_id = p_friend_user_id)
     or (requester_id = p_friend_user_id and addressee_id = v_me.id);
end $$;

create or replace function social_block_user(
  p_username text, p_code text, p_target_user_id uuid, p_block boolean default true
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  if p_target_user_id = v_me.id then raise exception 'cannot block yourself'; end if;
  if p_block then
    insert into user_blocks (blocker_id, blocked_id) values (v_me.id, p_target_user_id)
    on conflict do nothing;
    delete from friendships
    where (requester_id = v_me.id and addressee_id = p_target_user_id)
       or (requester_id = p_target_user_id and addressee_id = v_me.id);
  else
    delete from user_blocks where blocker_id = v_me.id and blocked_id = p_target_user_id;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- PresenceService, LobbyJoinService und RejoinService
-- -----------------------------------------------------------------------------
create or replace function social_presence_heartbeat(
  p_username text, p_code text, p_session_id uuid, p_status text,
  p_game_id text default null, p_lobby_id text default null, p_match_id text default null,
  p_join_url text default null, p_join_permission text default null,
  p_late_join boolean default true, p_lobby_capacity integer default null,
  p_lobby_size integer default null
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_status text := upper(coalesce(p_status, 'ONLINE')); v_permission text;
begin
  v_me := _social_require_account(p_username, p_code);
  if v_status not in ('ONLINE', 'IN_LOBBY', 'IN_GAME', 'AWAY') then raise exception 'invalid presence status'; end if;
  v_permission := upper(coalesce(p_join_permission, v_me.default_join_permission, 'INVITE_ONLY'));
  if v_permission not in ('NOBODY', 'FRIENDS', 'INVITE_ONLY') then raise exception 'invalid join permission'; end if;

  insert into presence_sessions (
    user_id, session_id, status, game_id, lobby_id, match_id, join_url,
    join_permission, late_join, lobby_capacity, lobby_size, last_seen_at
  ) values (
    v_me.id, p_session_id, v_status, nullif(p_game_id, ''), nullif(p_lobby_id, ''),
    nullif(p_match_id, ''), nullif(p_join_url, ''), v_permission, coalesce(p_late_join, true),
    p_lobby_capacity, p_lobby_size, now()
  ) on conflict (user_id, session_id) do update set
    status = excluded.status, game_id = excluded.game_id, lobby_id = excluded.lobby_id,
    match_id = excluded.match_id, join_url = excluded.join_url,
    join_permission = excluded.join_permission, late_join = excluded.late_join,
    lobby_capacity = excluded.lobby_capacity, lobby_size = excluded.lobby_size,
    last_seen_at = now();

  update accounts set last_seen_at = now() where id = v_me.id;
  delete from presence_sessions where last_seen_at < now() - interval '1 day';

  if v_status in ('IN_LOBBY', 'IN_GAME') and p_game_id is not null and p_join_url is not null then
    insert into active_game_sessions (
      user_id, game_id, lobby_id, match_id, join_url, status, last_seen_at, updated_at
    ) values (
      v_me.id, p_game_id, p_lobby_id, p_match_id, p_join_url,
      case when v_status = 'IN_GAME' then 'ACTIVE' else 'RECONNECTING' end, now(), now()
    ) on conflict (user_id) do update set
      game_id = excluded.game_id, lobby_id = excluded.lobby_id, match_id = excluded.match_id,
      join_url = excluded.join_url, status = excluded.status,
      last_seen_at = now(), updated_at = now();

    update game_invites gi set status = 'expired', updated_at = now()
    where gi.sender_id = v_me.id and gi.status = 'pending'
      and (
        gi.game_id <> p_game_id
        or coalesce(gi.lobby_id, '') <> coalesce(p_lobby_id, '')
        or (v_status = 'IN_GAME' and coalesce(p_late_join, true) = false)
      );
  else
    update game_invites gi set status = 'expired', updated_at = now()
    where gi.sender_id = v_me.id and gi.status = 'pending';
  end if;
end $$;

create or replace function social_presence_stop(
  p_username text, p_code text, p_session_id uuid
) returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  delete from presence_sessions where user_id = v_me.id and session_id = p_session_id;
end $$;

create or replace function social_join_friend(
  p_username text, p_code text, p_friend_user_id uuid
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_presence jsonb;
begin
  v_me := _social_require_account(p_username, p_code);
  if not _social_are_friends(v_me.id, p_friend_user_id) then raise exception 'not friends'; end if;
  if _social_is_blocked(v_me.id, p_friend_user_id) then raise exception 'interaction blocked'; end if;
  v_presence := _social_presence_json(p_friend_user_id);
  if coalesce(v_presence->>'status', 'OFFLINE') not in ('IN_LOBBY', 'IN_GAME') then raise exception 'friend not in game'; end if;
  if v_presence->>'join_permission' <> 'FRIENDS' then raise exception 'join not allowed'; end if;
  if coalesce((v_presence->>'late_join')::boolean, true) = false and v_presence->>'status' = 'IN_GAME' then
    raise exception 'game already started';
  end if;
  if (v_presence->>'lobby_capacity') is not null and (v_presence->>'lobby_size') is not null
     and (v_presence->>'lobby_size')::integer >= (v_presence->>'lobby_capacity')::integer then
    raise exception 'lobby full';
  end if;
  if nullif(v_presence->>'join_url', '') is null then raise exception 'lobby no longer exists'; end if;
  if not private.social_lobby_exists(v_presence->>'game_id', v_presence->>'lobby_id') then
    raise exception 'lobby no longer exists';
  end if;
  return v_presence;
end $$;

create or replace function social_active_session_get(p_username text, p_code text)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me accounts%rowtype;
  v_session active_game_sessions%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  select * into v_session
  from active_game_sessions
  where user_id = v_me.id and status in ('ACTIVE', 'RECONNECTING', 'DISCONNECTED');

  if not found then return 'null'::jsonb; end if;
  if v_session.lobby_id is null
     or not private.social_lobby_exists(v_session.game_id, v_session.lobby_id)   -- Raum gelöscht → kein „Laufendes Spiel“
     or not exists (
    select 1
    from presence_sessions p
    where p.user_id <> v_me.id
      and p.game_id = v_session.game_id
      and p.lobby_id = v_session.lobby_id
      and p.status in ('IN_LOBBY', 'IN_GAME')
      and p.last_seen_at > now() - interval '90 seconds'
  ) then
    update active_game_sessions
    set status = 'FINISHED', updated_at = now()
    where user_id = v_me.id;
    return 'null'::jsonb;
  end if;

  return to_jsonb(v_session);
end $$;

create or replace function social_active_session_leave(p_username text, p_code text)
returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  update active_game_sessions set status = 'LEFT', updated_at = now() where user_id = v_me.id;
  update game_invites set status = 'expired', updated_at = now()
  where sender_id = v_me.id and status = 'pending';
end $$;

create or replace function social_active_session_finish(p_username text, p_code text)
returns void
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  update active_game_sessions set status = 'FINISHED', updated_at = now() where user_id = v_me.id;
  update game_invites set status = 'expired', updated_at = now()
  where sender_id = v_me.id and status = 'pending';
end $$;

-- -----------------------------------------------------------------------------
-- InviteService
-- -----------------------------------------------------------------------------
create or replace function social_invite_send(
  p_username text, p_code text, p_receiver_id uuid, p_game_id text,
  p_lobby_id text, p_match_id text, p_join_url text
) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_id uuid; v_presence jsonb;
begin
  v_me := _social_require_account(p_username, p_code);
  if not _social_are_friends(v_me.id, p_receiver_id) then raise exception 'not friends'; end if;
  if _social_is_blocked(v_me.id, p_receiver_id) then raise exception 'interaction blocked'; end if;
  if nullif(trim(p_game_id), '') is null or nullif(trim(p_join_url), '') is null then raise exception 'invalid invite'; end if;
  v_presence := _social_presence_json(v_me.id);
  if coalesce(v_presence->>'status', 'OFFLINE') not in ('IN_LOBBY', 'IN_GAME')
     or coalesce(v_presence->>'game_id', '') <> p_game_id
     or coalesce(v_presence->>'lobby_id', '') <> coalesce(p_lobby_id, '') then
    raise exception 'lobby no longer exists';
  end if;
  if v_presence->>'status' = 'IN_GAME' and coalesce((v_presence->>'late_join')::boolean, true) = false then
    raise exception 'game already started';
  end if;
  if exists (
    select 1 from game_invites
    where sender_id = v_me.id and receiver_id = p_receiver_id
      and status = 'declined' and updated_at > now() - interval '10 seconds'
  ) then
    raise exception 'invite cooldown';
  end if;
  perform _social_rate_limit_check(v_me.id, 'game_invite', 15, interval '10 minutes');

  update game_invites set status = 'expired', updated_at = now()
  where status = 'pending' and expires_at <= now();
  select id into v_id from game_invites
  where sender_id = v_me.id and receiver_id = p_receiver_id and game_id = p_game_id
    and coalesce(lobby_id, '') = coalesce(p_lobby_id, '') and status = 'pending'
  limit 1;
  if v_id is not null then return v_id; end if;

  insert into game_invites (sender_id, receiver_id, game_id, lobby_id, match_id, join_url)
    values (v_me.id, p_receiver_id, left(p_game_id, 40), left(p_lobby_id, 100),
            left(p_match_id, 100), left(p_join_url, 500)) returning id into v_id;
  insert into notifications (user_id, type, actor_id, payload)
    values (p_receiver_id, 'game_invite', v_me.id,
            jsonb_build_object('invite_id', v_id, 'game_id', p_game_id));
  return v_id;
end $$;

create or replace function social_invites_get(p_username text, p_code text)
returns table(
  invite_id uuid, sender_id uuid, username text, display_name text, avatar text,
  badges text[], game_id text, lobby_id text, match_id text, join_url text,
  created_at timestamptz, expires_at timestamptz
)
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  update game_invites gi set status = 'expired', updated_at = now()
    where gi.receiver_id = v_me.id and gi.status = 'pending'
      and (
        gi.expires_at <= now()
        or not exists (
          select 1 from active_game_sessions s
          where s.user_id = gi.sender_id
            and s.status in ('ACTIVE', 'RECONNECTING', 'DISCONNECTED')
            and s.game_id = gi.game_id
            and coalesce(s.lobby_id, '') = coalesce(gi.lobby_id, '')
            and s.last_seen_at > now() - interval '90 seconds'
        )
      );
  return query
  select gi.id, a.id, a.username, a.display_name, coalesce(av.value, nullif(a.avatar, '')),
         coalesce((select array_agg(ub.badge_type order by ub.badge_type)
                   from user_badges ub where ub.user_id = a.id), '{}'::text[]),
         gi.game_id, gi.lobby_id, gi.match_id, gi.join_url, gi.created_at, gi.expires_at
  from game_invites gi
  join accounts a on a.id = gi.sender_id
  left join avatars av on av.id = a.avatar_id
  where gi.receiver_id = v_me.id and gi.status = 'pending' and gi.expires_at > now()
  order by gi.created_at desc;
end $$;

create or replace function social_invite_respond(
  p_username text, p_code text, p_invite_id uuid, p_accept boolean
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_invite game_invites%rowtype; v_session active_game_sessions%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  select * into v_invite from game_invites where id = p_invite_id for update;
  if not found or v_invite.receiver_id <> v_me.id or v_invite.status <> 'pending' then
    raise exception 'invite not found';
  end if;
  if v_invite.expires_at <= now() then
    update game_invites set status = 'expired', updated_at = now() where id = p_invite_id;
    raise exception 'invite expired';
  end if;
  if _social_is_blocked(v_me.id, v_invite.sender_id) then raise exception 'interaction blocked'; end if;
  if p_accept then
    select * into v_session from active_game_sessions s
    where s.user_id = v_invite.sender_id
      and s.status in ('ACTIVE', 'RECONNECTING', 'DISCONNECTED')
      and s.game_id = v_invite.game_id
      and coalesce(s.lobby_id, '') = coalesce(v_invite.lobby_id, '')
      and s.last_seen_at > now() - interval '90 seconds';
    if not found or not private.social_lobby_exists(v_invite.game_id, v_invite.lobby_id) then
      update game_invites set status = 'expired', updated_at = now() where id = p_invite_id;
      raise exception 'invite expired';
    end if;
  end if;
  update game_invites set status = case when p_accept then 'accepted' else 'declined' end,
    updated_at = now() where id = p_invite_id;
  if not p_accept then return null; end if;
  return jsonb_build_object('game_id', v_invite.game_id, 'lobby_id', v_invite.lobby_id,
    'match_id', v_invite.match_id, 'join_url', v_invite.join_url);
end $$;

-- -----------------------------------------------------------------------------
-- ChatService und NotificationService
-- -----------------------------------------------------------------------------
create or replace function _social_cleanup_expired_messages()
returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  delete from notifications where type = 'message' and created_at <= now() - interval '24 hours';
  delete from messages where created_at <= now() - interval '24 hours';
end $$;
revoke execute on function _social_cleanup_expired_messages() from public, anon, authenticated;

create or replace function social_e2ee_key_register(
  p_username text, p_code text, p_key_id text, p_public_key jsonb
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me accounts%rowtype;
  v_existing social_e2ee_public_keys%rowtype;
  v_clean_key jsonb;
begin
  v_me := _social_require_account(p_username, p_code);
  if coalesce(p_key_id, '') !~ '^[A-Za-z0-9_-]{43}$'
     or jsonb_typeof(p_public_key) <> 'object'
     or p_public_key->>'kty' <> 'EC'
     or p_public_key->>'crv' <> 'P-256'
     or coalesce(p_public_key->>'x', '') !~ '^[A-Za-z0-9_-]{43}$'
     or coalesce(p_public_key->>'y', '') !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'invalid e2ee public key';
  end if;
  v_clean_key := jsonb_build_object(
    'kty', 'EC', 'crv', 'P-256',
    'x', p_public_key->>'x', 'y', p_public_key->>'y'
  );
  select * into v_existing from social_e2ee_public_keys where user_id = v_me.id for update;
  if found and (v_existing.key_id <> p_key_id or v_existing.public_key <> v_clean_key) then
    -- Ein neuer Browser darf den Schluessel erst ersetzen, wenn keine noch
    -- gueltige Nachricht mehr mit dem alten Schluessel existiert.
    if exists (
      select 1 from messages m
      where (m.sender_id = v_me.id or m.receiver_id = v_me.id)
        and m.created_at > now() - interval '24 hours'
    ) then
      raise exception 'e2ee key already registered';
    end if;
    update social_e2ee_public_keys
    set key_id = p_key_id, public_key = v_clean_key, updated_at = now()
    where user_id = v_me.id;
  elsif not found then
    insert into social_e2ee_public_keys (user_id, key_id, public_key)
    values (v_me.id, p_key_id, v_clean_key);
  end if;
  return jsonb_build_object('key_id', p_key_id, 'public_key', v_clean_key, 'algorithm', 'ECDH-P256');
end $$;

create or replace function social_e2ee_keys_get(
  p_username text, p_code text, p_friend_user_id uuid
) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  if not _social_are_friends(v_me.id, p_friend_user_id) then raise exception 'not friends'; end if;
  if _social_is_blocked(v_me.id, p_friend_user_id) then raise exception 'interaction blocked'; end if;
  return jsonb_build_object(
    'own', (
      select jsonb_build_object('key_id', k.key_id, 'public_key', k.public_key, 'algorithm', k.algorithm)
      from social_e2ee_public_keys k where k.user_id = v_me.id
    ),
    'friend', (
      select jsonb_build_object('key_id', k.key_id, 'public_key', k.public_key, 'algorithm', k.algorithm)
      from social_e2ee_public_keys k where k.user_id = p_friend_user_id
    )
  );
end $$;

create or replace function social_message_send(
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
  perform _social_rate_limit_check(v_me.id, 'message', 30, interval '1 minute');
  insert into messages (sender_id, receiver_id, text)
    values (v_me.id, p_receiver_id, v_text) returning id into v_id;
  insert into notifications (user_id, type, actor_id, payload)
    values (p_receiver_id, 'message', v_me.id, jsonb_build_object('message_id', v_id));
  return v_id;
end $$;

create or replace function social_message_send_encrypted(
  p_username text, p_code text, p_receiver_id uuid,
  p_ciphertext text, p_iv text, p_salt text,
  p_sender_key_id text, p_receiver_key_id text,
  p_encryption_version smallint default 1
) returns bigint
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_id bigint;
begin
  v_me := _social_require_account(p_username, p_code);
  perform _social_cleanup_expired_messages();
  if not _social_are_friends(v_me.id, p_receiver_id) then raise exception 'not friends'; end if;
  if _social_is_blocked(v_me.id, p_receiver_id) then raise exception 'interaction blocked'; end if;
  if p_encryption_version <> 1
     or coalesce(p_ciphertext, '') !~ '^[A-Za-z0-9_-]{23,4096}$'
     or coalesce(p_iv, '') !~ '^[A-Za-z0-9_-]{16}$'
     or coalesce(p_salt, '') !~ '^[A-Za-z0-9_-]{22}$'
     or coalesce(p_sender_key_id, '') !~ '^[A-Za-z0-9_-]{43}$'
     or coalesce(p_receiver_key_id, '') !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'invalid encrypted message';
  end if;
  if not exists (
    select 1 from social_e2ee_public_keys k
    where k.user_id = v_me.id and k.key_id = p_sender_key_id
  ) or not exists (
    select 1 from social_e2ee_public_keys k
    where k.user_id = p_receiver_id and k.key_id = p_receiver_key_id
  ) then
    raise exception 'e2ee key mismatch';
  end if;
  perform _social_rate_limit_check(v_me.id, 'message', 30, interval '1 minute');
  insert into messages (
    sender_id, receiver_id, ciphertext, iv, salt,
    sender_key_id, receiver_key_id, encryption_version
  ) values (
    v_me.id, p_receiver_id, p_ciphertext, p_iv, p_salt,
    p_sender_key_id, p_receiver_key_id, p_encryption_version
  ) returning id into v_id;
  insert into notifications (user_id, type, actor_id, payload)
    values (p_receiver_id, 'message', v_me.id, jsonb_build_object('message_id', v_id));
  return v_id;
end $$;

drop function if exists social_messages_get(text, text, uuid, bigint);
create or replace function social_messages_get(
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

create or replace function social_messages_mark_read(
  p_username text, p_code text, p_friend_user_id uuid
) returns integer
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_count integer;
begin
  v_me := _social_require_account(p_username, p_code);
  update messages set read_at = now()
  where receiver_id = v_me.id and sender_id = p_friend_user_id and read_at is null
    and created_at > now() - interval '24 hours';
  get diagnostics v_count = row_count;
  update notifications set read_at = now()
  where user_id = v_me.id and actor_id = p_friend_user_id
    and type = 'message' and read_at is null;
  return v_count;
end $$;

create or replace function social_notifications_get(p_username text, p_code text, p_limit integer default 50)
returns table(
  id bigint, type text, actor_id uuid, actor_name text, actor_avatar text,
  actor_badges text[], payload jsonb, read_at timestamptz, created_at timestamptz
)
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype;
begin
  v_me := _social_require_account(p_username, p_code);
  perform _social_cleanup_expired_messages();
  return query
  select n.id, n.type, n.actor_id, a.display_name, coalesce(av.value, a.avatar),
         coalesce((select array_agg(ub.badge_type order by ub.badge_type)
                   from user_badges ub where ub.user_id = a.id), '{}'::text[]),
         n.payload, n.read_at, n.created_at
  from notifications n
  left join accounts a on a.id = n.actor_id
  left join avatars av on av.id = a.avatar_id
  where n.user_id = v_me.id
    and n.read_at is null
    and (n.type <> 'message' or n.created_at > now() - interval '24 hours')
    -- Reine Hinweise („Freundschaft angenommen“ …) verfallen nach 3 Tagen, auch wenn sie nie weggeklickt wurden
    and (n.type not in ('friend_accepted', 'friend_joined', 'system') or n.created_at > now() - interval '3 days')
  order by n.created_at desc
  limit greatest(1, least(coalesce(p_limit, 50), 100));
end $$;

create or replace function social_notifications_mark_read(
  p_username text, p_code text, p_notification_id bigint default null
) returns integer
language plpgsql security definer set search_path = public, extensions as $$
declare v_me accounts%rowtype; v_count integer;
begin
  v_me := _social_require_account(p_username, p_code);
  update notifications set read_at = now()
  where user_id = v_me.id and read_at is null
    and (p_notification_id is null or id = p_notification_id);
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- Leaderboards laden die aktuelle Identitaet dynamisch ueber user_id.
drop function if exists account_highscores_top(text, int);
create or replace function account_highscores_top(p_game text, p_limit int default 50)
returns table(
  user_id uuid, username text, display_name text, avatar text, score bigint,
  last_seen_at timestamptz, role text, badges text[]
)
language sql security definer set search_path = public, extensions as $$
  select a.id, a.username, a.display_name, coalesce(av.value, nullif(a.avatar, '')),
         (a.highscores->>p_game)::bigint, a.last_seen_at, a.role,
         coalesce((select array_agg(ub.badge_type order by ub.badge_type)
                   from user_badges ub where ub.user_id = a.id), '{}'::text[])
  from accounts a
  left join avatars av on av.id = a.avatar_id
  where a.highscores ? p_game and (a.highscores->>p_game)::bigint > 0
  order by (a.highscores->>p_game)::bigint desc
  limit greatest(1, least(p_limit, 100));
$$;

-- Nur die oeffentlichen, credential-geprueften Endpunkte freigeben.
revoke execute on function social_profile_get(text, text, uuid) from public;
revoke execute on function social_profile_update(text, text, jsonb) from public;
revoke execute on function social_avatars_get(text, text) from public;
revoke execute on function social_user_search(text, text, text) from public;
revoke execute on function social_friends_get(text, text) from public;
revoke execute on function social_friend_request(text, text, uuid) from public;
revoke execute on function social_friend_respond(text, text, uuid, boolean) from public;
revoke execute on function social_friend_cancel(text, text, uuid) from public;
revoke execute on function social_friend_remove(text, text, uuid) from public;
revoke execute on function social_block_user(text, text, uuid, boolean) from public;
revoke execute on function social_presence_heartbeat(text, text, uuid, text, text, text, text, text, text, boolean, integer, integer) from public;
revoke execute on function social_presence_stop(text, text, uuid) from public;
revoke execute on function social_join_friend(text, text, uuid) from public;
revoke execute on function social_active_session_get(text, text) from public;
revoke execute on function social_active_session_leave(text, text) from public;
revoke execute on function social_active_session_finish(text, text) from public;
revoke execute on function social_invite_send(text, text, uuid, text, text, text, text) from public;
revoke execute on function social_invites_get(text, text) from public;
revoke execute on function social_invite_respond(text, text, uuid, boolean) from public;
revoke execute on function social_e2ee_key_register(text, text, text, jsonb) from public;
revoke execute on function social_e2ee_keys_get(text, text, uuid) from public;
revoke execute on function social_message_send(text, text, uuid, text) from public;
revoke execute on function social_message_send_encrypted(text, text, uuid, text, text, text, text, text, smallint) from public;
revoke execute on function social_messages_get(text, text, uuid, bigint) from public;
revoke execute on function social_messages_mark_read(text, text, uuid) from public;
revoke execute on function social_notifications_get(text, text, integer) from public;
revoke execute on function social_notifications_mark_read(text, text, bigint) from public;

grant execute on function social_profile_get(text, text, uuid) to anon, authenticated;
grant execute on function social_profile_update(text, text, jsonb) to anon, authenticated;
grant execute on function social_avatars_get(text, text) to anon, authenticated;
grant execute on function social_user_search(text, text, text) to anon, authenticated;
grant execute on function social_friends_get(text, text) to anon, authenticated;
grant execute on function social_friend_request(text, text, uuid) to anon, authenticated;
grant execute on function social_friend_respond(text, text, uuid, boolean) to anon, authenticated;
grant execute on function social_friend_cancel(text, text, uuid) to anon, authenticated;
grant execute on function social_friend_remove(text, text, uuid) to anon, authenticated;
grant execute on function social_block_user(text, text, uuid, boolean) to anon, authenticated;
grant execute on function social_presence_heartbeat(text, text, uuid, text, text, text, text, text, text, boolean, integer, integer) to anon, authenticated;
grant execute on function social_presence_stop(text, text, uuid) to anon, authenticated;
grant execute on function social_join_friend(text, text, uuid) to anon, authenticated;
grant execute on function social_active_session_get(text, text) to anon, authenticated;
grant execute on function social_active_session_leave(text, text) to anon, authenticated;
grant execute on function social_active_session_finish(text, text) to anon, authenticated;
grant execute on function social_invite_send(text, text, uuid, text, text, text, text) to anon, authenticated;
grant execute on function social_invites_get(text, text) to anon, authenticated;
grant execute on function social_invite_respond(text, text, uuid, boolean) to anon, authenticated;
grant execute on function social_e2ee_key_register(text, text, text, jsonb) to anon, authenticated;
grant execute on function social_e2ee_keys_get(text, text, uuid) to anon, authenticated;
grant execute on function social_message_send(text, text, uuid, text) to anon, authenticated;
grant execute on function social_message_send_encrypted(text, text, uuid, text, text, text, text, text, smallint) to anon, authenticated;
grant execute on function social_messages_get(text, text, uuid, bigint) to anon, authenticated;
grant execute on function social_messages_mark_read(text, text, uuid) to anon, authenticated;
grant execute on function social_notifications_get(text, text, integer) to anon, authenticated;
grant execute on function social_notifications_mark_read(text, text, bigint) to anon, authenticated;
grant execute on function account_highscores_top(text, int) to anon, authenticated;
