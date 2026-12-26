import React, { useState } from "react";
import {
  db,
  read,
  Field,
  Pager,
  useRows,
  all,
  State,
  Modal,
  date,
  methods,
} from "./core";
import { groupedCatalog } from "../lib/inventory";
import { money } from "../lib/shop";
import { useLocation, Link } from "react-router-dom";
import { report, rs, billLines, billTables } from "../lib/pdf";
function output(pdf, action) {
  if (action === "Download") return pdf.save(pdf.filename);
  if (action === "Print") pdf.autoPrint();
  const url = pdf.output("bloburl");
  if (!window.open(url, "_blank")) location.href = url;
}
const debtSelect = "*,debt_items(*),debt_payments(*)";
export function Receipt(props) {
  const { id, debt, close, rev, busy, save, run } = props;
  const bill = useRows(
    () =>
      read(
        db
          .from(debt ? "debt_records" : "sales")
          .select(debt ? debtSelect : "*,sale_items(*)")
          .eq("id", id)
          .single(),
      ),
    [id, rev],
  );
  const [paid, P] = useState(""),
    [method, M] = useState("Cash"),
    [notes, N] = useState(""),
    [offline, O] = useState(false);
  return (
    <Modal title={debt ? "Credit receipt" : "Invoice"} close={close}>
      {bill ? (
        <>
          <h2>{bill.store.name}</h2>
          {billLines(bill).map((l, i) => (
            <p key={i}>{l}</p>
          ))}
          <div className="row">
            {["View", "Download", "Print", "Thermal"].map((a) => (
              <button
                key={a}
                onClick={() =>
                  run(() =>
                    output(
                      report(
                        bill.store,
                        debt ? "Credit receipt" : "Invoice",
                        billTables(bill, a === "Thermal"),
                        a === "Thermal",
                      ),
                      a === "Thermal" ? "Print" : a,
                    ),
                  )
                }
              >
                {a}
              </button>
            ))}
          </div>
          {debt && (
            <>
              {bill.total > bill.paid && (
                <>
                  <h2>Due {money(bill.total - bill.paid)}</h2>
                  <Field
                    label="Amount received"
                    type="number"
                    value={paid}
                    on={P}
                  />
                  <Field
                    label="Payment method"
                    options={methods}
                    value={method}
                    on={M}
                  />
                  <Field label="Notes" value={notes} on={N} />
                  <button
                    className="primary"
                    disabled={busy || !+paid}
                    onClick={() =>
                      save(
                        "Repay",
                        { id, paid, method, notes },
                        close,
                        "Record " + money(paid) + " payment?",
                      )
                    }
                  >
                    Record payment
                  </button>
                </>
              )}
              <button
                onClick={() =>
                  run(async () => {
                    const rows = await all("debt_records", debtSelect, (q) =>
                      q
                        .eq("customer", bill.customer)
                        .eq("phone", bill.phone || ""),
                    );
                    output(
                      report(
                        bill.store,
                        "Customer statement",
                        rows.flatMap((b) => billTables(b)),
                      ),
                      "Download",
                    );
                  })
                }
              >
                Customer statement PDF
              </button>
              <details>
                <summary>Delete this debt</summary>
                <label>
                  <input
                    type="checkbox"
                    checked={offline}
                    onChange={(e) => O(e.target.checked)}
                  />{" "}
                  I saved the detailed PDF offline
                </label>
                <button
                  className="danger"
                  disabled={busy || !offline}
                  onClick={() =>
                    save(
                      "Delete debt",
                      { id, offline, expected: bill.paid },
                      close,
                      "Permanently remove only this debt and all its payments?",
                    )
                  }
                >
                  Delete debt permanently
                </button>
              </details>
            </>
          )}
        </>
      ) : (
        <State rows={bill} />
      )}
    </Modal>
  );
}
export default function Records(props) {
  const { page, stats: s, rev } = props,
    debt = page === 6;
  const [search, S] = useState(""),
    [day, D] = useState(""),
    [p, P] = useState(0),
    [id, I] = useState(null);
  const rows = useRows(() => {
    if (![4, 6].includes(page)) return [];
    let q = db.from(debt ? "debts" : "sales").select();
    const term = search.replace(/[^\p{L}\p{N} -]/gu, "").trim();
    if (term)
      q = q.or(
        ["customer", "phone", "id_text", ...(debt ? ["products"] : [])]
          .map((k) => k + ".ilike.%" + term + "%")
          .join(","),
      );
    if (day)
      q = q
        .gte("created", day + "T00:00:00+05:30")
        .lte("created", day + "T23:59:59.999999+05:30");
    return read(
      q.order("created", { ascending: false }).range(p * 20, p * 20 + 19),
    );
  }, [rev, p, day, search, page]);
  if (page === 5) return <Archives {...props} />;
  if (page === 7) return <Documents {...props} />;
  return (
    <>
      {debt && s && (
        <section className="panel">
          <small>Outstanding · {s.customers} customers</small>
          <h1>{money(s.outstanding)}</h1>
          <p>
            {s.credits} credits · {s.unpaid} unpaid · {s.partial} partial ·{" "}
            {s.settled} paid
          </p>
          <Link className="btn primary" to="/bill?credit">
            Give credit
          </Link>
        </section>
      )}
      <div className="grid2">
        <Field
          label={
            debt ? "Customer, phone, product or receipt" : "Invoice or customer"
          }
          value={search}
          on={(v) => {
            S(v);
            P(0);
          }}
        />
        <Field
          label="Date"
          type="date"
          value={day}
          on={(v) => {
            D(v);
            P(0);
          }}
        />
      </div>
      <State rows={rows} />
      {rows &&
        rows.map((r) => (
          <button className="line panel" key={r.id} onClick={() => I(r.id)}>
            <div>
              {r.customer || "Walk-in"} · #{r.id.slice(0, 8)}
              <small>
                {date(r.created)} · {r.method}
              </small>
            </div>
            <b>{debt ? money(r.balance) + " due" : money(r.total)}</b>
          </button>
        ))}
      <Pager page={p} set={P} rows={rows} />
      {id && <Receipt {...props} id={id} debt={debt} close={() => I(null)} />}
    </>
  );
}
function Archives({ rev, run, busy, refresh }) {
  const rows = useRows(async () => {
    const pending = await read(db.from("pending_months").select()),
      saved = await read(db.from("monthly_sales_archives").select());
    return [
      ...new Map([...pending, ...saved].map((r) => [r.month, r])).values(),
    ].sort((a, b) => b.month.localeCompare(a.month));
  }, [rev]);
  const bucket = db.storage.from("sales-archives");
  return (
    <>
      <p>
        Choose a completed month below. Keep this page open during verification.
        Clearing sales is a separate step.
      </p>
      <State rows={rows} empty="Completed sales months will appear here." />
      {rows &&
        rows.map((r) => (
          <article className="panel" key={r.month}>
            <h2>
              {r.month} · {r.status || "Pending"}
            </h2>
            {r.status === "Verified" && (
              <>
                <p>
                  {r.transactions} bills · {r.pairs} pairs · {money(r.total)}
                </p>
                <p>
                  {date(r.created)} · {Math.ceil(r.bytes / 1024)} KB
                </p>
                <div className="row">
                  {["View", "Download"].map((a) => (
                    <button
                      key={a}
                      onClick={() =>
                        run(async () => {
                          location.href = (
                            await read(
                              bucket.createSignedUrl(r.path, 120, {
                                download: a === "Download",
                              }),
                            )
                          ).signedUrl;
                        })
                      }
                    >
                      {a} PDF
                    </button>
                  ))}
                </div>
                {r.removed ? (
                  <p>Sales details cleared</p>
                ) : (
                  <button
                    className="danger"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const { clearMonth } =
                          await import("../lib/archive.js");
                        if (
                          await clearMonth(db, r, () =>
                            confirm(
                              "Verified PDF for " +
                                r.month +
                                " · " +
                                r.transactions +
                                " bills · " +
                                r.pairs +
                                " pairs · " +
                                money(r.total) +
                                ". Permanently delete these sales details?",
                            ),
                          )
                        )
                          refresh();
                      })
                    }
                  >
                    Clear verified sales
                  </button>
                )}
              </>
            )}
            {!r.removed && (
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const { archiveMonth } = await import("../lib/archive.js");
                    await archiveMonth(db, r.month);
                    refresh();
                  }, "PDF verified. Sales retained.")
                }
              >
                {r.status === "Verified"
                  ? "Regenerate"
                  : "Generate & verify PDF"}
              </button>
            )}
          </article>
        ))}
    </>
  );
}
function Documents({ settings, busy, run }) {
  async function generate(t) {
    let lines = [],
      head;
    if (t === "Outstanding debts" || t === "Debt payments") {
      const rows = await all("debt_records", debtSelect);
      lines = rows
        .filter((r) => t === "Debt payments" || r.total > r.paid)
        .flatMap((b) => billTables(b));
    } else if (t === "Purchases") {
      const rows = await all(
        "stock_receipt_items",
        "*,stock_receipts(created),product_variants(size,colour,products(name))",
      );
      head = ["Date", "Design", "Colour", "Size", "Pairs", "Cost", "Total"];
      lines = [
        ...rows.map((r) => {
          const v = r.product_variants;
          return [
            date(r.stock_receipts.created),
            v.products.name,
            v.colour,
            v.size,
            r.qty,
            rs(r.cost),
            rs(r.cost * r.qty),
          ];
        }),
      ];
    } else if (["Stock movements", "Adjustments"].includes(t)) {
      const rows = await all(
        "stock_movements",
        "*,product_variants(size,colour,products(name))",
        (q) => (t === "Adjustments" ? q.like("reason", "Adjust%") : q),
      );
      head = [
        "Date",
        "Design",
        "Colour",
        "Size",
        "Reason",
        "Before",
        "Change",
        "After",
      ];
      lines = rows.map((r) => {
        const v = r.product_variants;
        return [
          date(r.created),
          v.products.name,
          v.colour,
          v.size,
          r.reason,
          r.previous,
          r.change,
          r.updated,
        ];
      });
    } else {
      const rows = groupedCatalog(
        await all("catalog", "*", (q) => q.gt("qty", 0)),
      ).flat();
      lines = rows
        .sort((a, b) =>
          String(a[t === "By size" ? "size" : "category"]).localeCompare(
            String(b[t === "By size" ? "size" : "category"]),
          ),
        )
        .map((r) => [
          r.category,
          r.name,
          r.colour,
          r.size,
          r.qty + " pairs",
          rs(r.price),
          rs(r.qty * r.price),
        ]);
    }
    if (["By size", "Inventory", "By category"].includes(t) && lines.length)
      head = [
        "Category",
        "Design",
        "Colour",
        "Size",
        "Pairs",
        "MRP",
        "Retail value",
      ];
    if (!lines.length) throw Error("No records to export");
    output(
      report(settings, t, head ? [{ head, body: lines }] : lines),
      "Download",
    );
  }
  return (
    <div className="tiles">
      {[
        "Inventory",
        "By size",
        "By category",
        "Adjustments",
        "Stock movements",
        "Purchases",
        "Outstanding debts",
        "Debt payments",
      ].map((t) => (
        <button
          key={t}
          disabled={busy || !settings}
          onClick={() => run(() => generate(t))}
        >
          {t} PDF
        </button>
      ))}
      <Link className="btn" to="/sales">
        Invoices
      </Link>
      <Link className="btn" to="/debts">
        Credit receipts & statements
      </Link>
      <Link className="btn" to="/archives">
        Monthly reports
      </Link>
    </div>
  );
}
