-- Revision 5.1 · установка, обновление и проверка за один запуск.
-- Выполните весь файл в Supabase SQL Editor от роли postgres. Ключи не нужны.
-- Перед обновлением сделайте резервную копию. При запуске удаляются просроченные
-- материалы и комнаты. Повторный запуск не продлевает срок хранения файлов.
-- В результате ожидаются четыре true и два нуля. Статус scheduled означает,
-- что задание Cron включено. При server only очистку выполняет сервер приложения.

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

-- Administrator access can only be assigned in the trusted SQL editor.
alter table public.revision_accounts
  add column if not exists is_admin boolean not null default false,
  add column if not exists pro_until timestamptz,
  add column if not exists request_months integer check(request_months between 1 and 36),
  add column if not exists requested_at timestamptz,
  add column if not exists plan_state text check(plan_state in ('pending','approved','declined','cancelled','revoked','expired')),
  add column if not exists plan_version bigint not null default 0;
create index if not exists revision_requests on public.revision_accounts(requested_at) where request_months is not null;
create index if not exists revision_pro_expiry on public.revision_accounts(pro_until) where plan='pro';

do $admin$
declare
  admin_id text := 'aabb83ab-a373-4980-8248-228f8fa6a056'; -- ADMIN_UUID
begin
  if admin_id<>'' then
    if not exists(select from auth.users where id=admin_id::uuid) then
      raise exception 'Указанный UUID администратора не найден в Authentication → Users';
    end if;
    insert into public.revision_accounts(id,is_admin) values(admin_id::uuid,true)
    on conflict(id) do update set is_admin=true;
  end if;
end $admin$;

