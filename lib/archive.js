import { PDFDocument, PDFName } from "pdf-lib";
import { monthly } from "./pdf.js";
async function get(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}
export async function checksum(bytes) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
}
export async function verify(bytes, bills, summary, pages) {
  const doc = await PDFDocument.load(bytes);
  if (doc.getPageCount() !== pages) throw Error("Page mismatch");
  const decoder = new TextDecoder("latin1");
  const body = doc
    .getPages()
    .map((p) =>
      decoder.decode(p.node.lookup(PDFName.of("Contents")).getContents()),
    )
    .join("");
  if (!body.includes(summary) || bills.some((b) => !body.includes(b.id)))
    throw Error("PDF content mismatch");
  return checksum(bytes);
}
export async function archiveMonth(db, month) {
  const start = month + "-01T00:00:00+05:30";
  const end = new Date(
    Date.UTC(+month.slice(0, 4), +month.slice(5), 1, -5, -30),
  ).toISOString();
  const store = (await get(db.from("business_settings").select().single()))
    .info;
  const bills = [];
  for (let i = 0; ; i += 100) {
    const rows = await get(
      db
        .from("sales")
        .select("*,sale_items(*)")
        .gte("created", start)
        .lt("created", end)
        .order("created")
        .order("id")
        .range(i, i + 99),
    );
    bills.push(...rows);
    if (rows.length < 100) break;
  }
  if (
    !bills.length ||
    bills.some(
      (b) =>
        !b.sale_items.length ||
        Math.round(b.total * 100) !==
          b.sale_items.reduce(
            (s, i) => s + Math.round(i.details.amount * 100),
            0,
          ),
    )
  )
    throw Error("Missing invoices or inconsistent totals");
  const { pdf, summary, pairs, total } = monthly(store, month, bills);
  const bytes = new Uint8Array(pdf.output("arraybuffer"));
  const path = month + "-" + crypto.randomUUID() + ".pdf";
  const bucket = db.storage.from("sales-archives");
  await get(
    bucket.upload(path, bytes, {
      contentType: "application/pdf",
      upsert: false,
    }),
  );
  const copy = new Uint8Array(
    await (await get(bucket.download(path))).arrayBuffer(),
  );
  if (copy.length !== bytes.length || copy.some((v, i) => v !== bytes[i]))
    throw Error("Upload mismatch");
  const digest = await verify(copy, bills, summary, pdf.getNumberOfPages());
  await get(
    db.rpc("record_archive", {
      period: month,
      file_path: path,
      file_bytes: copy.length,
      file_digest: digest,
      bill_count: bills.length,
      pair_count: pairs,
      revenue: total,
    }),
  );
}
export async function clearMonth(db, row, confirm) {
  const file = await get(db.storage.from("sales-archives").download(row.path));
  const digest = await checksum(await file.arrayBuffer());
  if (digest !== row.digest)
    throw Error("PDF verification failed. Sales kept.");
  if (!confirm()) return false;
  await get(
    db.rpc("cleanup", {
      period: row.month,
      verified_digest: digest,
      confirmed: true,
    }),
  );
  return true;
}
