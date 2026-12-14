-- Run once in the SQL Editor of the intended Supabase project.
create table public.fileshelf_files (
  id uuid primary key,
  name text not null check (char_length(name) between 1 and 180),
  size integer not null check (size between 1 and 26214400),
  created_at timestamptz not null default now(),
  ready boolean not null default false,
  is_public boolean not null default false,
  check (ready or not is_public)
);
alter table public.fileshelf_files enable row level security;
revoke all on public.fileshelf_files from anon, authenticated;
grant select, insert, update, delete on public.fileshelf_files to service_role;
create index fileshelf_public_created_idx on public.fileshelf_files(created_at desc) where ready and is_public;

-- Private bucket; do not add anonymous SELECT or write policies.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fileshelf', 'fileshelf', false, 26214400, array['application/octet-stream'])
on conflict (id) do update
set public = false, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
