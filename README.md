# SOLESTOCK

Single-owner footwear inventory and billing. Use the app over HTTPS or localhost with an internet connection.

## Fresh Supabase project

1. Create a dedicated Supabase project. In Authentication settings disable new user signups and anonymous sign-ins. Leave email/password login enabled.
2. In Authentication → Users choose Add user → Create new user. Enter `owner@solestock.app`, choose a strong password and enable **Auto Confirm User**. No confirmation email is needed. Do not invite a user. Copy the new user UUID.
3. This internal address must be under your control if email delivery is enabled. If you do not control the example domain, create src/owner.local.json containing {"email":"your-address@example.com"} using an address you control before creating the account. Rebuild after changing it. There is no public signup or email recovery screen.
4. In SQL Editor run [001_shop.sql](supabase/migrations/001_shop.sql), [002_owner.sql](supabase/migrations/002_owner.sql) and [003_loose_items.sql](supabase/migrations/003_loose_items.sql) in order, once each. They create the business tables, owner checks, private storage buckets, policies and archive functions.
5. In a separate SQL query replace the UUID placeholder with the copied UUID. Choose your preferred username in place of shop.

```sql
insert into public.profiles(id, username) values ('OWNER-USER-UUID', 'shop');
```

Only one profile is allowed. The username is case-insensitive at login. Change it later under Settings → Owner account. The login lookup returns only whether a name matches. Treat usernames as discoverable. Supabase Auth verifies the password and database policies check the authenticated UUID against the profile. Never put the password in a file or a build variable.

## Upgrade an existing installation

Back up the database. Keep the existing Auth account and its UUID. Set the address in src/owner.local.json to match the existing account. Run 002_owner.sql only if the original 001 schema has not yet been upgraded. For an existing username-based installation run only [003_loose_items.sql](supabase/migrations/003_loose_items.sql) to enable loose items. This preserves shop data. It retains the existing owner and sets the username to `owner` if absent. Sign in and change it under Settings. Remove old scheduled deployment jobs and unused deployment credentials. Redeploy the static app. Existing private reports remain available.

## Owner mapping and deployment

For local Vite only, keep src/owner.local.json out of Git. Local builds include this address, so do not upload them publicly. Netlify builds from GitHub without that file. In Netlify project configuration add OWNER_LOGIN_EMAIL with the confirmed owner email, plus the two public variables below. Give all three Functions access and give the public variables Builds access too. Redeploy after changes. The same-origin Netlify function passes the credentials to Supabase Auth and returns session tokens only after verifying the owner. Never store the password in Netlify.

## Run locally and deploy

Install Node.js 24. From the project directory run `npm ci`. Copy .env.example to .env.local and fill in these two values from your Supabase project.

```makefile
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

Use the project HTTPS URL and public anon or publishable key. Run `npm run dev`, open the localhost URL and enter the username and password. Connect the repository to Netlify using netlify.toml. Open the deployed HTTPS address on the phone and add it to the home screen.

Set shop details in Settings. The theme switch remembers the selected mode in this browser. New designs use zero tax. Historic bills and previously configured item rates are preserved.

## Daily use

- Open New bill → Loose item. Enter the price for one item and optionally a name. Tap Add to bill, then adjust quantity in the cart. Loose items can be sold alone or with footwear, including on credit. Their value counts towards the invoice total. They never create stock records or count as footwear pairs.

- Choose Add footwear → Boys, Girls or Shoes. Under Shoes choose Girls, Boys or Belt and select Black or White. Choose the size range and MRP. Enter counts separately in each size box. Switch colours to add more sizes. Blank sizes are skipped. Saving creates the design and then records stock as a receipt. If the second step fails, retry in the same dialog.
- Inventory groups colours and sizes under each design. Tap Add pairs, enter counts beside the sizes and tap Save stock. For a delivery across multiple designs use Receive stock. Review quantities and tap Receive stock once. Both actions increase existing counts immediately. Matching design numbers in the same category, brand and size range share a card. Matching sizes, colours, MRPs and tax rates share a count. Existing stock IDs remain intact. New variants use zero as the purchase cost placeholder.
- Tap New bill, search for a design and tap the size under its colour. Review bill opens the cart on phones. The listed selling price is the MRP. Enter a single rupee discount per line, e.g. two pairs at ₹450 with ₹50 off come to ₹850 before any separately configured tax. Paid sales record the full amount. Choose Cash, UPI or Split. For Split enter the cash portion and check the calculated UPI remainder. Both amounts are stored in the receipt payment method and counted separately in monthly totals. On a network interruption check Sales history or Debts before rebuilding the transaction.
- For credit tap Give credit, enter the customer name and initial payment, and save. Use a consistent phone number to distinguish customers with the same name. Take payment opens Debts. Select a receipt to record a repayment, download the detailed PDF or print it. Repayments never change stock. Save a copy offline before manually deleting a debt.
- Use Inventory → Adjust stock to enter an actual count or record a change. Return adds stock only. It does not issue a monetary refund.
- Use More to open history, PDF documents, archives or settings. Sales figures exclude credit transactions. Days and months use India time.

## Manual monthly archives

Open More → Archives. Each completed month with sales appears automatically in the list. Choose **Generate & verify PDF** on the desired month. Stay on the page until verification finishes. No background job runs.

The signed-in browser compares invoice and line totals, generates a PDF, uploads a new file to private storage, downloads it and compares every byte. It parses the pages, checks the summary and invoice IDs and calculates SHA-256. The database checks the owner, completed month, stored object's type and size, invoice count, pair count and amount before recording the result. The database relies on the owner's browser for PDF parsing and hashing.

Download and inspect the report before clearing anything. **Clear verified sales** downloads the file again and checks its digest before asking for explicit confirmation. The database rechecks the recorded digest, source totals and file metadata. Clearing permanently removes the month's sales details and payments. Inventory, stock movements, receipts, debts and archived PDF remain. Regeneration requires the original sales and creates a new private file. Keep separate backups.

The built-in PDF font targets English. Unsupported invoice text prevents monthly archival. Large months may exceed phone memory. On failure retain the source sales and retry from a laptop.

## Verification

Run `npm test` for local PostgreSQL and PDF checks, `npm run test:ui` for Chrome with simulated Supabase responses, and `npm run build` for production. The browser tests require Google Chrome.

Before live use, check login, username changes, private storage, billing, repayment and printing with a disposable Supabase project. Backdate a sample sale only in that test project, generate the archive, compare the PDF to the source, clear the test month and download it again. Confirm inventory and debts remain unchanged.
