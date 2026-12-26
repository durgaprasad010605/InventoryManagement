import React, { useState as state, useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { Plus, Minus, ShoppingCart, ListFilter, Trash2 } from "lucide-react";
import {
  db,
  read,
  useRows,
  Field,
  Modal,
  Pager,
  State,
  notify,
  uid,
  all,
} from "./core";
import { calculate, sizes, money, splitPayment } from "../lib/shop";
import {
  designKey as groupKey,
  groupedCatalog,
  planDesign,
  adjustment,
  checkoutRows,
} from "../lib/inventory";
const groups = ["Boys", "Girls", "Shoes"];
const shoeStyles = ["Girls", "Boys", "Belt"];
const shoeCategory = (style) => "Shoes - " + style;
const shoeCategories = [
  "School Shoes",
  "Shoes",
  ...shoeStyles.map(shoeCategory),
];
const colours = ["Black", "White"];
const Receipt = React.lazy(() =>
  import("./Records").then((m) => ({ default: m.Receipt })),
);
function Photo({ path }) {
  const url = useRows(
    async () =>
      path
        ? (await read(db.storage.from("footwear").createSignedUrl(path, 3600)))
            .signedUrl
        : null,
    [path],
  );
  return url ? <img src={url} alt="" /> : null;
}
export default function Shop(props) {
  const { page, rev, cats, cart, C, settings, busy, save } = props,
    bill = page === 1,
    receive = page === 3;
  const query = useLocation().search.slice(1);
  const [filters, F] = state({}),
    [pageNo, P] = state(0),
    [design, D] = state(query === "new" ? {} : null),
    [adjust, A] = state(null),
    [amount, Q] = state(""),
    [reason, R] = state("Correction"),
    [basket, B] = state(false),
    [delivery, U] = state([]),
    [drafts, setDrafts] = state({}),
    [receipt, H] = state(null),
    [loose, showLoose] = state(false),
    [open, O] = state(false);
  const list = receive ? delivery : cart,
    set = receive ? U : C;
  const pairCount = list.reduce((a, b) => a + Number(b.qty), 0);
  const rows = useRows(async () => {
    await new Promise((r) => setTimeout(r, 200));
    function filtered(q) {
      if (page !== 2) q = q.eq("active", true);
      if (bill) q = q.gt("qty", 0);
      if (filters.category === "Shoes")
        q = q.in(
          "category",
          filters.style ? [shoeCategory(filters.style)] : shoeCategories,
        );
      else if (filters.category) q = q.eq("category", filters.category);

      for (const k of ["size", "colour"])
        if (filters[k]) q = q.eq(k, filters[k]);
      if (filters.search)
        q = q.ilike("search", "%" + filters.search.trim() + "%");
      return q;
    }
    // Collect all matching product IDs before pagination, including older duplicate designs.
    const ids = new Map(),
      stocked = new Set();
    for (let start = 0; ; start += 500) {
      const batch = await read(
        filtered(
          db
            .from("catalog")
            .select("product,name,brand,category,active,sizing,qty"),
        )
          .order(filters.sort || "name")
          .order("product")
          .order("id")
          .range(start, start + 499),
      );
      for (const row of batch) {
        const key = groupKey(row);
        if (!ids.has(key)) ids.set(key, new Set());
        ids.get(key).add(row.product);
        if (row.qty > 0) stocked.add(key);
      }
      if (batch.length < 500) break;
    }
    const keys = [...ids.keys()].filter((key) => receive || stocked.has(key));
    const start = pageNo * 20;
    const chosen = filters.status ? keys : keys.slice(start, start + 20);
    const products = chosen.flatMap((k) => [...ids.get(k)]);
    const variants = [];
    for (let i = 0; i < products.length; i += 30) {
      variants.push(
        ...(await all("catalog", "*", (q) =>
          filtered(q).in("product", products.slice(i, i + 30)),
        )),
      );
    }
    const grouped = new Map(
      groupedCatalog(variants).map((group) => [groupKey(group[0]), group]),
    );
    // Inventory retains the full size run for Add pairs, but only stocked designs get a card.
    const visible = chosen
      .map((key) =>
        (grouped.get(key) || []).filter(
          (r) =>
            !filters.status ||
            (filters.status === "Out" ? r.qty === 0 : r.qty > 0),
        ),
      )
      .filter((g) => g.length && (receive || g.some((r) => r.qty > 0)));
    return filters.status ? visible.slice(start, start + 20) : visible;
  }, [filters, pageNo, rev, page]);
  function field(k, label, options) {
    return (
      <Field
        label={label}
        value={filters[k]}
        options={options && [{ id: "", name: "All" }, ...options]}
        on={(v) => {
          F({ ...filters, [k]: v });
          P(0);
        }}
      />
    );
  }
  function add(r) {
    const exists = list.find((i) => i.id === r.id);
    if (bill && (exists?.qty || 0) >= r.qty)
      return notify("No more pairs available");
    set(
      exists
        ? list.map((i) => (i === exists ? { ...i, qty: +i.qty + 1 } : i))
        : [...list, { ...r, available: r.qty, qty: 1, discount: 0 }],
    );
  }
  return (
    <>
      <div className={page === 2 ? "" : "workspace"}>
        <div>
          <div className="row">
            {bill && (
              <button className="primary" onClick={() => showLoose(true)}>
                <Plus />
                Loose item
              </button>
            )}
            {page !== 1 && (
              <button className="primary" onClick={() => D({})}>
                <Plus />
                Add footwear
              </button>
            )}
            {page === 2 && (
              <Link className="btn" to="/receive">
                Restock
              </Link>
            )}
            <button onClick={() => O(!open)}>
              <ListFilter />
              Filters
            </button>
            {Object.values(filters).some(Boolean) && (
              <button
                onClick={() => {
                  F({});
                  P(0);
                }}
              >
                Clear
              </button>
            )}
          </div>
          {field("search", "Search design, brand, SKU or barcode")}
          {open && (
            <div className="grid2">
              {receive && field("status", "Stock", ["Available", "Out"])}
              {field("size", "Size", [...new Set(Object.values(sizes).flat())])}
              {field(
                "colour",
                "Colour",
                filters.category === "Shoes" ? colours : undefined,
              )}
              {field("sort", "Sort by", ["name", "qty", "price", "size"])}
            </div>
          )}
          <div className="chips">
            {groups.map((name) => (
              <button
                key={name}
                className={filters.category === name ? "selected" : ""}
                onClick={() => {
                  P(0);
                  F({
                    ...filters,
                    style: "",
                    category: filters.category === name ? "" : name,
                  });
                }}
              >
                {name}
              </button>
            ))}
          </div>
          {filters.category === "Shoes" && (
            <div className="chips">
              {shoeStyles.map((style) => (
                <button
                  key={style}
                  className={filters.style === style ? "selected" : ""}
                  onClick={() => {
                    P(0);
                    F({
                      ...filters,
                      style: filters.style === style ? "" : style,
                    });
                  }}
                >
                  {style}
                </button>
              ))}
            </div>
          )}
          <State
            rows={rows}
            empty={
              receive
                ? "No footwear found. Add a design or change your search."
                : "No matching pairs in stock. Use Receive stock to add pairs."
            }
          />
          <div className="products">
            {rows &&
              rows.map((group) => (
                <DesignCard
                  drafts={drafts}
                  setDrafts={setDrafts}
                  key={group[0].product}
                  group={group}
                  bill={bill}
                  receive={receive}
                  list={list}
                  set={set}
                  add={add}
                  edit={D}
                  busy={busy}
                  save={save}
                  adjust={(r) => {
                    A(r);
                    Q("");
                    R("Correction");
                  }}
                />
              ))}
          </div>
          <Pager page={pageNo} set={P} rows={rows} />
        </div>
        {page !== 2 && (
          <>
            <button className="floating primary" onClick={() => B(true)}>
              <ShoppingCart />
              {pairCount}{" "}
              {list.some((i) => i.loose)
                ? pairCount === 1
                  ? "item"
                  : "items"
                : pairCount === 1
                  ? "pair"
                  : "pairs"}{" "}
              · Review {bill ? "bill" : "receipt"}
            </button>
            <div className={"basket panel " + (basket ? "shown" : "")}>
              <button className="back" onClick={() => B(false)}>
                ← Keep browsing
              </button>
              <Basket
                {...props}
                key={query}
                list={list}
                set={set}
                receive={receive}
                credit={query === "credit"}
                done={(id, debt) => {
                  set([]);
                  B(false);
                  if (bill) H({ id, debt });
                }}
              />
            </div>
          </>
        )}
      </div>
      {bill && loose && (
        <LooseItem
          close={() => showLoose(false)}
          add={(line) => {
            C((prev) => [...prev, line]);
            showLoose(false);
            notify(line.name + " added · " + money(line.price));
          }}
        />
      )}
      {design && cats && (
        <Design {...props} item={design} close={() => D(null)} />
      )}
      {adjust && (
        <Modal title="Adjust stock" close={() => A(null)}>
          <h3>
            {adjust.name} · {adjust.colour} · {adjust.size}
          </h3>
          <Field
            label="Reason"
            options={[
              "Correction",
              "Add",
              "Reduce",
              "Damaged",
              "Missing",
              "Return",
            ]}
            value={reason}
            on={R}
          />
          <Field
            label={reason === "Correction" ? "Actual pairs counted" : "Pairs"}
            type="number"
            step="1"
            value={amount}
            on={Q}
          />
          <button
            disabled={busy || amount === ""}
            onClick={() => {
              const qty =
                reason === "Correction"
                  ? +amount - adjust.qty
                  : ["Add", "Return"].includes(reason)
                    ? +amount
                    : -amount;
              if (
                !Number.isInteger(+amount) ||
                +amount < 0 ||
                !qty ||
                adjust.qty + qty < 0
              )
                return notify("Check quantity");
              save(
                "Adjust",
                {
                  items: adjustment(adjust, qty),
                  reason,
                },
                () => A(null),
                qty > 0
                  ? undefined
                  : "Change " +
                      adjust.qty +
                      " pairs to " +
                      (adjust.qty + qty) +
                      "?",
              );
            }}
          >
            Confirm adjustment
          </button>
        </Modal>
      )}
      {receipt && (
        <React.Suspense fallback={<p>Loading receipt…</p>}>
          <Receipt {...props} {...receipt} close={() => H(null)} />
        </React.Suspense>
      )}
    </>
  );
}
function LooseItem({ add, close }) {
  const [price, setPrice] = state(""),
    [name, setName] = state("");
  return (
    <Modal title="Loose item" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (+price > 0)
            add({
              id: uid(),
              loose: true,
              name: name.trim() || "Loose item",
              price: +price,
              qty: 1,
              tax: 0,
              discount: 0,
            });
        }}
      >
        <Field
          label="Selling price (₹)"
          value={price}
          on={setPrice}
          type="number"
          min="0.01"
          max="999999999999.99"
          required
        />
        <Field
          label="Item name (optional)"
          value={name}
          on={setName}
          maxLength={100}
          placeholder="Loose item"
        />
        <p>Appears on this bill only. Stock stays unchanged.</p>
        <button className="primary" disabled={!(+price > 0)}>
          Add to bill
        </button>
      </form>
    </Modal>
  );
}
function DesignCard({
  drafts,
  setDrafts,
  group: fullGroup,
  bill,
  receive,
  add,
  edit,
  adjust,
  list,
  set,
  save,
  busy,
}) {
  const stocked = fullGroup.filter((r) => r.qty > 0);
  const first = receive ? fullGroup[0] : stocked[0];
  const originals = [
    ...new Map(
      stocked.flatMap((r) => r.parts).map((p) => [p.product, p]),
    ).values(),
  ];
  const counts = drafts[first.product] ?? {};
  const adding = !!drafts[first.product];
  const group = adding || receive ? fullGroup : stocked;
  const change = (values) =>
    setDrafts((prev) => ({ ...prev, [first.product]: values }));
  const toggle = (on) => change(on ? {} : undefined);
  const [chosen, select] = state(null);
  const current = group.find((r) => r.id === chosen);
  const pairs = group.reduce((s, r) => s + r.qty, 0);
  const incoming = group
    .filter((r) => Number(counts[r.id]) > 0)
    .map((r) => ({ id: r.id, cost: r.cost, qty: Number(counts[r.id]) }));
  const invalid = group.some(
    (r) =>
      !Number.isInteger(Number(counts[r.id] || 0)) || Number(counts[r.id]) < 0,
  );
  const colours = [...new Set(group.map((r) => r.colour))];
  const prices = group.map((r) => r.price);
  function receiveCount(r, value) {
    const line = list.find((i) => i.id === r.id);
    if (!value || Number(value) === 0) set(list.filter((i) => i.id !== r.id));
    else if (line)
      set(list.map((i) => (i === line ? { ...line, qty: value } : i)));
    else set([...list, { ...r, available: r.qty, qty: value, discount: 0 }]);
  }
  return (
    <article className="panel design">
      <Photo path={first.image} />
      <small>{[first.category, first.brand].filter(Boolean).join(" · ")}</small>
      <div className="design-title">
        <h2>{first.name}</h2>
        <b>
          {pairs} {pairs === 1 ? "pair" : "pairs"}
        </b>
      </div>
      <p>
        MRP {money(Math.min(...prices))}
        {Math.min(...prices) !== Math.max(...prices)
          ? " – " + money(Math.max(...prices))
          : ""}
      </p>
      {!bill && !receive && !adding && (
        <div className="row">
          <button className="primary" onClick={() => toggle(true)}>
            <Plus />
            Add pairs
          </button>
          {originals.length === 1 ? (
            <button onClick={() => edit(first.parts[0])}>Edit</button>
          ) : (
            <details>
              <summary>Edit original entries</summary>
              {originals.map((p) => (
                <button key={p.product} onClick={() => edit(p)}>
                  Edit · {p.sku}
                </button>
              ))}
            </details>
          )}
        </div>
      )}
      {colours.map((colour) => (
        <section className="colour-run" key={colour}>
          <strong>{colour}</strong>
          <div className="size-grid">
            {group
              .filter((r) => r.colour === colour)
              .sort(
                (a, b) =>
                  Number(a.size) - Number(b.size) ||
                  Number(!a.qty) - Number(!b.qty) ||
                  b.price - a.price,
              )
              .map((r) => {
                const selected = list.find((i) => i.id === r.id);
                if (receive || adding)
                  return (
                    <label key={r.id}>
                      Size {r.size}
                      <small>{r.qty} left</small>
                      {Math.min(...prices) !== Math.max(...prices) && (
                        <small>{money(r.price)}</small>
                      )}
                      <input
                        aria-label={
                          "Pairs to add · " +
                          colour +
                          " · " +
                          r.size +
                          " · MRP " +
                          money(r.price)
                        }
                        type="number"
                        inputMode="numeric"
                        min="0"
                        step="1"
                        placeholder="0"
                        value={
                          receive ? (selected?.qty ?? "") : (counts[r.id] ?? "")
                        }
                        onChange={(e) =>
                          receive
                            ? receiveCount(r, e.target.value)
                            : change({ ...counts, [r.id]: e.target.value })
                        }
                      />
                    </label>
                  );
                return (
                  <button
                    type="button"
                    key={r.id}
                    disabled={bill && !r.qty}
                    className={
                      (bill ? selected : current === r) ? "picked" : ""
                    }
                    onClick={() =>
                      bill ? add(r) : select(chosen === r.id ? null : r.id)
                    }
                  >
                    <strong>Size {r.size}</strong>
                    <small className={r.qty ? "" : "Out"}>{r.qty} left</small>
                    {(bill || Math.min(...prices) !== Math.max(...prices)) && (
                      <span>{money(r.price)}</span>
                    )}
                    {bill && selected && <b>{selected.qty} in bill</b>}
                  </button>
                );
              })}
          </div>
        </section>
      ))}
      {bill ? (
        <small>Tap a size to add one pair.</small>
      ) : receive ? (
        <small>Enter pairs to add for each size.</small>
      ) : adding ? (
        <>
          <p>Pairs to add · {incoming.reduce((s, i) => s + i.qty, 0)}</p>
          <div className="row">
            <button
              onClick={() => {
                toggle(false);
              }}
            >
              Cancel
            </button>
            <button
              className="primary"
              disabled={busy || invalid || !incoming.length}
              onClick={() =>
                save("Receive", { items: incoming }, () => {
                  toggle(false);
                })
              }
            >
              Save stock
            </button>
          </div>
        </>
      ) : (
        <>
          {current && (
            <div className="item">
              <strong>
                {current.colour} · Size {current.size} · {current.sku}
              </strong>
              <p>MRP {money(current.price)}</p>
              <button onClick={() => adjust(current)}>Adjust stock</button>
            </div>
          )}
        </>
      )}
    </article>
  );
}
function Basket({ list, set, receive, credit, settings, done, busy, save }) {
  const [form, S] = state({
      discount: 0,
      method: "Cash",
      paid: "",
      customer: "",
      phone: "",
      notes: "",
    }),
    [debt, D] = state(credit),
    [cash, setCash] = state("");
  const { tax, total } = calculate(
    receive ? [] : checkoutRows(list),
    form.discount,
    settings?.treatment === "Inclusive",
  );
  const paid = debt ? +form.paid : total;
  const update = (r, k, v) =>
    set(list.map((i) => (i === r ? { ...i, [k]: v } : i)));
  function field(k, label, type, options) {
    return (
      <Field
        label={label}
        type={type}
        value={form[k]}
        options={options}
        on={(v) => S({ ...form, [k]: v })}
      />
    );
  }
  function submit(e) {
    e.preventDefault();
    if (
      list.some(
        (i) =>
          !Number.isInteger(+i.qty) ||
          +i.qty <= 0 ||
          (!receive &&
            ((!i.loose && +i.qty > i.available) ||
              +i.discount < 0 ||
              +i.discount > i.qty * i.price)),
      )
    )
      return notify("Check the quantity and discount");
    if (
      (debt && (!form.customer.trim() || paid >= total)) ||
      (!debt && !receive && paid !== total)
    )
      return notify("Check customer, payment and balance");
    let method = form.method;
    if (!receive && method === "Split") {
      try {
        method = splitPayment(paid, cash);
      } catch (error) {
        return notify(error.message);
      }
    }
    const items = (receive ? list : checkoutRows(list)).map(
      ({ id, qty, cost, price, discount, tax, loose, name }) => ({
        ...(loose ? { loose: true, name } : {}),
        id,
        qty: +qty,
        cost,
        price,
        discount: +discount,
        tax,
      }),
    );
    save(
      receive ? "Receive" : debt ? "Credit" : "Sale",
      { ...form, method, discount: +form.discount, items, paid, total },
      (id) => {
        setCash("");
        S({
          discount: 0,
          method: "Cash",
          paid: "",
          customer: "",
          phone: "",
          notes: "",
        });
        done(id, debt);
      },
      receive
        ? undefined
        : "Confirm " +
            (debt ? "credit" : "sale") +
            " for " +
            money(total) +
            "?",
    );
  }
  return (
    <form onSubmit={submit}>
      <h2>{receive ? "New stock" : "Current bill"}</h2>
      {!list.length && <p>Add footwear to get started.</p>}
      {list.map((r) => (
        <section className="item" key={r.id}>
          <h3>
            {r.name}
            {!r.loose && (
              <>
                {" "}
                · {r.colour} · {r.size}
              </>
            )}
          </h3>
          <p>
            {r.loose ? (
              "Quantity · Loose item"
            ) : (
              <>
                {receive ? "Pairs to add" : "Pairs"} · {r.available} in stock
              </>
            )}
          </p>
          <div className="row">
            <button
              type="button"
              aria-label="Decrease"
              disabled={r.qty <= 1}
              onClick={() => update(r, "qty", +r.qty - 1)}
            >
              <Minus />
            </button>
            <input
              aria-label={r.loose ? "Quantity" : "Pairs"}
              type="number"
              min="1"
              step="1"
              max={receive || r.loose ? undefined : r.available}
              inputMode="numeric"
              required
              value={r.qty}
              onChange={(e) => update(r, "qty", e.target.value)}
            />
            <button
              type="button"
              aria-label="Increase"
              disabled={!receive && !r.loose && r.qty >= r.available}
              onClick={() => update(r, "qty", +r.qty + 1)}
            >
              <Plus />
            </button>
            <button
              type="button"
              aria-label="Remove"
              onClick={() => set(list.filter((i) => i !== r))}
            >
              <Trash2 />
            </button>
          </div>
          {!receive && (
            <div className="line">
              {r.loose ? "Price" : "MRP"}{" "}
              {r.qty > 1 ? money(r.price) + " × " + r.qty : ""}
              <b>{money(r.price * r.qty)}</b>
            </div>
          )}
          {!receive && (
            <Field
              label="Discount (₹)"
              placeholder="0"
              max={Math.round(r.qty * r.price * 100) / 100}
              type="number"
              value={r.discount || ""}
              on={(v) => update(r, "discount", v)}
            />
          )}
          {!receive && (
            <div className="line">
              Amount
              <b>
                {r.discount > r.qty * r.price
                  ? "Check discount"
                  : money(
                      calculate(
                        checkoutRows([r]),
                        0,
                        settings?.treatment === "Inclusive",
                      ).total,
                    )}
              </b>
            </div>
          )}
        </section>
      ))}
      {!!list.length && (
        <>
          {!receive && (
            <>
              {tax > 0 && settings?.treatment !== "Inclusive" && (
                <small>Amount includes {money(tax)} added tax</small>
              )}
              <h2>Total {money(total)}</h2>
              <Field
                label="Bill type"
                options={["Paid sale", "Credit"]}
                value={debt ? "Credit" : "Paid sale"}
                on={(v) => D(v === "Credit")}
              />

              {debt ? (
                <>
                  {field("customer", "Customer name")}
                  {field("phone", "Phone", "tel")}
                  {field("paid", "Amount received (₹)", "number")}
                  {field("notes", "Notes")}
                  <h3>Balance {money(total - paid)}</h3>
                </>
              ) : (
                <details>
                  <summary>Customer details (optional)</summary>
                  {field("customer", "Customer name")}
                  {field("phone", "Phone", "tel")}
                  {field("notes", "Notes")}
                </details>
              )}
            </>
          )}
          {!receive && (
            <>
              {field("method", "Payment method", "text", [
                "Cash",
                "UPI",
                "Split",
              ])}
              {form.method === "Split" && (
                <>
                  <Field
                    label="Cash amount (₹)"
                    type="number"
                    min="0.01"
                    required
                    value={cash}
                    on={setCash}
                  />
                  <div className="line">
                    UPI amount
                    <b>
                      {+cash > 0 && +cash < paid
                        ? money(
                            (Math.round(paid * 100) - Math.round(cash * 100)) /
                              100,
                          )
                        : "Enter cash share"}
                    </b>
                  </div>
                </>
              )}
            </>
          )}
          <button disabled={busy || !settings} className="primary">
            {receive ? "Receive stock" : debt ? "Save credit" : "Confirm sale"}
          </button>
        </>
      )}
    </form>
  );
}

