-- Pocket Cards: hosted storage (see src/lib/server/supabase.ts).
-- One jsonb document holds the app state; writes are optimistic on "version".
create table if not exists public.pocket_cards_state (
  id text primary key,
  doc jsonb not null,
  version bigint not null default 0,
  updated_at timestamptz not null default now()
);

-- Only the server's secret key may touch it: RLS on, no policies, no grants to API roles.
alter table public.pocket_cards_state enable row level security;
revoke all on public.pocket_cards_state from anon, authenticated;

-- Private bucket for uploaded images (served through /api/files/<id>), 4 MB limit like the app.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pocket-cards', 'pocket-cards', false, 4194304, array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'])
on conflict (id) do nothing;
