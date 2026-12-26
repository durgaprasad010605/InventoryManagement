-- Run in Supabase SQL Editor after 002_owner.sql. Keeps existing shop records.
begin;
create or replace function public.transact(action text,key uuid,data jsonb) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare
target uuid:=(data->>'id')::uuid; rec jsonb; v catalog%rowtype; bid uuid; x uuid; n int; oldqty int; amt numeric(14,2):=(data->>'paid')::numeric; disc numeric(14,2):=coalesce((data->>'discount')::numeric,0); gross numeric:=0; due numeric:=0; net numeric; taxamt numeric; cut numeric; allocated numeric:=0; rate numeric; storeinfo jsonb; details_row jsonb; lines jsonb:='[]'; methodname text:=data->>'method'; resultid uuid:=key; reasonstr text:=action;
begin
if not owner_ok() then raise exception 'Owner required';end if;
insert into requests values(key,action,key) on conflict do nothing;
if not found then return (select result from requests where id=key);end if;
select info into storeinfo from business_settings;
if action='Repay' then
update debt_records set paid=paid+amt where id=target and amt>0 and paid+amt<=total;
if not found then raise exception 'Check outstanding amount';end if;
insert into debt_payments(bill,amount,method,notes) values(target,amt,methodname,data->>'notes');
elsif action='Delete debt' then
delete from debt_records where id=target and data->>'offline'='true' and paid=(data->>'expected')::numeric;
if not found then raise exception 'Refresh and confirm offline PDF';end if;
elsif action='Delete design' then
if exists(select from catalog where product=target and qty<>0) then raise exception 'Stock remains';end if;
delete from inventory where id in(select id from product_variants where product=target);
delete from product_variants where product=target;
delete from products where id=target;
elsif action='Design' then
insert into brands(name) select trim(data->>'brand') where trim(data->>'brand')<>'' on conflict do nothing;
select id into bid from brands where name=trim(data->>'brand');
resultid:=coalesce(target,key);
insert into products(id,name,brand,category,sizing,image,description,active) values(resultid,data->>'name',bid,(data->>'category')::uuid,data->>'sizing',data->>'image',data->>'description',(data->>'active')::boolean)
on conflict(id) do update set name=excluded.name,brand=excluded.brand,category=excluded.category,sizing=excluded.sizing,image=excluded.image,description=excluded.description,active=excluded.active;
for rec in select value from jsonb_array_elements(data->'items') loop
if nullif(trim(rec->>'sku'),'') is null or (rec->>'minimum')::integer is null or (rec->>'tax')::numeric is null then raise exception 'Check SKU, tax and reorder level';end if;
if not (case data->>'sizing'
when 'Kids' then rec->>'size' in ('08','09','10','11','12','13')
when 'Boys' then rec->>'size' ~ '^([1-9]|1[012])$'
when 'Girls' then rec->>'size' ~ '^[1-9]$'
else false end) then raise exception 'Size does not match design range';end if;
if exists(select from categories where id=(data->>'category')::uuid and name='School Shoes') and rec->>'colour' not in ('White','Black') then raise exception 'Choose White or Black';end if;
insert into product_variants(product,sku,barcode,size,colour,cost,price,tax) values(resultid,trim(rec->>'sku'),nullif(trim(rec->>'barcode'),''),rec->>'size',trim(rec->>'colour'),(rec->>'cost')::numeric,(rec->>'price')::numeric,(rec->>'tax')::numeric)
on conflict(product,colour,size) do update set cost=excluded.cost,price=excluded.price,sku=excluded.sku,barcode=excluded.barcode,tax=excluded.tax returning id into x;
insert into inventory(id,minimum) values(x,(rec->>'minimum')::int) on conflict(id) do update set minimum=excluded.minimum;
end loop;
elsif action in ('Sale','Credit','Receive','Adjust') then
if coalesce(jsonb_array_length(data->'items'),0)=0 then raise exception 'Choose items';end if;
if action='Receive' then insert into stock_receipts(id) values(key);end if;
if action='Adjust' then reasonstr:='Adjust: '||nullif(trim(data->>'reason'),'');if reasonstr is null then raise exception 'Reason required';end if;end if;
for rec in select value from jsonb_array_elements(data->'items') order by value->>'id' loop
x:=(rec->>'id')::uuid;n:=(rec->>'qty')::int;

-- A loose line is a receipt snapshot, never a product or stock movement.
if rec->>'loose'='true' then
 if action not in ('Sale','Credit') or x is null or n is null or n<=0 or length(btrim(rec->>'name'))>100 then
   raise exception 'Invalid loose item';
 end if;
 net:=(rec->>'price')::numeric;
 cut:=coalesce((rec->>'discount')::numeric,0);
 if net is null or net<=0 or net>999999999999.99 or net<>round(net,2) or cut<0 or cut>net*n or cut<>round(cut,2) then
   raise exception 'Check loose item price or discount';
 end if;
 gross:=gross+net*n-cut;
 lines:=lines||jsonb_build_object('loose',true,'name',coalesce(nullif(btrim(rec->>'name'),''),'Loose item'),
  'category','Loose item','size','','colour','','price',net,'qty',n,'discount',cut,'tax',0);
 continue;
