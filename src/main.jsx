import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  HashRouter,
  NavLink,
  Link,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { motion, MotionConfig } from "framer-motion";
import {
  Footprints,
  LayoutDashboard,
  ShoppingCart,
  Boxes,
  PackagePlus,
  ReceiptText,
  Archive,
  Wallet,
  Files,
  Settings,
  Menu,
  ArrowUpRight,
  LogOut,
  Sun,
  Moon,
  Plus,
  HandCoins,
  RefreshCw,
} from "lucide-react";
import {
  db,
  Field,
  read,
  useRows,
  notify,
  useAction,
  date,
  State,
} from "./core";
import { money } from "../lib/shop";
import Shop from "./Shop";
const Records = React.lazy(() => import("./Records"));
import "./style.css";
const ownerConfig = import.meta.glob("./owner.local.json", {
  eager: true,
  import: "default",
});
const ownerEmail = ["localhost", "127.0.0.1", "[::1]"].includes(
  location.hostname,
)
  ? ownerConfig["./owner.local.json"]?.email
  : undefined;
async function hostedLogin(username, password) {
  const response = await fetch("/.netlify/functions/owner-login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify({ username, password }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.access_token || !result?.refresh_token)
    throw Error(
      result?.error ||
        "Login service unavailable. Check the Netlify deployment.",
    );
  return db.auth.setSession(result);
}
const pages = [
  "Home",
  "Billing",
  "Inventory",
  "Receive stock",
  "Sales history",
  "Archives",
  "Debts",
  "PDF documents",
  "Settings",
];
const icons = [
  LayoutDashboard,
  ShoppingCart,
  Boxes,
  PackagePlus,
  ReceiptText,
  Archive,
  Wallet,
  Files,
  Settings,
];
const paths = [
  "/",
  "/bill",
  "/stock",
  "/receive",
  "/sales",
  "/archives",
  "/debts",
  "/pdf",
  "/settings",
];
function Logo() {
  return (
    <strong className="logo">
      <Footprints />
      SOLESTOCK
    </strong>
  );
}
function Notice() {
  const [msg, set] = useState("");
  useEffect(() => {
    let timer;
    function listen(e) {
      clearTimeout(timer);
      set(e.detail);
      timer = setTimeout(() => set(""), 6500);
    }
    window.addEventListener("notice", listen);
    return () => window.removeEventListener("notice", listen);
  }, []);
  return msg ? (
    <button
      role="alert"
      popover="manual"
      ref={(node) => {
        if (node && !node.matches(":popover-open")) node.showPopover();
      }}
      className="notice"
      onClick={() => set("")}
    >
      {msg} ×
    </button>
  ) : null;
}
function Auth() {
  const [session, set] = useState(undefined),
    [username, U] = useState(""),
    [show, toggle] = useState(false),
    [password, P] = useState("");
  const { busy, run } = useAction();
  useEffect(() => {
    if (!db) return;
    const { data } = db.auth.onAuthStateChange((event, s) => {
      set(s);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  const owner = useRows(
    async () => (session ? read(db.rpc("owner_ok")) : false),
    [session],
  );
  if (session && owner)
    return (
      <HashRouter>
        <App />
      </HashRouter>
    );
  return (
    <main className="auth">
      <section className="panel">
        <Logo />
        {!db ? (
          <>
            <h1>Connect your shop</h1>
            <p>
              Set the Supabase URL and public key in .env.local, then restart
              the app. Follow README.md to create the owner account.
            </p>
          </>
        ) : session === undefined || (session && owner === null) ? (
          <p>Checking access…</p>
        ) : session ? (
          <>
            <p>Owner access unavailable</p>
            <button onClick={() => db.auth.signOut()}>Sign out</button>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                const matches = await read(
                  db.rpc("matches_login", { candidate: username.trim() }),
                );
                if (!matches)
                  throw Error(
                    "Username does not match this shop. Check your login ID.",
                  );
                const { error } = ownerEmail
                  ? await db.auth.signInWithPassword({
                      email: ownerEmail,
                      password,
                    })
                  : await hostedLogin(username.trim(), password);
                if (error)
                  throw error.code === "invalid_credentials" ||
                    error.message === "Invalid login credentials"
                    ? Error(
                        "Username accepted. Check the password and the owner account in Supabase.",
                      )
                    : error;
                P("");
              });
            }}
          >
            <h1>Owner login</h1>
            <Field
              label="Username"
              name="username"
              autoCapitalize="none"
              autoComplete="username"
              spellCheck={false}
              value={username}
              on={U}
              required
              maxLength={64}
            />
            <Field
              label="Password"
              name="password"
              autoComplete="current-password"
              type={show ? "text" : "password"}
              value={password}
              on={P}
              required
            />
            <button
              type="button"
              aria-pressed={show}
              onClick={() => toggle(!show)}
            >
              {show ? "Hide password" : "Show password"}
            </button>
            <button
              className="primary"
              disabled={busy || !username.trim() || !password}
            >
              {busy ? "Logging in…" : "Login"}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
function App() {
  const location = useLocation(),
    page = Math.max(0, paths.indexOf(location.pathname)),
    [menu, toggle] = useState(false),
    [light, L] = useState(false),
    [rev, R] = useState(0),
    [cart, C] = useState([]);
  const refresh = () => R((x) => x + 1),
    actions = useAction(refresh);
  const settings = useRows(
    async () =>
      (await read(db.from("business_settings").select().single())).info,
    [rev],
  );
  const cats = useRows(
    () => read(db.from("categories").select().order("name")),
    [rev],
  );
  const stats = useRows(
    () => read(db.from("overview").select().single()),
    [rev],
  );
  const props = {
    settings,
    cats,
    stats,
    rev,
    refresh,
    page,
    cart,
    C,
    ...actions,
  };
  useEffect(() => {
    toggle(false);
    window.scrollTo(0, 0);
  }, [location]);
  function nav(i, label) {
    const Icon = icons[i];
    return (
      <NavLink key={i} to={paths[i]}>
        <Icon />
        {label || pages[i]}
        {i === 1 && cart.length > 0 && <b>{cart.length}</b>}
      </NavLink>
    );
  }
  return (
    <div className={(menu ? "open " : "") + (light ? "light" : "")}>
      {menu && (
        <button
          className="veil"
          aria-label="Close menu"
          onClick={() => toggle(false)}
        />
      )}
      <aside>
        <Logo />
        {pages.map((_, i) => nav(i))}
        <button
          onClick={() => confirm("Sign out of this shop?") && db.auth.signOut()}
        >
          <LogOut /> Sign out
        </button>
      </aside>
      <main>
        <header>
          <button aria-label="Menu" onClick={() => toggle(!menu)}>
            <Menu />
          </button>
          <strong>{settings?.name || "SOLESTOCK"}</strong>
          <button aria-label="Refresh" onClick={refresh}>
            <RefreshCw />
          </button>
          <button aria-label="Change theme" onClick={() => L(!light)}>
            {light ? <Moon /> : <Sun />}
          </button>
        </header>
        <motion.section
          key={page}
          initial={{ opacity: 0.3 }}
          animate={{ opacity: 1 }}
        >
          {page > 0 && <h1>{pages[page]}</h1>}
          {page === 0 ? (
            <Home {...props} />
          ) : page <= 3 ? (
            <Shop {...props} />
          ) : page === 8 ? (
            <Preferences {...props} />
          ) : (
            <React.Suspense fallback={<p>Loading records…</p>}>
              <Records {...props} />
            </React.Suspense>
          )}
        </motion.section>
      </main>
      <nav>
        {nav(0)}
        {nav(1, "Bill")}
        {nav(2, "Stock")}
        {nav(6)}
        <button onClick={() => toggle(!menu)}>
          <Menu />
          More
        </button>
      </nav>
    </div>
  );
}
function Home({ stats: s, rev }) {
  const recent = useRows(
    () =>
      read(
        db
          .from("debt_payments")
          .select("*,debt_records(customer)")
          .gt("amount", 0)
          .order("created", { ascending: false })
          .limit(4),
      ),
    [rev],
  );
  return (
    <>
      <small>
        {new Date().toLocaleDateString("en-IN", {
          weekday: "long",
          day: "numeric",
          month: "long",
        })}
      </small>
      <h1>Shop overview</h1>
      <div className="tiles">
        {[
          ["/bill", ShoppingCart, "New bill"],
          ["/receive", PackagePlus, "Receive stock"],
          ["/bill?credit", HandCoins, "Give credit"],
          ["/debts", Wallet, "Take payment"],
        ].map(([path, I, t], i) => (
          <Link key={t} className={"tile " + (!i ? "primary" : "")} to={path}>
            <I />
            {t}
          </Link>
        ))}
      </div>
      <h2>Today at the shop</h2>
      {s ? (
        <>
          <div className="tiles">
            {[
              ["Sales today", money(s.today), 4],
              ["Pairs sold", s.sold, 4],
              ["This month", money(s.monthly), 4],
              ["Money due", money(s.outstanding), 6],
            ].map(([t, n, i]) => (
              <Link className="panel" key={t} to={paths[i]}>
                {t}
                <h2>{n}</h2>
              </Link>
            ))}
          </div>
          <div className="split">
            <article className="panel">
              <h2>Stock on hand</h2>
              <h1>{s.pairs} pairs</h1>
              <p>
                {s.designs} {s.designs === 1 ? "design" : "designs"} ·{" "}
                {s.variants} {s.variants === 1 ? "variant" : "variants"}
              </p>
              {[
                ["Low", s.low],
                ["Out", s.empty],
              ].map(([t, n]) => (
                <Link className="line" to={"/stock?" + t} key={t}>
                  {t === "Low" ? "Low stock" : "Out of stock"} <b>{n}</b>
                  <ArrowUpRight />
                </Link>
              ))}
              <Link className="btn" to="/stock?new">
                <Plus />
                Add footwear
              </Link>
            </article>
            <article className="panel">
              <h2>Recent credit payments</h2>
              <p>
                {s.customers}{" "}
                {s.customers === 1 ? "customer owes" : "customers owe"} money
              </p>
              <State rows={recent} />
              {recent &&
                recent.map((r) => (
                  <div className="line" key={r.id}>
                    <div>
                      {r.debt_records.customer}
                      <small>{date(r.created)}</small>
                    </div>
                    <b>{money(r.amount)}</b>
                  </div>
                ))}
            </article>
          </div>
        </>
      ) : (
        <State rows={s} />
      )}
      <div className="row">
        <Link className="btn" to="/pdf?inventory">
          <Files />
          Inventory PDF
        </Link>
        <Link className="btn" to="/archives">
          <Archive />
          Monthly archives
        </Link>
      </div>
    </>
  );
}
function Username({ busy, run }) {
  const profile = useRows(
    () => read(db.from("profiles").select("id,username").single()),
    [],
  );
  const [name, set] = useState(null);
  if (!profile) return <State rows={profile} />;
  return (
    <>
      <h2>Owner account</h2>
      <Field
        label="Username"
        maxLength={64}
        value={name ?? profile.username}
        on={set}
      />
      <button
        disabled={busy || !name?.trim()}
        onClick={() =>
          run(async () => {
            const updated = await read(
              db
                .from("profiles")
                .update({ username: name.trim() })
                .eq("id", profile.id)
                .select("username")
                .single(),
            );
            set(updated.username);
          }, "Username saved")
        }
      >
        Save username
      </button>
    </>
  );
}
function Preferences({ settings, cats, run, busy, refresh }) {
  const bytes = useRows(() => read(db.rpc("database_bytes")), []);
  const [info, S] = useState({}),
    [name, N] = useState(""),
    [id, I] = useState("");
  return (
    <div className="split">
      <section className="panel">
        <Username busy={busy} run={run} />
        <h2>Receipt details</h2>
        {settings &&
          ["name", "address", "phone", "GSTIN", "treatment"].map((k) => (
            <Field
              key={k}
              label={k === "treatment" ? "Tax in selling prices" : k}
              options={
                k === "treatment" ? ["Exclusive", "Inclusive"] : undefined
              }
              value={info[k] ?? settings[k]}
              on={(v) => S({ ...info, [k]: v })}
            />
          ))}
        <button
          className="primary"
          disabled={busy || !settings}
          onClick={() =>
            run(async () => {
              await read(
                db
                  .from("business_settings")
                  .update({ info: { ...settings, ...info } })
                  .eq("id", true),
              );
              refresh();
            }, "Settings saved")
          }
        >
          Save settings
        </button>
      </section>
      <section className="panel">
        <h2>Categories</h2>
        {cats && (
          <Field
            label="Choose category"
            options={[{ id: "", name: "Add new" }, ...cats]}
            value={id}
            on={(v) => {
              I(v);
              N(cats.find((c) => c.id === v)?.name || "");
            }}
          />
        )}
        <Field label="Name" value={name} on={N} />
        <button
          disabled={busy || !name.trim()}
          onClick={() =>
            run(async () => {
              await read(
                db
                  .from("categories")
                  .upsert({ ...(id ? { id } : {}), name: name.trim() }),
              );
              N("");
              I("");
              refresh();
            }, "Category saved")
          }
        >
          Save category
        </button>
        {Number(bytes) > 0 && (
          <p>Database used · {(bytes / 1048576).toFixed(1)} MB</p>
        )}
      </section>
    </div>
  );
}
createRoot(document.getElementById("root")).render(
  <MotionConfig reducedMotion="user">
    <Auth />
    <Notice />
  </MotionConfig>,
);
