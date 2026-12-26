-- Revision Together. Run the complete file in Supabase SQL Editor as postgres.
-- Repeatable for new projects and for the Revision UI schema. No keys here.
begin;
create table if not exists public.revision_accounts (
  id uuid primary key references auth.users(id) on delete cascade,
  plan text not null default 'free' check (plan in ('free','pro')),
  rev bigint not null default 0,
  library jsonb not null default '{"files":[],"courses":[]}'::jsonb
);
alter table public.revision_accounts add column if not exists next_expiry bigint;
create index if not exists revision_next_expiry_idx on public.revision_accounts(next_expiry)
  where next_expiry is not null;

create table if not exists public.revision_profiles (
  uid uuid primary key references public.revision_accounts(id) on delete cascade,
  handle text unique not null check (handle ~ '^[a-f0-9]{24}$'),
  nickname text not null check (char_length(nickname) between 2 and 28),
  subject text not null check (char_length(subject) between 2 and 60),
  lang smallint not null check (lang between 0 and 2),
  visible boolean not null default false,
  renewed bigint not null
);
create index if not exists revision_directory_idx on public.revision_profiles(renewed desc) where visible;
create table if not exists public.revision_rooms (
  id text primary key check (id ~ '^[a-f0-9]{24}$'),
  host uuid not null references public.revision_profiles(uid) on delete cascade,
  guest uuid not null references public.revision_profiles(uid) on delete cascade,
  status text not null check (status in ('pending','active','blocked')),
  expires bigint not null,
  rev bigint not null default 0,
  state jsonb not null default '{}'::jsonb check (jsonb_typeof(state)='object'),
  check (host<>guest)
);
create unique index if not exists revision_one_pair on public.revision_rooms
 (least(host,guest),greatest(host,guest));
create index if not exists revision_host on public.revision_rooms(host,expires);
create index if not exists revision_guest on public.revision_rooms(guest,expires);
create index if not exists revision_room_exp on public.revision_rooms(expires) where status <> 'blocked';

alter table public.revision_accounts enable row level security;
alter table public.revision_profiles enable row level security;
alter table public.revision_rooms enable row level security;
revoke all on public.revision_accounts,public.revision_profiles,public.revision_rooms from public,anon,authenticated;
grant select,insert,update,delete on public.revision_accounts,public.revision_profiles,public.revision_rooms to service_role;

-- Files are text records in library.files; the application never uploads binaries to Storage.
-- Unknown ages from the previous version get a single 36-hour grace period.
create or replace function public.revision_file_clock()
returns trigger language plpgsql security invoker set search_path = pg_catalog as $$
declare
  ts bigint := floor(extract(epoch from statement_timestamp()));
  latest jsonb;
  deadline bigint;
begin
  with entries as (
    select item,ord, coalesce((item->>'uploaded')::bigint, ts) as stamp
    from jsonb_array_elements(new.library->'files') with ordinality a(item,ord)
  )
  select coalesce(jsonb_agg(item || jsonb_build_object('uploaded',stamp,'expires',stamp+129600)
                          order by ord),'[]'::jsonb),min(stamp+129600)
  into latest,deadline from entries where stamp+129600>ts;
  new.library := jsonb_set(new.library,'{files}',latest);
  new.next_expiry := deadline;
  return new;
end $$;
revoke execute on function public.revision_file_clock() from public,anon,authenticated;
grant execute on function public.revision_file_clock() to service_role;
drop trigger if exists revision_stamp on public.revision_accounts;
create trigger revision_stamp before insert or update of library on public.revision_accounts
 for each row execute function public.revision_file_clock();

update public.revision_accounts set library=library,rev=rev+1
 where next_expiry is null and jsonb_array_length(library->'files')>0;

create or replace function public.revision_cleanup()
returns integer language plpgsql security invoker set search_path = pg_catalog as $$
declare
  ts bigint := floor(extract(epoch from statement_timestamp()));
  changed integer;
begin
  update public.revision_accounts set library=library,rev=rev+1 where next_expiry<=ts;
  get diagnostics changed = row_count;
  delete from public.revision_rooms where status<>'blocked' and expires<=ts;
  return changed;
end $$;
revoke execute on function public.revision_cleanup() from public,anon,authenticated;
grant execute on function public.revision_cleanup() to service_role;
select public.revision_cleanup();

-- Supabase Cron is optional. FastAPI also runs the cleanup RPC every minute.
do $job$
begin
  if exists(select from pg_available_extensions where name='pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('revision-cleanup-36h','* * * * *','select public.revision_cleanup()');
  else
    raise notice 'pg_cron not installed. Keep the application running for scheduled cleanup.';
  end if;
exception when others then
  raise warning 'Cron unavailable (%). The application will run cleanup.',sqlerrm;
end $job$;
notify pgrst, 'reload schema';
commit;
-- Check whether cleanup also runs while the application is stopped.
select case when to_regclass('cron.job') is null then 'server only' else 'check Cron jobs' end as cleanup;
-- select jobname,schedule,active from cron.job where jobname='revision-cleanup-36h';
-- update public.revision_accounts set plan='pro',rev=rev+1
-- where id=(select id from auth.users where email='student@example.org');
