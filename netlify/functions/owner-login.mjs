import { createClient } from "@supabase/supabase-js";

const reply = (status, data) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });

export function createLogin(env, connect = createClient) {
  return async (request) => {
    if (request.method !== "POST")
      return reply(405, { error: "POST required" });
    if (
      request.headers.get("origin") !== new URL(request.url).origin ||
      request.headers.get("content-type") !== "application/json"
    )
      return reply(403, { error: "Open the shop website to sign in." });
    const email = env.OWNER_LOGIN_EMAIL?.trim();
    const url = env.VITE_SUPABASE_URL;
    const key = env.VITE_SUPABASE_ANON_KEY;
    if (!email || !url || !key)
      return reply(503, {
        error:
          "Netlify login settings are missing. Check OWNER_LOGIN_EMAIL and both Supabase settings.",
      });
    try {
      const { username, password } = await request.json();
      const invalid = () =>
        reply(401, { error: "Incorrect username or password." });
      if (
        typeof username !== "string" ||
        !username.trim() ||
        username.length > 64 ||
        typeof password !== "string" ||
        !password
      )
        return invalid();
      const db = connect(url, key, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      });
      const match = await db.rpc("matches_login", {
        candidate: username.trim(),
      });
      if (match.error) throw match.error;
      if (!match.data) return invalid();
      const { data, error } = await db.auth.signInWithPassword({
        email,
        password,
      });
      if (error?.status === 429)
        return reply(429, { error: "Please wait before trying again." });
      if (error && (!error.status || error.status >= 500)) throw error;
      if (error || !data.session) return invalid();
      const owner = await db.rpc("owner_ok");
      if (owner.error) throw owner.error;
      if (owner.data !== true) return invalid();
      const { access_token, refresh_token } = data.session;
      return reply(200, { access_token, refresh_token });
    } catch {
      return reply(502, {
        error: "Cannot reach shop authentication. Try again.",
      });
    }
  };
}
export default createLogin(process.env);
