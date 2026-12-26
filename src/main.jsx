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
  all,
  Field,
  read,
  useRows,
  notify,
  useAction,
  date,
  State,
} from "./core";
import { groupedCatalog } from "../lib/inventory";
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
    [session?.user.id],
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
    [light, L] = useState(() =>
      document.documentElement.classList.contains("light"),
    ),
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
  const stats = useRows(async () => {
    const stats = await read(db.from("overview").select().single());
    if (page !== 0) return stats;
    const designs = groupedCatalog(
      await all(
        "catalog",
        "id,name,category,brand,sizing,active,size,colour,price,tax,qty",
      ),
    );
    const variants = designs.flat();
    return {
      ...stats,
      designs: designs.length,
      variants: variants.length,
      empty: variants.filter((r) => r.qty === 0).length,
    };
  }, [rev, page]);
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
          <button
            aria-label="Change theme"
            onClick={() => {
              const next = !light;
              document.documentElement.classList.toggle("light", next);
              document.querySelector('meta[name="theme-color"]').content = next
                ? "#f5f5fc"
                : "#101224";
              L(next);
              try {
                localStorage.setItem(
                  "solestock.theme",
                  next ? "light" : "dark",
                );
              } catch {
                notify("Browser settings prevent saving the theme");
              }
            }}
          >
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
        {nav(2, "Stock")}
        {nav(1, "Bill")}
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
      <div className="counter">
        <section className="sales-band">
          <Link to="/sales" className="sales-number">
            <span>
              Sales today <ArrowUpRight />
            </span>
            <strong>{s ? money(s.today) : "—"}</strong>
          </Link>
          <div className="sales-stats">
            <Link to="/sales">
              Pairs sold<b>{s ? s.sold : "—"}</b>
            </Link>
            <Link to="/sales">
              This month<b>{s ? money(s.monthly) : "—"}</b>
            </Link>
            <Link to="/debts">
              Money due<b>{s ? money(s.outstanding) : "—"}</b>
            </Link>
          </div>
        </section>
        <section className="counter-actions">
          <Link to="/bill" className="btn primary">
            <ShoppingCart /> New bill <ArrowUpRight />
          </Link>
          <Link to="/receive" className="btn">
            <PackagePlus />
            Receive stock
          </Link>
          <Link to="/bill?credit" className="btn">
            <HandCoins />
            Give credit
          </Link>
          <Link to="/debts" className="btn">
            <Wallet />
            Take payment
          </Link>
          <Link to="/stock?new" className="btn">
            <Plus />
            Add footwear
          </Link>
        </section>
      </div>
      {s ? (
        <>
          <div className="split">
            <article className="panel">
              <h2>Stock on hand</h2>
              <h1>{s.pairs} pairs</h1>
              <p>
                {s.designs} {s.designs === 1 ? "design" : "designs"} ·{" "}
                {s.variants} {s.variants === 1 ? "variant" : "variants"}
              </p>
              <Link className="line" to="/stock?Out">
                Out of stock <b>{s.empty}</b>
                <ArrowUpRight />
              </Link>
              <Link className="btn" to="/stock">
                <Boxes />
                View inventory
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
function Preferences({ settings, run, busy, refresh }) {
  const bytes = useRows(() => read(db.rpc("database_bytes")), []);
  const [info, S] = useState({});
  return (
    <div className="split">
      <section className="panel">
        <Username busy={busy} run={run} />
        <h2>Receipt details</h2>
        {settings &&
          ["name", "address", "phone", "GSTIN"].map((k) => (
            <Field
              key={k}
              label={k}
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
        <h2>Storage</h2>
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