end if;
select qty into strict oldqty from inventory where id=x for update;
if action='Adjust' and oldqty is distinct from (rec->>'expected')::int then raise exception 'Stock changed. Refresh first';end if; select * into strict v from catalog where id=x;
if n is null or n=0 or (n<0 and action<>'Adjust') then raise exception 'Check quantity';end if;
if action in ('Sale','Credit') then
if not v.active or v.price is distinct from (rec->>'price')::numeric or v.tax is distinct from (rec->>'tax')::numeric then raise exception 'Product changed. Refresh bill';end if;
cut:=coalesce((rec->>'discount')::numeric,0);
if cut<0 or cut>v.price*n or cut<>round(cut,2) then raise exception 'Check item discount';end if;
gross:=gross+v.price*n-cut;
lines:=lines||jsonb_build_object('id',x,'name',v.name,'category',v.category,'size',v.size,'colour',v.colour,'price',v.price,'cost',v.cost,'qty',n,'discount',cut,'tax',v.tax);
n:=-n;
elsif action='Receive' then
update product_variants set cost=(rec->>'cost')::numeric where id=x;
insert into stock_receipt_items(receipt,variant,qty,cost) values(key,x,n,(rec->>'cost')::numeric);
end if;
if oldqty+n<0 then raise exception 'Insufficient stock for % % size %',v.name,v.colour,v.size;end if;
update inventory set qty=oldqty+n,updated=now() where id=x;
insert into stock_movements(variant,previous,change,updated,reason) values(x,oldqty,n,oldqty+n,reasonstr);
end loop;
if action in ('Sale','Credit') then
if disc<0 or disc>gross then raise exception 'Check bill discount';end if;
if action='Sale' then insert into sales(id,total,paid) values(key,0,0);
else insert into debt_records(id,total,paid) values(key,0,0);end if;
for rec in select value from jsonb_array_elements(lines) loop
n:=(rec->>'qty')::int;x:=(rec->>'id')::uuid;
net:=n*(rec->>'price')::numeric-(rec->>'discount')::numeric;
cut:=case when gross=0 then 0 else round(disc*net/gross,2) end;
disc:=disc-cut;gross:=gross-net;net:=net-cut;rate:=(rec->>'tax')::numeric;
taxamt:=round(net*rate/(case when storeinfo->>'treatment'='Inclusive' then 100+rate else 100 end),2);
if storeinfo->>'treatment'<>'Inclusive' then net:=net+taxamt;end if;
due:=due+net;
details_row:=rec||jsonb_build_object('amount',net,'taxAmount',taxamt,'billDiscount',cut);
if action='Sale' then insert into sale_items(bill,variant,qty,details) values(key,x,n,details_row);
else insert into debt_items(bill,variant,qty,details) values(key,x,n,details_row);end if;
end loop;
if due is distinct from (data->>'total')::numeric or amt is null or methodname is null then raise exception 'Check payment and total';end if;
if action='Sale' then
if amt<>due then raise exception 'Use credit for unpaid bills';end if;
update sales set total=due,paid=amt,method=methodname,customer=data->>'customer',phone=data->>'phone',notes=data->>'notes',discount=coalesce((data->>'discount')::numeric,0),store=storeinfo where id=key;
insert into sale_payments(bill,amount,method) values(key,amt,methodname);
else
if coalesce(trim(data->>'customer'),'')='' or amt>=due then raise exception 'Enter customer and unpaid balance';end if;
update debt_records set total=due,paid=amt,method=methodname,customer=data->>'customer',phone=data->>'phone',notes=data->>'notes',discount=coalesce((data->>'discount')::numeric,0),store=storeinfo where id=key;
insert into debt_payments(bill,amount,method,notes) values(key,amt,methodname,'Initial payment');
end if;
end if;
else raise exception 'Unknown operation';end if;
update requests set result=resultid where id=key;
return resultid;
end$$;
create or replace view public.overview with(security_invoker=true) as select * from
(select count(distinct product) designs,count(*) variants,coalesce(sum(qty),0) pairs,count(*) filter(where status='Low') low,count(*) filter(where qty=0) empty from catalog) a,
(select coalesce(sum(total),0) monthly,coalesce(sum(total) filter(where created>=date_trunc('day',now(),'Asia/Kolkata')),0) today from sales where created>=date_trunc('month',now(),'Asia/Kolkata')) b,
(select coalesce(sum(balance),0) outstanding,count(distinct (customer,phone)) filter(where balance>0) customers,count(*) credits,count(*) filter(where status='Unpaid') unpaid,count(*) filter(where status='Partial') partial,count(*) filter(where status='Paid') settled from debts) c,
(select coalesce(sum(qty),0) sold from sale_items join sales on sales.id=bill where variant is not null and created>=date_trunc('day',now(),'Asia/Kolkata')) d;
create or replace function public.archive_checks(period text, file_path text, file_bytes bigint, file_digest text,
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
      having coalesce(sum(i.qty) filter(where i.variant is not null),0)=pair_count and count(distinct i.bill)=bill_count and sum((i.details->>'amount')::numeric)=revenue)
    then raise exception 'Sales changed or incomplete. Generate the PDF again'; end if;
end $$;
commit;