function Design({ item, cats, close, save, busy, run, refresh }) {
  const [designKey] = state(uid),
    [stockKey] = state(uid);
  const [pending, setPending] = state(null);
  const [style, setStyle] = state(
    shoeStyles.find((v) => shoeCategory(v) === item.category) ||
      (["School Shoes", "Shoes"].includes(item.category) ? "" : "Girls"),
  );
  const initialGroup = shoeCategories.includes(item.category)
    ? "Shoes"
    : item.category || "Boys";
  async function persist() {
    if (navigator.locks)
      return navigator.locks.request("solestock-design", persistOnce);
    return persistOnce();
  }
  async function persistOnce() {
    const name =
      form.category === "Shoes" ? shoeCategory(style) : form.category;
    const category =
      cats.find((c) => c.name === name) ||
      (await read(
        db
          .from("categories")
          .upsert({ name }, { onConflict: "name" })
          .select("id")
          .single(),
      ));
    const data = {
      ...form,
      category: category.id,
      name: form.name.trim(),
      id: item.product,
      items: items.map((r) => ({
        ...r,
        price: r.id || r.customPrice ? r.price : form.price,
        cost: r.id ? r.cost : 0,
      })),
    };
    let request = pending;
    if (!request) {
      if (item.product) request = { design: data, received: data.items };
      else {
        const candidates = await all("catalog", "*", (q) =>
          q.eq("category", name).ilike("name", "%" + data.name + "%"),
        );
        request = planDesign(data, name, candidates);
      }
    }
    const additions = request.received.filter((r) => Number(r.added) > 0);
    const product = request.design.items.length
      ? await read(
          db.rpc("transact", {
            action: "Design",
            key: designKey,
            data: request.design,
          }),
        )
      : null;
    if (additions.length) {
      setPending(request);
      try {
        const variants = product
          ? await all("catalog", "id,sku", (q) => q.eq("product", product))
          : [];
        const received = additions.map((r) => {
          const v = r.id ? r : variants.find((v) => v.sku === r.sku.trim());
          if (!v) throw Error("Could not find size " + r.size);
          return { id: v.id, qty: Number(r.added), cost: r.cost };
        });
        await read(
          db.rpc("transact", {
            action: "Receive",
            key: stockKey,
            data: { items: received },
          }),
        );
      } catch (e) {
        throw Error("Stock unconfirmed. Retry here. " + e.message);
      }
    }
    close();
    refresh();
  }
  const [form, S] = state({
    ...item,
    category: initialGroup,
    sizing: item.sizing || "Boys",
    active: true,
    colour: item.colour || "Black",
    cost: item.cost ?? 0,
    price: item.price ?? 0,
    tax: 0,
    minimum: 0,
  });

  const [items, T] = state([]),
    [extra, E] = state(false);
  const old = useRows(
    () =>
      item.product
        ? all("catalog", "*", (q) => q.eq("product", item.product))
        : [],
    [],
  );
  useEffect(() => {
    if (old) T(old);
  }, [old]);
  const field = (k, label, options, type) => (
    <Field
      label={label}
      options={options}
      type={type}
      value={form[k]}
      on={(v) => S({ ...form, [k]: v })}
    />
  );
  const range = [
    ...sizes[form.sizing],
    ...(extra && form.sizing === "Boys" ? ["11", "12"] : []),
  ];
  function countSize(size, value) {
    const match = items.find(
      (r) => r.colour === form.colour && r.size === size,
    );
    if (match) {
      if (!match.id && value === "") T(items.filter((i) => i !== match));
      else T(items.map((i) => (i === match ? { ...i, added: value } : i)));
    } else if (value !== "")
      T([
        ...items,
        {
          ...form,
          size,
          sku: uid().slice(0, 10).toUpperCase(),
          barcode: "",
          id: null,
          added: value,
        },
      ]);
  }
  return (
    <Modal title={item.product ? "Edit design" : "Add footwear"} close={close}>
      {pending ? (
        <>
          <p>
            Design saved. Retry the same stock entry to avoid adding pairs
            twice.
          </p>
          <button disabled={busy} onClick={() => run(persist, "Stock saved")}>
            Retry stock entry
          </button>
        </>
      ) : (
        <fieldset disabled={busy || !old}>
          {field("name", "Design name")}
          <div className="grid2">
            <Field
              label="Category"
              disabled={items.some((i) => !colours.includes(i.colour))}
              options={
                groups.includes(initialGroup)
                  ? groups
                  : [...groups, initialGroup]
              }
              value={form.category}
              on={(v) =>
                S({
                  ...form,
                  category: v,
                  colour:
                    v === "Shoes" && !colours.includes(form.colour)
                      ? "Black"
                      : form.colour,
                  sizing: items.length
                    ? form.sizing
                    : v === "Shoes"
                      ? "Kids"
                      : v,
                })
              }
            />
            {form.category === "Shoes" && (
              <Field
                label="Shoe style"
                options={
                  style
                    ? shoeStyles
                    : [{ id: "", name: "Choose style" }, ...shoeStyles]
                }
                value={style}
                on={setStyle}
              />
            )}
            <Field
              label="Size range"
              options={Object.keys(sizes)}
              value={form.sizing}
              disabled={items.length > 0}
              on={(v) => S({ ...form, sizing: v })}
            />
          </div>
          <details>
            <summary>Brand, photo & description</summary>
            {field("brand", "Brand")}
            {field("description", "Description")}
            <label>
              Photo
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  const file = e.target.files[0];
                  if (file)
                    run(async () => {
                      const path = uid();
                      await read(
                        db.storage.from("footwear").upload(path, file),
                      );
                      S((s) => ({ ...s, image: path }));
                    }, "Photo uploaded");
                }}
              />
            </label>
          </details>
          <div>
            {field(
              "price",
              item.product ? "New sizes · MRP ₹" : "MRP ₹",
              null,
              "number",
            )}
          </div>
          <h2>Pairs by size</h2>
          <div className="chips">
            {[...new Set([...colours, ...items.map((r) => r.colour)])].map(
              (c) => (
                <button
                  key={c}
                  className={form.colour === c ? "selected" : ""}
                  onClick={() => S({ ...form, colour: c })}
                >
                  {c}
                </button>
              ),
            )}
          </div>
          {form.category !== "Shoes" && field("colour", "Colour")}
          <p>Enter pairs for each size. Leave unused sizes blank.</p>
          {form.sizing === "Boys" && (
            <button onClick={() => E(!extra)}>
              {extra ? "Hide" : "Show"} sizes 11 and 12
            </button>
          )}
          <div className="size-grid">
            {[
              ...new Set([
                ...range,
                ...items
                  .filter((i) => i.colour === form.colour)
                  .map((i) => i.size),
              ]),
            ].map((size) => {
              const row = items.find(
                (r) => r.size === size && r.colour === form.colour,
              );
              return (
                <label key={size}>
                  Size {size}
                  {row?.id && <small>{row.qty} left</small>}
                  <input
                    disabled={
                      !form.colour?.trim() || form.colour !== form.colour.trim()
                    }
                    aria-label={
                      form.colour + " · Size " + size + " · Pairs to add"
                    }
                    type="number"
                    inputMode="numeric"
                    step="1"
                    min="0"
                    placeholder="–"
                    value={row?.added ?? ""}
                    onChange={(e) => countSize(size, e.target.value)}
                  />
                </label>
              );
            })}
          </div>
          {!!items.length && (
            <details>
              <summary>Individual prices & barcodes</summary>
              {items.map((r, j) => (
                <section key={j} className="stock-entry">
                  <strong>
                    {r.colour} · Size {r.size}
                  </strong>
                  <div className="grid2">
                    {["sku", "barcode", "price"].map((k, i) => (
                      <Field
                        key={k}
                        label={k === "price" ? "MRP ₹" : k}
                        type={i > 1 ? "number" : "text"}
                        value={
                          !r.id && k === "price" && !r.customPrice
                            ? form[k]
                            : r[k]
                        }
                        on={(v) =>
                          T(
                            items.map((a) =>
                              a === r
                                ? {
                                    ...a,
                                    [k]: v,
                                    customPrice: a.customPrice || k === "price",
                                  }
                                : a,
                            ),
                          )
                        }
                      />
                    ))}
                  </div>
                  {!r.id && (
                    <button onClick={() => T(items.filter((a) => a !== r))}>
                      Remove
                    </button>
                  )}
                </section>
              ))}
            </details>
          )}
          <h3>
            Pairs to add: {items.reduce((s, r) => s + Number(r.added || 0), 0)}
          </h3>
          <button
            className="primary"
            disabled={
              busy ||
              !old ||
              !items.length ||
              !form.name?.trim() ||
              (form.category === "Shoes" && !style) ||
              items.some(
                (i) =>
                  !i.colour.trim() ||
                  i.colour !== i.colour.trim() ||
                  !i.sku.trim() ||
                  !Number.isInteger(Number(i.added || 0)) ||
                  Number(i.added) < 0,
              )
            }
            onClick={() => run(persist, "Design saved")}
          >
            Save design · {items.length} sizes
          </button>
        </fieldset>
      )}
      {!pending && item.product && (
        <button
          className="danger"
          disabled={busy}
          onClick={() =>
            save(
              "Delete design",
              { id: item.product },
              close,
              "Delete this unused design?",
            )
          }
        >
          Delete unused design
        </button>
      )}
    </Modal>
  );
}
