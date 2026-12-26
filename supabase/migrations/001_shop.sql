create table profiles(id uuid primary key references auth.users, username text unique not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create function owner_ok() returns boolean language sql stable security definer set search_path=public,pg_temp as $$select exists(select from profiles where id=auth.uid())$$;
create table categories(id uuid primary key default gen_random_uuid(), name text unique not null);
insert into categories(name) values ('Slippers'),('School Shoes'),('Boys'),('Girls'),('Kids');
create table brands(id uuid primary key default gen_random_uuid(),name text unique not null);
create table products(id uuid primary key default gen_random_uuid(), name text not null, category uuid references categories not null,brand uuid references brands, sizing text, description text,image text,active boolean default true, created timestamptz default now());
create table product_variants(id uuid primary key default gen_random_uuid(),product uuid references products not null,sku text unique not null, barcode text unique, size text not null check(size in ('08','09','1','2','3','4','5','6','7','8','9','10','11','12','13')),colour text not null check(trim(colour)<>''),cost numeric(14,2) not null check(cost>=0), price numeric(14,2) not null check(price>=0),tax numeric(5,2) default 0 check(tax between 0 and 100),unique(product,colour,size));
create table inventory(id uuid primary key references product_variants,qty integer not null default 0 check(qty>=0),minimum integer default 2 check(minimum>=0),updated timestamptz default now());
create table business_settings(id boolean primary key default true check(id), info jsonb not null);
insert into business_settings(info) values ('{"name":"SOLESTOCK","treatment":"Exclusive"}');
create table requests(id uuid primary key,action text,result uuid);
create table sales(id uuid primary key,created timestamptz default clock_timestamp(),customer text,phone text,notes text,method text,total numeric(14,2) not null check(total>=0),paid numeric(14,2) not null check(paid between 0 and total),discount numeric(14,2),store jsonb);
create table debt_records(like sales including all);
create table sale_items(id uuid primary key default gen_random_uuid(),bill uuid references sales on delete cascade, variant uuid references product_variants,qty int check(qty>0),details jsonb);
create table debt_items(like sale_items including all,foreign key(bill) references debt_records on delete cascade,foreign key(variant) references product_variants);
create table sale_payments(id uuid primary key default gen_random_uuid(),bill uuid references sales on delete cascade,amount numeric(14,2) check(amount>=0),method text,created timestamptz default now(),notes text);
create table debt_payments(like sale_payments including all,foreign key(bill) references debt_records on delete cascade);
create table stock_receipts(id uuid primary key,created timestamptz default now());
create table stock_receipt_items(id uuid primary key default gen_random_uuid(),receipt uuid references stock_receipts,variant uuid references product_variants,qty int check(qty>0),cost numeric(14,2));
create table stock_movements(id uuid primary key default gen_random_uuid(),variant uuid references product_variants,previous int,change int,updated int,reason text,created timestamptz default clock_timestamp());
create table monthly_sales_archives(month text primary key,path text,status text,transactions int,pairs int,total numeric(16,2),bytes bigint,created timestamptz default now(),removed boolean default false,digest text);
create index on sales(created);
create index on sale_items(bill);
create index on debt_items(bill);
create index on debt_payments(bill);
create index on stock_movements(variant);
do $$declare t text;begin
foreach t in array string_to_array('profiles categories brands products product_variants inventory business_settings requests sales sale_items sale_payments debt_records debt_items debt_payments stock_receipts stock_receipt_items stock_movements monthly_sales_archives',' ') loop
execute format('alter table %I enable row level security',t);
execute format('revoke all on %I from public,anon,authenticated',t);
execute format('grant select on %I to authenticated',t);
execute format('create policy read_owner on %I for select to authenticated using(owner_ok())',t);
end loop;end$$;
grant insert,update on categories,business_settings to authenticated;
create policy edit_categories on categories for all using(owner_ok()) with check(owner_ok());
create policy edit_shop on business_settings for all using(owner_ok()) with check(owner_ok());
create view catalog with(security_invoker=true) as select v.*,p.name,p.active,p.sizing,p.description,p.image,c.name category,b.name brand,i.qty,i.minimum,i.qty*v.cost worth,case when i.qty=0 then 'Out' when i.qty<=i.minimum then 'Low' else 'Available' end status,concat_ws(' ',p.name,c.name,b.name,v.sku,v.barcode,v.size,v.colour) search from product_variants v join products p on p.id=v.product join categories c on c.id=p.category left join brands b on b.id=p.brand join inventory i on i.id=v.id;
grant select on catalog to authenticated;

create function transact(action text,key uuid,data jsonb) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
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
create view debts with(security_invoker=true) as select d.*,total-paid balance,case when paid=total then 'Paid' when paid=0 then 'Unpaid' else 'Partial' end status,(select string_agg(details->>'name',' ') from debt_items where bill=d.id) products from debt_records d;
create view overview with(security_invoker=true) as select * from
(select count(distinct product) designs,count(*) variants,coalesce(sum(qty),0) pairs,count(*) filter(where status='Low') low,count(*) filter(where qty=0) empty from catalog) a,
(select coalesce(sum(total),0) monthly,coalesce(sum(total) filter(where created>=date_trunc('day',now(),'Asia/Kolkata')),0) today from sales where created>=date_trunc('month',now(),'Asia/Kolkata')) b,
(select coalesce(sum(balance),0) outstanding,count(distinct (customer,phone)) filter(where balance>0) customers,count(*) credits,count(*) filter(where status='Unpaid') unpaid,count(*) filter(where status='Partial') partial,count(*) filter(where status='Paid') settled from debts) c,
(select coalesce(sum(qty),0) sold from sale_items join sales on sales.id=bill where created>=date_trunc('day',now(),'Asia/Kolkata')) d;
create view pending_months with(security_invoker=true) as select distinct to_char(created at time zone 'Asia/Kolkata','YYYY-MM') as month from sales where created<date_trunc('month',now(),'Asia/Kolkata');
grant select on debts,overview,pending_months to authenticated;
insert into storage.buckets(id,name,public) values ('sales-archives','sales-archives',false),('footwear','footwear',false);
create policy shop_files on storage.objects for select to authenticated using(bucket_id in ('sales-archives','footwear') and owner_ok());
create policy add_images on storage.objects for insert to authenticated with check(bucket_id='footwear' and owner_ok());
alter table sales add column id_text text generated always as (id::text) stored;
create or replace view debts with(security_invoker=true) as select d.*,total-paid balance,case when paid=total then 'Paid' when paid=0 then 'Unpaid' else 'Partial' end status,(select string_agg(details->>'name',' ') from debt_items where bill=d.id) products,id::text id_text from debt_records d;
create function database_bytes() returns bigint language sql stable security definer set search_path=public,pg_temp as $$select case when owner_ok() then pg_database_size(current_database()) end$$;
