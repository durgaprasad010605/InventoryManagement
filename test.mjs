import {
  groupedCatalog,
  planDesign,
  checkoutRows,
  adjustment,
} from "./lib/inventory.js";
import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import fs from "node:fs";
import { monthly, billTables, report } from "./lib/pdf.js";
import { verify, clearMonth } from "./lib/archive.js";
import { sizes, calculate, splitPayment, paymentParts } from "./lib/shop.js";
const db = new PGlite();
const uuid = () => crypto.randomUUID();
const owner = uuid();
const sql = async (q, p = []) => (await db.query(q, p)).rows[0];
const rpc = async (action, data, key = uuid()) =>
  (await sql("select transact($1,$2,$3) id", [action, key, data])).id;
try {
  await db.exec(
    `create role anon;create role authenticated;create schema auth;create schema storage;create table storage.objects(bucket_id text,name text,metadata jsonb);create table storage.buckets(id text,name text,public boolean);create table auth.users(id uuid primary key);insert into auth.users values('${owner}');create function auth.uid() returns uuid language sql as $$select '${owner}'::uuid$$;`,
  );
  await db.exec(fs.readFileSync("supabase/migrations/001_shop.sql", "utf8"));
  await db.exec(fs.readFileSync("supabase/migrations/002_owner.sql", "utf8"));
  await db.exec(
    fs.readFileSync("supabase/migrations/003_loose_items.sql", "utf8"),
  );
  await assert.rejects(rpc("Sale", {}), /Owner/);
  await db.exec(`insert into profiles(id,username) values('${owner}','Shop')`);
  await db.exec("set role anon");
  assert.equal((await sql("select matches_login('shop') yes")).yes, true);
  assert.equal((await sql("select matches_login('other') yes")).yes, false);
  await assert.rejects(sql("select * from profiles"), /permission/);
  await db.exec(
    "reset role; set role authenticated;update profiles set username='store';reset role",
  );
  assert.equal((await sql("select matches_login('store') yes")).yes, true);
  await db.exec(
    "create or replace function auth.uid() returns uuid language sql as $$select null::uuid$$;set role authenticated",
  );
  assert.equal(await sql("select * from categories"), undefined);
  await assert.rejects(rpc("Sale", {}), /Owner/);
  await db.exec(
    `reset role;create or replace function auth.uid() returns uuid language sql as $$select '${owner}'::uuid$$`,
  );
  assert.deepEqual(sizes.Kids, ["08", "09", "10", "11", "12", "13"]);
  assert.equal(sizes.Boys.length, 10);
  assert.equal(sizes.Girls.length, 9);
  const category = (
    await sql("select id from categories where name='School Shoes'")
  ).id;
  const items = ["Black", "White"].flatMap((colour) =>
    ["08", "11", "12"].map((size) => ({
      sku: uuid(),
      size,
      colour,
      cost: 100,
      price: 450,
      tax: 5,
      minimum: 2,
    })),
  );
  await rpc("Design", {
    category,
    name: "School",
    sizing: "Kids",
    active: true,
    items,
  });
  await assert.rejects(
    rpc("Design", {
      category,
      name: "Bad size",
      sizing: "Girls",
      active: true,
      items: [{ ...items[0], size: "12" }],
    }),
    /range/,
  );
  await rpc("Design", {
    category,
    name: "Adults",
    sizing: "Boys",
    active: true,
    items: [...sizes.Boys, "11", "12"].map((size) => ({
      ...items[0],
      sku: uuid(),
      size,
    })),
  });
  const v = await sql(
    "select * from catalog where colour='Black' and size='08'",
  );
  const qty = async () =>
    (await sql("select qty from inventory where id=$1", [v.id])).qty;
  const line = { ...v, qty: 2, discount: 0 };
  await rpc("Receive", { items: [{ ...line, qty: 20 }] });
  await rpc("Receive", { items: [line] });
  assert.equal(await qty(), 22);
  const bill = {
    items: [line],
    customer: "Ravi",
    paid: 945,
    total: 945,
    method: "Cash",
  };
  assert.equal(calculate([line], 0, false).total, bill.total);
  const id = await rpc("Sale", bill);
  await rpc("Sale", bill, id);
  assert.equal(await qty(), 20);
  assert.equal(
    (await sql("select qty from catalog where colour='White' and size='08'"))
      .qty,
    0,
  );
  await assert.rejects(
    rpc("Sale", { ...bill, items: [{ ...line, qty: 100 }] }),
    /Insufficient/,
  );
  const debt = await rpc("Credit", { ...bill, paid: 200 });
  await rpc("Repay", { id: debt, paid: 100, method: "Cash" });
  await assert.rejects(rpc("Repay", { id: debt, paid: 1000 }), /outstanding/);
  assert.equal(await qty(), 18);
  assert.equal(Number((await sql("select balance from debts")).balance), 645);
  await db.exec("set role authenticated");
  assert.ok(await sql("select * from overview"));
  await assert.rejects(sql("delete from inventory"), /permission/);
  await db.exec("reset role");
  await db.exec("update sales set created='2020-01-15'");
  await assert.rejects(sql("select cleanup('2020-01','bad',true)"));
  const b = await sql(
    "select to_jsonb(s.*)||jsonb_build_object('sale_items',(select jsonb_agg(i.*) from sale_items i)) as bill from sales s",
  );
  const { pdf, summary } = monthly({ name: "Footwear" }, "2020-01", [b.bill]);
  const mixed = splitPayment(945, 300.5);
  assert.deepEqual(paymentParts(mixed, 94500), [
    ["Cash", 30050],
    ["UPI", 64450],
  ]);
  assert.throws(() => splitPayment(945, 945));
  assert.throws(() => splitPayment(945, -1));
  const many = Array.from({ length: 25 }, () => ({
    ...b.bill,
    id: uuid(),
    method: mixed,
  }));
  const multi = monthly({ name: "Footwear" }, "2020-01", many);
  assert.ok(multi.pdf.getNumberOfPages() > 1);
  assert.ok(
    multi.pdf.output().includes("Method Cash") &&
      multi.pdf.output().includes("Method UPI"),
  );
  await verify(
    new Uint8Array(multi.pdf.output("arraybuffer")),
    many,
    multi.summary,
    multi.pdf.getNumberOfPages(),
  );
  const long = report({ name: "Test" }, "Inventory", [
    {
      head: ["Design", "Pairs"],
      body: many.flatMap(() => Array(5).fill(["School shoe", 2])),
    },
  ]);
  assert.equal(
    long.output().split("(Design)").length - 1,
    long.getNumberOfPages(),
  );
  assert.ok(
    report({ name: "Shop" }, "Invoice", billTables(b.bill, true), true)
      .output()
      .includes("Amount"),
  );
  const bytes = Buffer.from(pdf.output("arraybuffer"));
  const digest = await verify(bytes, [b.bill], summary, pdf.getNumberOfPages());
  const path = "2020-01-" + uuid() + ".pdf";
  const record = (count = 1) =>
    sql("select record_archive('2020-01',$1,$2,$3,$4,2,945)", [
      path,
      bytes.length,
      digest,
      count,
    ]);
  await assert.rejects(record(), /missing/);
  await sql("insert into storage.objects values('sales-archives',$1,$2)", [
    path,
    { size: bytes.length, mimetype: "application/pdf" },
  ]);
  await db.exec("set role authenticated");
  await assert.rejects(record(2), /incomplete/);
  await record();
  await assert.rejects(
    sql("select cleanup('2020-01',$1,false)", [digest]),
    /confirmation/,
  );
  await assert.rejects(sql("select cleanup('2020-01','other',true)"));
  await assert.rejects(
    verify(bytes, [b.bill], "wrong", pdf.getNumberOfPages()),
    /mismatch/,
  );
  const mock = {
    storage: {
      from: () => ({ download: () => ({ data: new Blob(["wrong"]) }) }),
    },
  };
  await assert.rejects(
    clearMonth(mock, { path, digest }, () => true),
    /verification/,
  );
  assert.ok(await sql("select * from sales"));
  await sql("select cleanup('2020-01',$1,true)", [digest]);
  await db.exec("reset role");
  assert.equal(await qty(), 18);
  assert.equal(await sql("select * from sales"), undefined);
  assert.ok(await sql("select * from storage.objects"));
  const d = await sql(
    "select to_jsonb(s.*)||jsonb_build_object('debt_items',(select jsonb_agg(i.*) from debt_items i),'debt_payments',(select jsonb_agg(p.*) from debt_payments p)) as bill from debt_records s",
  );
  assert.ok(
    report(d.bill.store, "Debt", billTables(d.bill)).output().includes("Ravi"),
  );
  await assert.rejects(rpc("Delete debt", { id: debt, expected: 300 }));
  await rpc("Delete debt", { id: debt, offline: true, expected: 300 });
  assert.equal(await sql("select * from debts"), undefined);
  const loose = { id: uuid(), loose: true, price: 25, qty: 2, discount: 5 };
  const standalone = { items: [loose], method: "UPI", paid: 45, total: 45 };
  const before = await sql("select count(*) from stock_movements");
  const looseId = await rpc("Sale", standalone);
  await rpc("Sale", standalone, looseId);
  assert.equal(await qty(), 18);
  assert.deepEqual(await sql("select count(*) from stock_movements"), before);
  assert.equal(Number((await sql("select sold from overview")).sold), 0);
  const looseRow = await sql("select * from sale_items where bill=$1", [
    looseId,
  ]);
  assert.equal(looseRow.variant, null);
  assert.equal(looseRow.details.name, "Loose item");
  const looseReport = monthly({ name: "Test" }, "2020-01", [
    {
      ...standalone,
      id: looseId,
      created: new Date().toISOString(),
      sale_items: [looseRow],
    },
  ]);
  assert.equal(looseReport.pairs, 0);
  assert.equal(looseReport.total, 45);
  await assert.rejects(
    rpc("Sale", { ...standalone, items: [{ ...loose, price: -1 }] }),
    /price/,
  );
  await rpc("Sale", {
    ...bill,
    items: [line, { ...loose, name: "Laces" }],
    total: 990,
    paid: 990,
  });
  assert.equal(await qty(), 16);
  assert.equal(Number((await sql("select sold from overview")).sold), 2);
  await rpc("Credit", { ...standalone, customer: "Ravi", paid: 15 });
  assert.equal(await qty(), 16);
  assert.equal((await sql("select * from debt_items")).variant, null);
  const duplicate = {
    ...v,
    sku: uuid(),
    price: Number(v.price),
    cost: 123,
    tax: Number(v.tax),
  };
  const newProduct = await rpc("Design", {
    category,
    name: "School",
    sizing: "Kids",
    active: true,
    items: [duplicate],
  });
  const second = await sql("select * from catalog where product=$1", [
    newProduct,
  ]);
  await rpc("Receive", { items: [{ id: second.id, cost: 123, qty: 7 }] });
  const records = (
    await db.query(
      "select * from catalog where name='School' and size='08' and colour='Black'",
    )
  ).rows;
  const combined = groupedCatalog(records)[0];
  assert.equal(combined.length, 1);
  assert.equal(combined[0].qty, 23);
  const data = {
    name: " school ",
    category,
    sizing: "Kids",
    active: true,
    items: [{ ...duplicate, id: null, added: 4 }],
  };
  const plan = planDesign(data, "School Shoes", records);
  assert.equal(plan.design.items.length, 0);
  assert.ok(plan.received[0].id);
  assert.equal(
    planDesign(
      { ...data, items: [{ ...duplicate, size: "09", id: null }] },
      "School Shoes",
      records,
    ).design.items.length,
    1,
  );
  assert.equal(
    planDesign(
      { ...data, items: [{ ...duplicate, price: 500 }] },
      "School Shoes",
      records,
    ).design.id,
    undefined,
  );
  assert.equal(adjustment(combined[0], -22).length, 2);
  const rows = checkoutRows([
    { ...combined[0], qty: 20, available: 23, discount: 100 },
  ]);
  assert.equal(rows.length, 2);
  const expected = calculate(rows, 0, false).total;
  await rpc("Sale", {
    items: rows,
    total: expected,
    paid: expected,
    method: "Cash",
  });
  assert.equal(
    Number(
      (
        await sql(
          "select sum(qty) remaining from catalog where name='School' and size='08' and colour='Black'",
        )
      ).remaining,
    ),
    3,
  );
  if (fs.existsSync("supabase/clear_test_data.sql")) {
    const settings = await sql("select * from business_settings");
    await db.exec(fs.readFileSync("supabase/clear_test_data.sql", "utf8"));
    assert.deepEqual(await sql("select * from business_settings"), settings);
    assert.equal((await sql("select id from profiles")).id, owner);
    for (const table of [
      "products",
      "inventory",
      "sales",
      "debt_records",
      "stock_movements",
      "monthly_sales_archives",
    ])
      assert.equal(await sql("select * from " + table), undefined);
  }
  console.log(
    "PostgreSQL stock, sale, credit, repayment, receipt and archive checks passed",
  );
} catch (e) {
  console.error(e.message, e.where, e.position, e.stack?.slice(0, 600));
  process.exitCode = 1;
} finally {
  await db.close();
}
