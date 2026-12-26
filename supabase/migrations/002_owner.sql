begin;
-- Also upgrades the original shop while retaining its owner UUID.
alter table public.profiles
  add column if not exists username text,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();
update public.profiles set username='owner' where username is null;
alter table public.profiles alter column username set not null;
create unique index if not exists profiles_username_key on public.profiles(username);
create unique index if not exists one_shop_profile on public.profiles ((true));
alter table public.profiles drop column if exists singleton;
alter table public.profiles add constraint username_valid check (username=btrim(username) and length(username) between 1 and 64);
create function public.touch_profile() returns trigger language plpgsql set search_path='' as $$
begin new.updated_at=clock_timestamp(); return new; end $$;
create trigger touch_profile before update on public.profiles for each row execute function public.touch_profile();
grant update(username) on public.profiles to authenticated;
create policy rename_self on public.profiles for update to authenticated
using (id=auth.uid()) with check (id=auth.uid());

-- Only a boolean is available before login. Profile rows remain private.
create function public.matches_login(candidate text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select from public.profiles where lower(username)=lower(btrim(candidate)))
$$;
revoke all on function public.matches_login(text) from public;
grant execute on function public.matches_login(text) to anon,authenticated;

create policy add_monthly_pdf on storage.objects for insert to authenticated
with check(bucket_id='sales-archives' and public.owner_ok()
  and name ~ '^[0-9]{4}-[0-9]{2}-[0-9a-f-]{36}[.]pdf$');

drop function if exists public.cleanup(text);
create function public.archive_checks(period text, file_path text, file_bytes bigint, file_digest text,
  bill_count integer, pair_count integer, revenue numeric)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare start_date timestamptz; end_date timestamptz;
begin
 if not owner_ok() or period is null or period !~ '^[0-9]{4}-(0[1-9]|1[012])$'
    or period>=to_char(now() at time zone 'Asia/Kolkata','YYYY-MM') then
    raise exception 'Choose a completed month'; end if;
 if file_path is null or file_path !~ ('^'||period||'-[0-9a-f-]{36}[.]pdf$')
    or file_digest is null or file_digest !~ '^[0-9a-f]{64}$'
    or not exists(select from storage.objects where bucket_id='sales-archives' and name=file_path
      and metadata->>'mimetype'='application/pdf' and (metadata->>'size')::bigint=file_bytes and file_bytes>0)
    then raise exception 'Archive file missing or changed'; end if;
 start_date:=(period||'-01')::date::timestamp at time zone 'Asia/Kolkata';
 end_date:=((period||'-01')::date+interval '1 month') at time zone 'Asia/Kolkata';
 if not exists(select from sales where created>=start_date and created<end_date
      having count(*)=bill_count and count(*)>0 and sum(total)=revenue)
    or not exists(select from sale_items i join sales s on s.id=i.bill where s.created>=start_date and s.created<end_date
      having sum(i.qty)=pair_count and count(distinct i.bill)=bill_count and sum((i.details->>'amount')::numeric)=revenue)
    then raise exception 'Sales changed or incomplete. Generate the PDF again'; end if;
end $$;
revoke all on function public.archive_checks(text,text,bigint,text,integer,integer,numeric) from public,anon,authenticated;

create function public.record_archive(period text,file_path text,file_bytes bigint,file_digest text,
 bill_count integer,pair_count integer,revenue numeric)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not owner_ok() then raise exception 'Owner required';end if;
 perform archive_checks(period,file_path,file_bytes,file_digest,bill_count,pair_count,revenue);
 insert into monthly_sales_archives(month,path,bytes,digest,transactions,pairs,total,status)
 values(period,file_path,file_bytes,file_digest,bill_count,pair_count,revenue,'Verified')
 on conflict(month) do update set path=excluded.path,bytes=excluded.bytes,digest=excluded.digest,
 transactions=excluded.transactions,pairs=excluded.pairs,total=excluded.total,status='Verified',created=now()
 where not monthly_sales_archives.removed;
 if not found then raise exception 'Month already cleared';end if;
end $$;

create function public.cleanup(period text,verified_digest text,confirmed boolean)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare a monthly_sales_archives%rowtype;
begin
 if not owner_ok() or confirmed is not true then raise exception 'Owner confirmation required';end if;
 select * into strict a from monthly_sales_archives where month=period and status='Verified'
   and not removed and digest=verified_digest for update;
 perform archive_checks(period,a.path,a.bytes,a.digest,a.transactions,a.pairs,a.total);
 delete from sales where to_char(created at time zone 'Asia/Kolkata','YYYY-MM')=period;
 update monthly_sales_archives set removed=true where month=period;
end $$;
revoke all on function public.record_archive(text,text,bigint,text,integer,integer,numeric),public.cleanup(text,text,boolean) from public,anon;
grant execute on function public.record_archive(text,text,bigint,text,integer,integer,numeric),public.cleanup(text,text,boolean) to authenticated;
commit;