create table if not exists public.revision_plan_events (
  id bigint generated always as identity primary key,
  member uuid not null references public.revision_accounts(id) on delete cascade,
  actor uuid references public.revision_accounts(id) on delete set null,
  kind text not null,
  months int,
  until_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.revision_plan_events enable row level security;
revoke all on public.revision_plan_events from public,anon,authenticated,service_role;
grant select on public.revision_plan_events to service_role;
create index if not exists revision_events_member on public.revision_plan_events(member,created_at desc);

-- Actions are serialized per member. The authenticated actor is supplied only by the Edge Function.
create or replace function public.revision_plan(
  p_actor uuid,p_action text,p_target text,p_months int,p_version bigint
) returns jsonb language plpgsql security definer set search_path=pg_catalog set timezone='UTC' as $$
declare
  owner boolean;
  member_id uuid;
  member_email text;
  members jsonb;
  recent jsonb;
  m public.revision_accounts%rowtype;
  ts timestamptz:=statement_timestamp();
  count_months int;
begin
  select is_admin into owner from public.revision_accounts where id=p_actor;
  if not found then return '{"error":"forbidden"}'; end if;
  if p_action in ('request','cancel') then
    member_id:=p_actor;
  elsif owner is not true then
    return '{"error":"forbidden"}';
  elsif p_action='list' then
    select coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) into members from (
      select a.id,u.email,a.request_months,a.requested_at,a.plan_version,a.pro_until,
        (a.plan='pro' and (a.pro_until is null or a.pro_until>ts)) as active
      from public.revision_accounts a join auth.users u on u.id=a.id
      where a.request_months is not null or (a.plan='pro' and (a.pro_until is null or a.pro_until>ts))
      order by a.requested_at asc nulls last,a.pro_until asc nulls last,a.id
      limit 100 offset least(100000,greatest(0,coalesce(p_version,0)))
    ) q;
    return jsonb_build_object('members',members,'pending',(select count(*) from public.revision_accounts where request_months is not null));
  elsif p_action='lookup' then
    if p_target is null or length(trim(p_target))<1 then return '{"error":"missing"}';end if;
    select u.id into member_id from auth.users u
      where (u.id::text=lower(trim(p_target)) or lower(u.email)=lower(trim(p_target))) and u.email is not null
      order by u.id limit 1;
    if not found then return '{"error":"missing"}';end if;
    insert into public.revision_accounts(id) values(member_id) on conflict do nothing;
  elsif p_action in ('grant','revoke','decline','approve') then
    member_id:=p_target::uuid;
  else return '{"error":"invalid"}';
  end if;
  select * into m from public.revision_accounts where id=member_id for update;
  if not found then return '{"error":"missing"}';end if;
  if p_action<>'lookup' then
    if p_version is distinct from m.plan_version then return '{"error":"stale"}';end if;
    if p_action in ('cancel','approve','decline') and m.request_months is null then return '{"error":"stale"}';end if;
    if p_action in ('request','grant','approve') then
      count_months:=case when p_action='approve' then m.request_months else p_months end;
      if count_months is null or count_months not between 1 and 36 then return '{"error":"duration"}';end if;
      if m.plan='pro' and m.pro_until is null then return '{"error":"permanent"}';end if;
    end if;
    if p_action='request' then
      if m.request_months is not null then return '{"error":"stale"}';end if;
      if not exists(select from public.revision_accounts where is_admin) then return '{"error":"closed"}';end if;
      if (select count(*) from public.revision_plan_events where member=member_id and kind='request' and created_at>ts-interval '24 hours')>=6 then return '{"error":"limit"}';end if;
      m.request_months:=count_months;m.requested_at:=ts;m.plan_state:='pending';
    else
      if p_action in ('grant','approve') then
        m.pro_until:=(case when m.plan='pro' and m.pro_until>ts then m.pro_until else ts end)+make_interval(months=>count_months);
        m.plan:='pro';m.plan_state:='approved';
      elsif p_action='revoke' then
        if m.plan<>'pro' then return '{"error":"stale"}';end if;
        m.plan:='free';m.pro_until:=ts;m.plan_state:='revoked';
      elsif p_action='cancel' then m.plan_state:='cancelled';
      elsif p_action='decline' then m.plan_state:='declined';
      end if;
      m.request_months:=null;m.requested_at:=null;
    end if;
    update public.revision_accounts set plan=m.plan,pro_until=m.pro_until,
      request_months=m.request_months,requested_at=m.requested_at,plan_state=m.plan_state,
      plan_version=plan_version+1 where id=m.id returning * into m;
    insert into public.revision_plan_events(member,actor,kind,months,until_at)
      values(m.id,p_actor,p_action,count_months,m.pro_until);
  end if;
  if p_action in ('request','cancel') then return '{"ok":true}';end if;
  select email into member_email from auth.users where id=m.id;
  select coalesce(jsonb_agg(to_jsonb(e)),'[]'::jsonb) into recent from (
    select kind,months,created_at,until_at from public.revision_plan_events
    where member=m.id order by id desc limit 6
  ) e;
  return jsonb_build_object('member',jsonb_build_object('id',m.id,'email',member_email,
     'active',m.plan='pro' and (m.pro_until is null or m.pro_until>ts),
     'pro_until',m.pro_until,'request_months',m.request_months,
     'requested_at',m.requested_at,'plan_version',m.plan_version),'recent',recent);
end $$;
revoke all on function public.revision_plan(uuid,text,text,integer,bigint) from public,anon,authenticated;
grant execute on function public.revision_plan(uuid,text,text,integer,bigint) to service_role;

-- One reservation per generation, tutor reply or narration. No lesson text in this table.
create table if not exists public.revision_usage (
  uid uuid not null references public.revision_accounts(id) on delete cascade,
  kind text not null check(kind in ('ai','batch','chat','tts')),
  stamp date not null,
  hits integer not null check (hits>0),
  primary key(uid,kind,stamp)
);
alter table public.revision_usage enable row level security;
revoke all on public.revision_usage from public,anon,authenticated;
grant select,insert,update,delete on public.revision_usage to service_role;
create index if not exists revision_usage_by_day on public.revision_usage(stamp,kind);
create or replace function public.revision_reserve(p_uid uuid, p_kind text, p_limit int, p_cap int)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare
  d date := (statement_timestamp() at time zone 'UTC')::date;
  total bigint;
  mine bigint;
begin
  if p_kind not in ('ai','batch','chat','tts') or p_limit<1 or p_cap<1 then return false; end if;
  perform pg_advisory_xact_lock(8442710,case when p_kind in ('ai','batch') then 1 when p_kind='chat' then 2 else 3 end);
  select coalesce(sum(hits),0),coalesce(sum(hits) filter(where uid=p_uid and kind=p_kind),0)
  into total,mine from public.revision_usage where stamp=d and
   (kind=p_kind or (p_kind in ('ai','batch') and kind in ('ai','batch')));
  if total>=p_cap or mine>=p_limit then return false; end if;
  insert into public.revision_usage values (p_uid,p_kind,d,1)
  on conflict(uid,kind,stamp) do update set hits=revision_usage.hits+1;
  return true;
