-- Migration 2026-11-30: Belohnungs-Profilbild ließ sich nicht ausrüsten.
-- account_reward_avatar_use kopiert das Bild aus private.reward_images (bis 96 KB) nach
-- public.account_custom_avatars, deren Check nur 64 KB erlaubte → "violates check constraint".
-- Grenze auf 96 KB anheben (selbst gemalte Bilder prüft social_custom_avatar_set weiter auf 64 KB).
-- Rein lockernd, idempotent. Einspielen: ssh claude-pcnico 'docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1' < diese Datei
begin;
alter table public.account_custom_avatars drop constraint if exists account_custom_avatars_image_check;
alter table public.account_custom_avatars add constraint account_custom_avatars_image_check
  check (pg_catalog.octet_length(image) between 64 and 98304);
commit;
