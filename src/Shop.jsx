import React, { useState as state, useEffect } from "react";
import { useLocation } from "react-router-dom";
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
  methods,
  all,
} from "./core";
import { calculate, sizes, money } from "../lib/shop";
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
  const [filters, F] = state({
      status: ["Low", "Out"].includes(query) ? query : "",
    }),
    [pageNo, P] = state(0),
    [design, D] = state(query === "new" ? {} : null),
    [adjust, A] = state(null),
    [amount, Q] = state(""),
    [reason, R] = state("Correction"),
    [basket, B] = state(false),
    [delivery, U] = state([]),
    [drafts, setDrafts] = state({}),
    [receipt, H] = state(null),
    [open, O] = state(false);
  const list = receive ? delivery : cart,
    set = receive ? U : C;
  const pairCount = list.reduce((a, b) => a + Number(b.qty), 0);
  const rows = useRows(async () => {
    await new Promise((r) => setTimeout(r, 200));
    function filtered(q) {
      if (page !== 2) q = q.eq("active", true);
      for (const k of ["category", "status", "size", "colour"])
        if (filters[k]) q = q.eq(k, filters[k]);
      if (filters.search)
        q = q.ilike("search", "%" + filters.search.trim() + "%");
      return q;
    }
    // Page by design ID before loading variants so a size run never splits.
    const ids = new Set();
    for (let start = 0; ids.size < (pageNo + 1) * 20; start += 500) {
      const batch = await read(
        filtered(db.from("catalog").select("product"))
          .order(filters.sort || "name")
          .order("product")
          .order("id")
          .range(start, start + 499),
      );
      for (const row of batch) ids.add(row.product);
      if (batch.length < 500) break;
    }
    const keys = [...ids].slice(pageNo * 20, pageNo * 20 + 20);
    if (!keys.length) return [];
    const variants = await all("catalog", "*", (q) =>
      filtered(q).in("product", keys),
    );
    variants.sort(
      (a, b) =>
        a.colour.localeCompare(b.colour) || Number(a.size) - Number(b.size),
    );
    return keys
      .map((key) => variants.filter((r) => r.product === key))
      .filter((group) => group.length);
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
            {page !== 1 && (
              <button className="primary" onClick={() => D({})}>
                <Plus />
                Add footwear
              </button>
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
              {field(
                "category",
                "Category",
                cats ? cats.map((c) => c.name) : [],
              )}
              {field("status", "Stock", ["Available", "Low", "Out"])}
              {field("size", "Size", [...new Set(Object.values(sizes).flat())])}
              {field("colour", "Colour")}
              {field("sort", "Sort by", ["name", "qty", "price", "size"])}
            </div>
          )}
          <div className="chips">
            {cats &&
              cats.map((c) => (
                <button
                  key={c.id}
                  className={filters.category === c.name ? "selected" : ""}
                  onClick={() => {
                    P(0);
                    F({
                      ...filters,
                      category: filters.category === c.name ? "" : c.name,
                    });
                  }}
                >
                  {c.name}
                </button>
              ))}
          </div>
          <State
            rows={rows}
            empty="No footwear found. Add a design or change your search."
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
              {pairCount} {pairCount === 1 ? "pair" : "pairs"} · Review{" "}
              {bill ? "bill" : "receipt"}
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
              if (+amount < 0 || !qty) return notify("Check quantity");
              save(
                "Adjust",
                {
                  items: [{ id: adjust.id, qty, expected: adjust.qty }],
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
function DesignCard({
  drafts,
  setDrafts,
  group,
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
  const first = group[0];
  const counts = drafts[first.product] ?? {};
  const adding = !!drafts[first.product];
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
        <h2>
          {first.name} {!first.active && "(Inactive)"}
        </h2>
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
          <button onClick={() => edit(first)}>Edit</button>
        </div>
      )}
      {colours.map((colour) => (
        <section className="colour-run" key={colour}>
          <strong>{colour}</strong>
          <div className="size-grid">
            {group
              .filter((r) => r.colour === colour)
              .map((r) => {
                const selected = list.find((i) => i.id === r.id);
                if (receive || adding)
                  return (
                    <label key={r.id}>
                      Size {r.size}
                      <small>{r.qty} left</small>
                      <input
                        aria-label={"Pairs to add · " + colour + " · " + r.size}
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
                    <small className={r.status}>{r.qty} left</small>
                    {bill && <span>{money(r.price)}</span>}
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
              <p>
                MRP {money(current.price)} · Cost {money(current.cost)} · Value{" "}
                {money(current.worth)}
              </p>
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
    [debt, D] = state(credit);
  const { tax, total } = calculate(
    receive ? [] : list,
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
            (+i.qty > i.available ||
              +i.discount < 0 ||
              +i.discount > i.qty * i.price)),
      )
    )
      return notify("Check the number of pairs and discount");
    if (
      (debt && (!form.customer.trim() || paid >= total)) ||
      (!debt && !receive && paid !== total)
    )
      return notify("Check customer, payment and balance");
    const items = list.map(({ id, qty, cost, price, discount, tax }) => ({
      id,
      qty: +qty,
      cost,
      price,
      discount: +discount,
      tax,
    }));
    save(
      receive ? "Receive" : debt ? "Credit" : "Sale",
      { ...form, discount: +form.discount, items, paid, total },
      (id) => {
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
            {r.name} · {r.colour} · {r.size}
          </h3>
          <p>
            {receive ? "Pairs to add" : "Pairs"} · {r.available} in stock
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
              aria-label="Pairs"
              type="number"
              min="1"
              step="1"
              max={receive ? undefined : r.available}
              inputMode="numeric"
              required
              value={r.qty}
              onChange={(e) => update(r, "qty", e.target.value)}
            />
            <button
              type="button"
              aria-label="Increase"
              disabled={!receive && r.qty >= r.available}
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
              MRP {r.qty > 1 ? money(r.price) + " × " + r.qty : ""}
              <b>{money(r.price * r.qty)}</b>
            </div>
          )}
          <Field
            label={receive ? "Purchase price (₹)" : "Discount (₹)"}
            placeholder="0"
            max={receive ? undefined : Math.round(r.qty * r.price * 100) / 100}
            type="number"
            required={receive}
            value={receive ? r.cost : r.discount || ""}
            on={(v) => update(r, receive ? "cost" : "discount", v)}
          />
          {!receive && (
            <div className="line">
              Amount
              <b>
                {r.discount > r.qty * r.price
                  ? "Check discount"
                  : money(
                      calculate([r], 0, settings?.treatment === "Inclusive")
                        .total,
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
              {field("method", "Payment method", "text", methods)}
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
  const [sameCount, setSame] = state("");
  async function persist() {
    const data = { ...form, id: item.product, items };
    const request = pending || data;
    const additions = request.items.filter((r) => Number(r.added) > 0);
    const product = await read(
      db.rpc("transact", { action: "Design", key: designKey, data: request }),
    );
    if (additions.length) {
      setPending(request);
      try {
        const variants = await all("catalog", "id,sku", (q) =>
          q.eq("product", product),
        );
        const received = additions.map((r) => {
          const v = variants.find((v) => v.sku === r.sku.trim());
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
        throw Error(
          "Design saved. Stock unconfirmed. Retry here. " + e.message,
        );
      }
    }
    close();
    refresh();
  }
  const [form, S] = state({
    ...item,
    category: cats.find((c) => c.name === item.category)?.id || cats[0]?.id,
    sizing: item.sizing || "Kids",
    active: item.active ?? true,
    colour: item.colour || "Black",
    cost: item.cost ?? 0,
    price: item.price ?? 0,
    tax: item.tax ?? 0,
    minimum: item.minimum ?? 2,
  });
  useEffect(() => {
    if (
      cats.find((c) => c.id === form.category)?.name === "School Shoes" &&
      !["White", "Black"].includes(form.colour)
    )
      S((s) => ({ ...s, colour: "Black" }));
  }, [form.category]);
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
  function add(arr) {
    if (!form.colour.trim()) return notify("Enter colour");
    T([
      ...items,
      ...arr
        .filter(
          (size) =>
            !items.some(
              (i) => i.size === size && i.colour === form.colour.trim(),
            ),
        )
        .map((size) => ({
          ...form,
          colour: form.colour.trim(),
          size,
          sku: uid().slice(0, 10).toUpperCase(),
          barcode: "",
          id: null,
          added: sameCount,
        })),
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
        <fieldset disabled={busy}>
          {field("name", "Design name")}
          <div className="grid2">
            {field("category", "Category", cats)}
            {field("brand", "Brand")}
            {field("sizing", "Size range", Object.keys(sizes))}
            <Field
              label="Status"
              value={form.active ? "Active" : "Inactive"}
              options={["Active", "Inactive"]}
              on={(v) => S({ ...form, active: v === "Active" })}
            />
          </div>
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
                    await read(db.storage.from("footwear").upload(path, file));
                    S((s) => ({ ...s, image: path }));
                  }, "Photo uploaded");
              }}
            />
          </label>
          <h2>Add sizes</h2>
          <p>
            Enter the MRP and pairs per size, then choose sizes below. You can
            change each count separately.
          </p>
          <div className="grid2">
            {field(
              "colour",
              "Colour",
              cats.find((c) => c.id === form.category)?.name === "School Shoes"
                ? ["Black", "White"]
                : undefined,
            )}
            {field("cost", "Purchase ₹", null, "number")}
            {field("price", "MRP ₹", null, "number")}
            {field("tax", "Tax %", null, "number")}
            {field("minimum", "Low stock at", null, "number")}
          </div>
          <Field
            label="Pairs per new size"
            type="number"
            inputMode="numeric"
            step="1"
            placeholder="0"
            value={sameCount}
            on={setSame}
          />
          {form.sizing === "Boys" && (
            <button onClick={() => E(!extra)}>
              {extra ? "Hide" : "Show"} sizes 11 and 12
            </button>
          )}
          <div className="row">
            {range.map((size) => (
              <button key={size} onClick={() => add([size])}>
                {size}
              </button>
            ))}
            <button onClick={() => add(range)}>Add all sizes</button>
          </div>
          {items.map((r, j) => (
            <section className="stock-entry" key={j}>
              <Field
                label={
                  r.colour +
                  " · Size " +
                  r.size +
                  " · Pairs to add" +
                  (r.id ? " (" + r.qty + " in stock)" : "")
                }
                type="number"
                inputMode="numeric"
                step="1"
                placeholder="0"
                value={r.added ?? ""}
                on={(v) =>
                  T(items.map((a) => (a === r ? { ...a, added: v } : a)))
                }
              />
              <details>
                <summary>MRP {money(r.price)} · Edit details</summary>
                <div className="grid2">
                  {["sku", "barcode", "cost", "price", "minimum", "tax"].map(
                    (k, i) => (
                      <Field
                        key={k}
                        label={k === "price" ? "MRP ₹" : k}
                        type={i > 1 ? "number" : "text"}
                        value={r[k]}
                        on={(v) =>
                          T(items.map((a) => (a === r ? { ...a, [k]: v } : a)))
                        }
                      />
                    ),
                  )}
                </div>
                {!r.id && (
                  <button onClick={() => T(items.filter((a) => a !== r))}>
                    Remove
                  </button>
                )}
              </details>
            </section>
          ))}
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
              items.some(
                (i) =>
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