end $$;
revoke all on function public.revision_reserve(uuid,text,int,int) from public,anon,authenticated;
grant execute on function public.revision_reserve(uuid,text,int,int) to service_role;
-- Temporary generation results and short, unique leases. Only the Edge Function may read them.
create table if not exists public.revision_prepared (
 owner_id uuid not null references public.revision_accounts(id) on delete cascade,
 slot text not null check (length(slot) between 1 and 100),
 lease text not null,
 expires bigint not null,
 payload jsonb,
 primary key(owner_id,slot)
);
alter table public.revision_prepared enable row level security;
revoke all on public.revision_prepared from public,anon,authenticated;
grant select,insert,update,delete on public.revision_prepared to service_role;
create index if not exists revision_prepared_exp on public.revision_prepared(expires);
create or replace function public.revision_claim(p_owner uuid,p_slot text,p_lease text)
returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare ts bigint:=floor(extract(epoch from statement_timestamp()));
        item public.revision_prepared%rowtype;
begin
  insert into public.revision_prepared(owner_id,slot,lease,expires)
    values(p_owner,p_slot,p_lease,ts+125)
    on conflict(owner_id,slot) do update set lease=p_lease,expires=ts+125,payload=null
    where public.revision_prepared.expires<=ts;
  select * into item from public.revision_prepared where owner_id=p_owner and slot=p_slot;
  return jsonb_build_object('claimed',item.lease=p_lease,'payload',item.payload);
end $$;
revoke execute on function public.revision_claim(uuid,text,text) from public,anon,authenticated;
grant execute on function public.revision_claim(uuid,text,text) to service_role;

-- Keep previews out of normal account reads. The file trigger saves and removes them atomically.
create table if not exists public.revision_pictures (
 owner_id uuid not null references public.revision_accounts(id) on delete cascade,
 file_id text not null, slot integer not null check (slot between 0 and 11),
 picture text not null check (length(picture) <= 180000),
 expires bigint not null,
 primary key(owner_id,file_id,slot)
);
alter table public.revision_pictures enable row level security;
revoke all on public.revision_pictures from public,anon,authenticated;
grant select,insert,delete on public.revision_pictures to service_role;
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
  if tg_op='UPDATE' then
    if jsonb_array_length(old.library->'courses')>jsonb_array_length(new.library->'courses')
       or jsonb_array_length(old.library->'files')>jsonb_array_length(latest) then
      delete from public.revision_prepared where owner_id=new.id;
    end if;
    delete from public.revision_pictures p where p.owner_id=new.id
      and not exists(select from jsonb_array_elements(latest) f where f->>'id'=p.file_id);
    if exists(select from jsonb_array_elements(latest) f where f ? 'incoming') then
      insert into public.revision_pictures(owner_id,file_id,slot,picture,expires)
        select new.id,f->>'id',(pos-1)::integer,data,(f->>'expires')::bigint
        from jsonb_array_elements(latest) f cross join lateral
          jsonb_array_elements_text(f->'incoming') with ordinality as it(data,pos);
      select jsonb_agg(f-'incoming' order by ord) into latest
        from jsonb_array_elements(latest) with ordinality as it(f,ord);
    end if;
  end if;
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
  delete from public.revision_prepared where expires<=ts;
  delete from public.revision_usage where stamp < (statement_timestamp() at time zone 'UTC')::date;
  update public.revision_rooms set state=state-'call',rev=rev+1
    where state ? 'call' and (state->'call'->>'until')::bigint<=ts;
  update public.revision_accounts set plan='free',plan_version=plan_version+1,
    plan_state=case when request_months is null then 'expired' else 'pending' end
    where plan='pro' and pro_until<=statement_timestamp();
  return changed;
end $$;
revoke execute on function public.revision_cleanup() from public,anon,authenticated;
grant execute on function public.revision_cleanup() to service_role;
do $initial$ begin perform public.revision_cleanup(); end $initial$;

-- Supabase Cron is optional. Edge Function revision also checks expiry on library visits.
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

