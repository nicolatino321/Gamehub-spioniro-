-- Hybrid Realtime setup:
-- Room/lobby state uses Supabase Realtime when available.
-- Clients also keep normal table polling as a fallback when Realtime is limited.
-- race_positions stays out of the publication because Turbo Rush live positions
-- use Realtime Broadcast, while the table is only a low-frequency reconnect cache.

do $$ begin
  alter publication supabase_realtime add table public.lobbies;
exception when duplicate_object then null; when others then null;
end $$;

do $$ begin
  alter publication supabase_realtime add table public.uno_rooms;
exception when duplicate_object then null; when others then null;
end $$;

do $$ begin
  alter publication supabase_realtime add table public.race_lobbies;
exception when duplicate_object then null; when others then null;
end $$;

do $$ begin
  alter publication supabase_realtime add table public.poker_rooms;
exception when duplicate_object then null; when others then null;
end $$;

do $$ begin
  alter publication supabase_realtime add table public.battleships_rooms;
exception when duplicate_object then null; when others then null;
end $$;

do $$ begin
  alter publication supabase_realtime drop table public.race_positions;
exception when others then null;
end $$;
