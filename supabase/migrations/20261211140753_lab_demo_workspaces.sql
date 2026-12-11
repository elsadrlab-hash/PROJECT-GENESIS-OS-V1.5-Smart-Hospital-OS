create table public.lab_demo_workspaces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision integer not null check (revision > 0),
  data jsonb not null check (
    (jsonb_typeof(data) = 'object' and data->'version' = '1'::jsonb
      and jsonb_typeof(data->'pages') = 'array') is true
    and pg_column_size(data) <= 2097152
  )
);

alter table public.lab_demo_workspaces enable row level security;

revoke all on public.lab_demo_workspaces from public, anon, authenticated;
grant select, insert on public.lab_demo_workspaces to authenticated;
grant update (revision, data) on public.lab_demo_workspaces to authenticated;

create policy lab_demo_select_own on public.lab_demo_workspaces
  for select to authenticated
  using (user_id = (select auth.uid()) and (select auth.jwt()->>'is_anonymous') = 'false');

create policy lab_demo_insert_own on public.lab_demo_workspaces
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (select auth.jwt()->>'is_anonymous') = 'false');

create policy lab_demo_update_own on public.lab_demo_workspaces
  for update to authenticated
  using (user_id = (select auth.uid()) and (select auth.jwt()->>'is_anonymous') = 'false')
  with check (user_id = (select auth.uid()) and (select auth.jwt()->>'is_anonymous') = 'false');
