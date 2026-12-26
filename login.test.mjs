import assert from "node:assert/strict";
import { createLogin } from "./netlify/functions/owner-login.mjs";
const env = {
  OWNER_LOGIN_EMAIL: "owner@example.test",
  VITE_SUPABASE_URL: "https://example.test",
  VITE_SUPABASE_ANON_KEY: "public",
};
const origin = "https://shop.example.test";
const request = (source = origin) =>
  new Request(origin + "/.netlify/functions/owner-login", {
    method: "POST",
    headers: { origin: source, "content-type": "application/json" },
    body: JSON.stringify({ username: "shop", password: "test" }),
  });
const tokens = { access_token: "access", refresh_token: "refresh" };
let allowed = false;
const login = createLogin(env, () => ({
  rpc: async (name) => ({ data: name === "matches_login" || allowed }),
  auth: {
    signInWithPassword: async (credentials) => {
      assert.deepEqual(credentials, {
        email: env.OWNER_LOGIN_EMAIL,
        password: "test",
      });
      return {
        data: {
          session: { ...tokens, user: { email: env.OWNER_LOGIN_EMAIL } },
        },
      };
    },
  },
}));
assert.equal((await createLogin({})(request())).status, 503);
assert.equal((await login(request("https://other.test"))).status, 403);
assert.equal((await login(request())).status, 401);
allowed = true;
const result = await login(request());
assert.equal(result.headers.get("cache-control"), "no-store");
assert.deepEqual(await result.json(), tokens);
console.log("Hosted owner login checks passed");