-- Проверка установки. Выводятся только результаты проверок и счётчики.
do $check$
declare
  scheduled boolean := false;
begin
  if exists(select from pg_namespace where nspname='cron'
            and has_schema_privilege(oid,'USAGE')) then
    if to_regclass('cron.job') is not null and
       has_table_privilege(to_regclass('cron.job'), 'SELECT') then
      execute $query$
      select exists (
        select from cron.job
        where jobname='revision-cleanup-36h' and active and schedule='* * * * *'
          and database = current_database() and command='select public.revision_cleanup()'
      )
      $query$ into scheduled;
    end if;
  end if;
  perform set_config('revision.cron_check',case when scheduled then 'scheduled' else 'server only' end,false);
end $check$;
with expected(tbl) as (
  values ('public.revision_accounts'),('public.revision_profiles'),('public.revision_rooms'),('public.revision_usage')
), permissions as (
  select bool_and(c.relrowsecurity
    and not has_table_privilege('anon',tbl,'SELECT,INSERT,UPDATE,DELETE')
    and not has_table_privilege('authenticated',tbl,'SELECT,INSERT,UPDATE,DELETE')
    and has_table_privilege('service_role',tbl,'SELECT')
    and has_table_privilege('service_role',tbl,'INSERT')
    and has_table_privilege('service_role',tbl,'UPDATE')
    and has_table_privilege('service_role',tbl,'DELETE')) and count(*)=4 as tables_ok
  from expected join pg_class c on c.oid=to_regclass(tbl)
)
select tables_ok,
  has_function_privilege('service_role','public.revision_cleanup()','execute')
    and not has_function_privilege('anon','public.revision_cleanup()','execute')
    and not has_function_privilege('authenticated','public.revision_cleanup()','execute')
    and has_function_privilege('service_role','public.revision_reserve(uuid,text,int,int)','execute')
    and not has_function_privilege('anon','public.revision_reserve(uuid,text,int,int)','execute')
    and not has_function_privilege('authenticated','public.revision_reserve(uuid,text,int,int)','execute') 
    and not has_function_privilege('anon','public.revision_plan(uuid,text,text,integer,bigint)','execute')
    and not has_function_privilege('authenticated','public.revision_plan(uuid,text,text,integer,bigint)','execute')
    and has_function_privilege('service_role','public.revision_plan(uuid,text,text,integer,bigint)','execute')
    and has_function_privilege('service_role','public.revision_claim(uuid,text,text)','execute')
    and not has_function_privilege('authenticated','public.revision_claim(uuid,text,text)','execute')
    and not has_function_privilege('anon','public.revision_claim(uuid,text,text)','execute')
    and not has_table_privilege('authenticated','public.revision_prepared','SELECT,INSERT,UPDATE,DELETE')
    and not has_table_privilege('anon','public.revision_prepared','SELECT,INSERT,UPDATE,DELETE')
    and not has_table_privilege('authenticated','public.revision_pictures','SELECT,INSERT,UPDATE,DELETE')
    and not has_table_privilege('anon','public.revision_pictures','SELECT,INSERT,UPDATE,DELETE')
    and has_table_privilege('service_role','public.revision_pictures','SELECT')
    and not has_table_privilege('authenticated','public.revision_plan_events','SELECT,INSERT,UPDATE,DELETE')
    and not has_table_privilege('anon','public.revision_plan_events','SELECT,INSERT,UPDATE,DELETE') as rpc_ok,
  exists(select from pg_trigger where tgrelid='public.revision_accounts'::regclass
         and tgname='revision_stamp' and tgenabled in ('O','A')) as trigger_ok,
  to_regclass('public.revision_next_expiry_idx') is not null
    and to_regclass('public.revision_one_pair') is not null
    and to_regclass('public.revision_directory_idx') is not null
    and to_regclass('public.revision_host') is not null
    and to_regclass('public.revision_guest') is not null
    and to_regclass('public.revision_room_exp') is not null as indexes_ok,
  (select count(*) from public.revision_accounts where next_expiry<=extract(epoch from now())-120) as overdue_accounts,
  (select count(*) from public.revision_rooms where status<>'blocked' and expires<=extract(epoch from now())-120) as overdue_rooms,
  current_setting('revision.cron_check') as cron_status,
  (select count(*) from public.revision_accounts where is_admin) as admin_count
from permissions;
