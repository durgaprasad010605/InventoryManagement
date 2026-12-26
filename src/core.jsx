import React, { useState, useEffect } from "react";
import { createClient } from "@supabase/supabase-js";
import { X } from "lucide-react";
const { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: key } = import.meta.env;
export const db = url && key ? createClient(url, key) : null;
export const uid = () => crypto.randomUUID();
export const date = (t) =>
  new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
export const methods = ["Cash", "UPI", "Card", "Bank transfer", "Other"];
export function notify(message) {
  window.dispatchEvent(new CustomEvent("notice", { detail: message }));
}
export async function read(q) {
  const { error, data } = await q;
  if (error) throw error;
  return data;
}
export function useRows(fn, deps) {
  const [rows, set] = useState(null);
  useEffect(() => {
    let live = true;
    set(null);
    Promise.resolve()
      .then(fn)
      .then((x) => live && set(x))
      .catch((e) => {
        if (live) {
          notify(e.message);
          set(false);
        }
      });
    return () => {
      live = false;
    };
  }, deps);
  return rows;
}
export function State({ rows, empty = "No records yet" }) {
  return rows === null ? (
    <div className="loading">Loading…</div>
  ) : rows === false ? (
    <p role="alert">Could not load. Check your connection and refresh.</p>
  ) : !rows.length ? (
    <p className="panel">{empty}</p>
  ) : null;
}
export function Field({ label, value, on, options, type = "text", ...props }) {
  const attr = {
    value: value ?? "",
    onChange: (e) => on(e.target.value),
    ...props,
  };
  return (
    <label>
      {label}
      {options ? (
        <select {...attr}>
          {options.map((o) => (
            <option key={o.id ?? o} value={o.id ?? o}>
              {o.name ?? o}
            </option>
          ))}
        </select>
      ) : (
        <input
          type={type}
          {...(type === "number"
            ? { min: 0, step: 0.01, inputMode: "decimal" }
            : {})}
          {...attr}
        />
      )}
    </label>
  );
}
export function Modal({ title, close, children }) {
  const ref = React.useRef();
  useEffect(() => {
    ref.current.showModal();
    return () => ref.current?.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={close}>
      <header>
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Pager({ page, set, rows }) {
  return (
    <div className="row">
      <button disabled={!page} onClick={() => set(page - 1)}>
        Previous
      </button>
      {page + 1}
      <button disabled={rows?.length !== 20} onClick={() => set(page + 1)}>
        Next
      </button>
    </div>
  );
}
export function useAction(refresh) {
  const [busy, set] = useState(false),
    lock = React.useRef(false),
    keys = React.useRef(new Map());
  async function run(fn, msg) {
    if (lock.current) return;
    lock.current = true;
    set(true);
    try {
      await fn();
      if (msg) notify(msg);
    } catch (e) {
      notify(e.message || String(e));
    } finally {
      lock.current = false;
      set(false);
    }
  }
  function save(action, data, after, question) {
    if (question && !confirm(question)) return;
    const fingerprint = JSON.stringify([action, data]);
    if (!keys.current.has(fingerprint)) keys.current.set(fingerprint, uid());
    return run(async () => {
      const id = await read(
        db.rpc("transact", {
          action,
          key: keys.current.get(fingerprint),
          data,
        }),
      );
      keys.current.delete(fingerprint);
      refresh();
      after?.(id);
    }, action + " saved");
  }
  return { busy, run, save };
}
export async function all(
  table,
  select = "*",
  filter = (q) => q,
  order = "id",
) {
  const rows = [];
  for (let i = 0; ; i += 500) {
    const batch = await read(
      filter(db.from(table).select(select))
        .order(order)
        .range(i, i + 499),
    );
    rows.push(...batch);
    if (batch.length < 500) return rows;
  }
}
