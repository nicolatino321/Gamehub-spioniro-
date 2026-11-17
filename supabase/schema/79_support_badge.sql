-- =============================================================================
-- 79_support_badge.sql — Abzeichen-Markierung „support“
--
-- Das grüne Verifiziert-Häkchen erscheint außerhalb des Profils (Bestenlisten,
-- Lobbys, Freundeslisten …) nur noch für Support- und Dev-Konten. Bestenlisten
-- liefern aber nur `user_badges`, keine Rolle. Damit der Client Support-Konten
-- von reinen Verifizierten unterscheiden kann, bekommen sie zusätzlich die
-- Markierung `support` (wird selbst nicht als Abzeichen gezeichnet, siehe
-- player-identity.js).
--
-- Idempotent; ersetzt den Trigger-Body aus 67_admin_account_activity.sql.
-- =============================================================================

alter table public.user_badges drop constraint if exists user_badges_badge_type_check;
alter table public.user_badges add constraint user_badges_badge_type_check
  check (badge_type in ('verified', 'developer', 'support'));

create or replace function public._social_sync_role_badges()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.role in ('dev','support','verified') then
    insert into public.user_badges(user_id,badge_type) values(new.id,'verified') on conflict do nothing;
  else
    delete from public.user_badges where user_id=new.id and badge_type='verified';
  end if;
  if new.role = 'support' then
    insert into public.user_badges(user_id,badge_type) values(new.id,'support') on conflict do nothing;
  else
    delete from public.user_badges where user_id=new.id and badge_type='support';
  end if;
  if new.role = 'dev' then
    insert into public.user_badges(user_id,badge_type) values(new.id,'developer') on conflict do nothing;
  else
    delete from public.user_badges where user_id=new.id and badge_type='developer';
  end if;
  return new;
end;
$$;
revoke execute on function public._social_sync_role_badges() from public, anon, authenticated;

insert into public.user_badges(user_id,badge_type)
  select id,'support' from public.accounts where role = 'support' on conflict do nothing;
