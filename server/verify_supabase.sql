-- Run after supabase.sql in the same project as postgres. No user content is returned.
do $check$
declare
  scheduled boolean := false;
begin
  if to_regclass('cron.job') is not null then
    execute $query$
      select exists (
        select from cron.job
        where jobname='revision-cleanup-36h' and active and schedule='* * * * *'
          and database = current_database() and command='select public.revision_cleanup()'
      )
    $query$ into scheduled;
  end if;
  perform set_config('revision.cron_check',case when scheduled then 'scheduled' else 'server only' end,false);
end $check$;
with expected(tbl) as (
  values ('public.revision_accounts'),('public.revision_profiles'),('public.revision_rooms')
), permissions as (
  select bool_and(c.relrowsecurity
    and not has_table_privilege('anon',tbl,'SELECT,INSERT,UPDATE,DELETE')
    and not has_table_privilege('authenticated',tbl,'SELECT,INSERT,UPDATE,DELETE')
    and has_table_privilege('service_role',tbl,'SELECT')
    and has_table_privilege('service_role',tbl,'INSERT')
    and has_table_privilege('service_role',tbl,'UPDATE')
    and has_table_privilege('service_role',tbl,'DELETE')) and count(*)=3 as tables_ok
  from expected join pg_class c on c.oid=to_regclass(tbl)
)
select tables_ok,
  has_function_privilege('service_role','public.revision_cleanup()','execute')
    and not has_function_privilege('anon','public.revision_cleanup()','execute')
    and not has_function_privilege('authenticated','public.revision_cleanup()','execute') as rpc_ok,
  exists(select from pg_trigger where tgrelid='public.revision_accounts'::regclass
         and tgname='revision_stamp' and tgenabled in ('O','A')) as trigger_ok,
  to_regclass('public.revision_next_expiry_idx') is not null
    and to_regclass('public.revision_one_pair') is not null as indexes_ok,
  (select count(*) from public.revision_accounts where next_expiry<=extract(epoch from now())-120) as overdue_accounts,
  (select count(*) from public.revision_rooms where status<>'blocked' and expires<=extract(epoch from now())-120) as overdue_rooms,
  current_setting('revision.cron_check') as cron_status
from permissions;
