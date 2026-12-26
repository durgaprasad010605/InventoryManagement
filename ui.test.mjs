import { existsSync, readFileSync } from "node:fs";
const ownerEmail = existsSync("src/owner.local.json")
  ? JSON.parse(readFileSync("src/owner.local.json", "utf8")).email
  : null;
import { chromium } from "playwright";
import { createServer } from "vite";
import assert from "node:assert/strict";
process.env.VITE_SUPABASE_URL = "https://test.invalid";
process.env.VITE_SUPABASE_ANON_KEY = "test-only";
const server = await createServer({
  server: { host: "127.0.0.1", port: 5189 },
  logLevel: "error",
});
await server.listen();
const browser = await chromium.launch({ channel: "chrome" });
try {
  const errors = [];
  for (const width of [320, 390, 980, 1366, 1920]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 980 ? 1800 : 840 },
      hasTouch: width <= 980,
      isMobile: width < 980,
    });
    page.setDefaultTimeout(9000);
    page.on(
      "pageerror",
      (e) => console.error(e.message) || errors.push(e.message),
    );
    const writes = [],
      dialogs = [];
    page.on("dialog", async (d) => {
      dialogs.push(d.message());
      await d.dismiss();
    });
    let design,
      restocked = 0;
    await page.route("**/.netlify/functions/owner-login", (route) => {
      if (route.request().postDataJSON().password === "rejected")
        return route.fulfill({
          status: 401,
          json: { error: "Username accepted. Check password." },
        });
      const encode = (value) =>
        Buffer.from(JSON.stringify(value)).toString("base64url");
      const token = [
        encode({ alg: "HS256" }),
        encode({ exp: Math.floor(Date.now() / 1000) + 3600, sub: "1" }),
        "dGVzdA",
      ].join(".");
      return route.fulfill({
        json: { access_token: token, refresh_token: "mock" },
      });
    });
    await page.route("https://test.invalid/**", (route) => {
      const path = new URL(route.request().url()).pathname.split("/").pop();
      if (
        path === "token" &&
        route.request().postDataJSON().password === "rejected"
      )
        return route.fulfill({
          status: 400,
          json: {
            code: "invalid_credentials",
            message: "Invalid login credentials",
          },
        });
      if (path === "token")
        assert.equal(route.request().postDataJSON().email, ownerEmail);
      if (path === "transact") {
        const request = route.request().postDataJSON();
        writes.push(request);
        if (request.action === "Receive")
          restocked +=
            request.data.items.find((i) => i.id === "sold")?.qty || 0;
        if (request.action === "Design") design = request.data;
        return route.fulfill({ json: "product-1" });
      }
      const data = {
        token: {
          user: { id: "1" },
          access_token: "test",
          refresh_token: "test",
          expires_in: 3600,
          token_type: "bearer",
        },
        user: { id: "1" },
        owner_ok: true,
        profiles: { username: "shop", id: "1" },
        matches_login:
          path === "matches_login" &&
          route.request().postDataJSON()?.candidate === "shop",
        business_settings: {
          info: { name: "SoleStock", treatment: "Exclusive" },
        },
        overview: {
          today: 450,
          monthly: 123456,
          sold: 1,
          outstanding: 200,
          pairs: 12,
          designs: 1,
          variants: 1,
          customers: 1,
          empty: 0,
          low: 0,
        },
        categories: [
          { name: "Boys", id: "2" },
          { name: "Girls", id: "3" },
          { name: "Shoes - Belt", id: "4" },
          { name: "School Shoes", id: "1" },
        ],
        catalog: [
          {
            id: "1",
            product: "product-1",
            active: true,
            name: "School lace-up shoes",
            category: "School Shoes",
            colour: "Black",
            size: "08",
            price: 450,
            cost: 100,
            qty: 12,
            tax: 0,
            status: "Available",
            sku: "SKU-08",
          },
        ],
      };
      data.catalog.push(
        { ...data.catalog[0], id: "2", size: "09", sku: "SKU-09", qty: 4 },
        {
          ...data.catalog[0],
          id: "3",
          colour: "White",
          size: "10",
          sku: "SKU-10",
          qty: 2,
        },
      );
      data.catalog[0].qty = 8;
      data.catalog.push(
        {
          ...data.catalog[0],
          id: "old",
          product: "old-mrp",
          price: 349,
          qty: 0,
        },
        { ...data.catalog[0], id: "unused", size: "11", qty: 0 },
        {
          ...data.catalog[0],
          id: "sold",
          name: "Sold design",
          product: "sold-design",
          size: "12",
          qty: restocked,
        },
      );
      if (new URL(route.request().url()).searchParams.get("qty") === "gt.0")
        data.catalog = data.catalog.filter((r) => r.qty > 0);
      data.catalog.push({
        ...data.catalog[0],
        id: "4",
        product: "second-product",
        qty: 4,
        sku: "OTHER",
      });
      if (
        design &&
        path === "catalog" &&
        new URL(route.request().url()).searchParams.has("name")
      ) {
        data.catalog = design.items.map((r, i) => ({
          ...r,
          id: String(i + 1),
          category: "Shoes - Belt",
          name: "187",
          product: "product-1",
          qty: Number(r.added),
        }));
      }
      if (design && route.request().url().includes("select=id%2Csku"))
        data.catalog = design.items.map((r, i) => ({
          ...r,
          id: String(i + 1),
        }));
      return route.fulfill({ json: data[path] ?? [] });
    });
    await page.goto(server.resolvedUrls.local[0], { timeout: 60000 });
    await page.getByLabel("Username").waitFor();
    assert.equal(await page.locator("input[type=email]").count(), 0);
    await page.getByLabel("Username").fill("wrong");
    await page.getByText("Show password").click();
    assert.equal(
      await page.locator("[name=password]").getAttribute("type"),
      "text",
    );
    await page.getByText("Hide password").click();
    await page.getByLabel("Password", { exact: true }).fill("password");
    await page.getByRole("button", { name: "Login" }).click();
    await page.getByText(/Username does not match/).click();
    await page.getByLabel("Username").fill("shop");
    if (width === 390) {
      await page.getByLabel("Password", { exact: true }).fill("rejected");
      await page.getByRole("button", { name: "Login" }).click();
      await page.getByText(/Username accepted/).click();
      await page.getByLabel("Password", { exact: true }).fill("password");
    }
    await page.getByRole("button", { name: "Login" }).click();
    await page.getByText("Shop overview").waitFor();
    await page.getByText("12 pairs").waitFor();
    async function fit() {
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        width + " " + page.url(),
      );
    }
    await fit();
    if (width === 390) {
      await page.getByLabel("Change theme").click();
      await page.reload();
      await page.getByText("Shop overview").waitFor();
      assert.equal(
        await page
          .locator("html")
          .evaluate((el) => el.classList.contains("light")),
        true,
      );
    }
    await page.getByText("New bill").click();
    await page.getByRole("button", { name: "Loose item" }).click();
    await page.getByLabel("Selling price (₹)").fill("25");
    await page.getByRole("button", { name: "Add to bill" }).click();
    await page.getByText(/Loose item added/).click();
    if (width <= 980) await page.getByText(/Review bill/).click();
    await page.getByText("Total ₹25", { exact: true }).waitFor();
    await page.getByLabel("Quantity", { exact: true }).fill("3");
    await page.getByText("Total ₹75", { exact: true }).waitFor();
    await page.getByLabel("Remove", { exact: true }).click();
    if (width <= 980) await page.getByText(/Keep browsing/).click();
    await page.getByRole("button", { name: /Size 08/ }).click();
    if (width <= 980) await page.getByText(/Review bill/).click();
    await page.getByText("Total ₹450", { exact: true }).waitFor();
    await fit();
    await page.getByLabel("Pairs", { exact: true }).fill("2");
    await page.getByLabel("Discount (₹)").fill("50");
    await page.getByText("Total ₹850", { exact: true }).waitFor();
    const payments = page.getByLabel("Payment method");
    assert.deepEqual(await payments.locator("option").allTextContents(), [
      "Cash",
      "UPI",
      "Split",
    ]);
    await payments.selectOption("Split");
    await page.getByLabel("Cash amount (₹)").fill("300");
    await page.getByText("₹550", { exact: true }).waitFor();
    for (const path of [
      "stock",
      "stock?new",
      "receive",
      "sales",
      "debts",
      "pdf",
      "archives",
      "settings",
    ]) {
      await page.evaluate((p) => (location.hash = "/" + p), path);
      await page.waitForTimeout(110);
      await fit();
      if (path === "stock") {
        await page.getByText("18 pairs").waitFor();
        assert.equal(await page.locator(".design").count(), 1);
        assert.equal(
          await page.getByRole("button", { name: /Size 08/ }).count(),
          1,
        );
        await page.getByText("12 left", { exact: true }).waitFor();
        assert.equal(await page.getByText("0 left").count(), 0);
        assert.equal(await page.getByText(/₹349/).count(), 0);
        await page.getByText("Add pairs").click();
        await page.getByText("₹349", { exact: true }).waitFor();
        await page.getByLabel("Pairs to add · Black · 11").waitFor();
        const counts = page.getByLabel(/Pairs to add .* Black .* 08$/);
        assert.equal(await counts.count(), 2);
        await page
          .locator("label")
          .filter({ hasText: /Size 08.*450/ })
          .getByRole("spinbutton")
          .fill("3");
        assert.equal(
          await page.getByRole("link", { name: "Restock" }).count(),
          0,
        );
        await page.getByLabel("Pairs to add · White · 10").fill("7");
        await page.getByText("Save stock").click();
        await page.getByText("Receive saved").click();
        assert.deepEqual(
          writes.at(-1).data.items.map((r) => [r.id, r.qty]),
          [
            ["1", 3],
            ["3", 7],
          ],
        );
        await page.evaluate(() => (location.hash = "/sales"));
        await page.waitForTimeout(150);
      }
      if (path === "receive") {
        await page.getByLabel("Pairs to add · Black · 12").fill("5");
        await page.getByLabel("Pairs to add · Black · 09").fill("12");
        if (width <= 980) await page.getByText(/Review receipt/).click();
        await page
          .getByRole("button", { name: "Receive stock", exact: true })
          .click();
        await page.getByText("Receive saved").click();
        assert.equal(
          writes.at(-1).data.items.find((i) => i.id === "2").qty,
          12,
        );
        await page.evaluate(() => (location.hash = "/stock"));
        await page.getByText("Sold design", { exact: true }).waitFor();
        await page.getByText("5 left", { exact: true }).waitFor();
        assert.equal(await page.getByText("0 left").count(), 0);
        assert.deepEqual(dialogs, []);
      }
      if (path === "stock?new") {
        await page.locator("dialog").waitFor();
        assert.equal(await page.getByText(/Purchase/).count(), 0);
        await page.getByLabel("Design name").fill("187");
        const modal = page.locator("dialog");
        await modal.getByLabel("Category").selectOption("Shoes");
        await modal.getByLabel("Shoe style").selectOption("Belt");
        await modal.getByLabel("MRP ₹").first().fill("189");
        await modal.getByLabel("Black · Size 08 · Pairs to add").fill("3");
        await modal.getByLabel("Black · Size 09 · Pairs to add").fill("7");
        await modal.getByRole("button", { name: "White" }).click();
        await modal.getByLabel("White · Size 08 · Pairs to add").fill("2");
        await page.getByText("Pairs to add: 12").waitFor();
        await page.getByText("Save design · 3 sizes").click();
        await page.getByText("Design saved", { exact: false }).click();
        assert.equal(writes.at(-1).action, "Receive");
        assert.deepEqual(
          writes.at(-1).data.items.map((i) => i.qty),
          [3, 7, 2],
        );
        assert.equal(design.category, "4");
        assert.equal(writes.at(-1).data.items[0].qty, 3);
        if (width === 390) {
          const count = writes.length;
          await page
            .getByRole("button", { name: "Add footwear", exact: true })
            .click();
          await modal.getByLabel("Design name").fill("187");
          await modal.getByLabel("Category").selectOption("Shoes");
          await modal.getByLabel("Shoe style").selectOption("Belt");
          await modal.getByLabel("MRP ₹").first().fill("189");
          await modal.getByLabel("Black · Size 08 · Pairs to add").fill("5");
          await modal.getByText(/Save design/).click();
          await page.getByText("Design saved", { exact: false }).click();
          assert.equal(writes.length, count + 1);
          assert.equal(writes.at(-1).action, "Receive");
          assert.deepEqual(writes.at(-1).data.items, [
            { id: "1", qty: 5, cost: 0 },
          ]);
        }
      }
    }
    console.log("Layout passed", width);
    await page.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
