create table public.malssumcut_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default '' check (char_length(title) <= 100),
  payload jsonb not null default '{}'::jsonb check (octet_length(payload::text) <= 65536),
  updated_at timestamptz not null default now()
);
alter table public.malssumcut_drafts enable row level security;
revoke all on public.malssumcut_drafts from anon, authenticated;
grant select, insert, update, delete on public.malssumcut_drafts to authenticated;
create policy drafts_select on public.malssumcut_drafts for select to authenticated using ((select auth.uid()) = user_id);
create policy drafts_insert on public.malssumcut_drafts for insert to authenticated with check ((select auth.uid()) = user_id);
create policy drafts_update on public.malssumcut_drafts for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy drafts_delete on public.malssumcut_drafts for delete to authenticated using ((select auth.uid()) = user_id);
