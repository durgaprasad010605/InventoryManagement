import { jsPDF } from "jspdf";
export const stamp = (t) =>
  new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
export const rs = (n) =>
  "Rs. " +
  Number(n).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
export function billLines(b) {
  return [
    "#" + b.id,
    stamp(b.created) + " | " + b.method,
    [b.customer || "Walk-in", b.phone, b.notes].filter(Boolean).join(" | "),
    ...(b.sale_items || b.debt_items).flatMap(({ details: d }) => [
      d.name + " / " + d.colour + " / Size " + d.size + " / " + d.category,
      d.qty +
        " x " +
        rs(d.price) +
        " | Less " +
        rs(d.discount + d.billDiscount) +
        " | Tax " +
        rs(d.taxAmount) +
        " | " +
        rs(d.amount),
    ]),
    "Total " +
      rs(b.total) +
      " | Paid " +
      rs(b.paid) +
      " | Due " +
      rs(b.total - b.paid),
    ...(b.debt_payments
      ? [
          "Payments",
          ...[...b.debt_payments]
            .sort((a, b) => a.created.localeCompare(b.created))
            .map((p) =>
              [stamp(p.created), p.method, rs(p.amount), p.notes].join(" | "),
            ),
          "Owner signature __________________",
        ]
      : []),
  ];
}
export function report(store, title, lines, thermal = false) {
  const pdf = new jsPDF(thermal ? { format: [80, 250] } : {}),
    w = thermal ? 80 : 210,
    h = thermal ? 250 : 297,
    m = thermal ? 5 : 14;
  let y = m;
  function head() {
    pdf.setTextColor(21, 42, 57);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(thermal ? 12 : 18);
    pdf.text(title, m, y + 6);
    y += 14;
    pdf.setFontSize(thermal ? 8 : 10);
    pdf.setFont("helvetica", "normal");
  }
  head();
  for (const [i, line] of [
    store.name,
    store.address,
    store.phone,
    store.GSTIN && "GSTIN " + store.GSTIN,
    stamp(Date.now()),
    ...lines,
  ]
    .filter(Boolean)
    .entries()) {
    for (const part of pdf.splitTextToSize(String(line), w - 2 * m)) {
      if (y > h - 15) {
        pdf.addPage();
        y = m;
        head();
      }
      if (i % 2) {
        pdf.setFillColor(239, 244, 246);
        pdf.rect(m - 1, y - 4, w - 2 * m + 2, 6, "F");
      }
      pdf.text(part, m, y);
      y += 6;
    }
  }
  const count = pdf.getNumberOfPages();
  for (let i = 1; i <= count; i++) {
    pdf.setPage(i);
    pdf.text(i + " / " + count, w - m, h - 6, { align: "right" });
  }
  return pdf;
}
export function monthly(store, month, bills) {
  if (
    bills.some((b) =>
      billLines(b).some((line) => /[^\x20-\x7e\r\n]/.test(line)),
    )
  )
    throw Error(
      "Archive needs an embedded font for non-English text. Sales retained.",
    );
  let cents = 0,
    pairs = 0;
  const groups = new Map();
  function sum(k, n) {
    groups.set(k, (groups.get(k) || 0) + n);
  }
  for (const b of bills) {
    const n = Math.round(b.total * 100);
    cents += n;
    sum("Method " + b.method, n);
    sum("Day " + stamp(b.created).split(",")[0], n);
    for (const { details: d } of b.sale_items) {
      pairs += d.qty;
      sum("Design " + d.name, Math.round(d.amount * 100));
      sum("Size " + d.size, Math.round(d.amount * 100));
    }
  }
  const summary =
    bills.length + " bills | " + pairs + " pairs | " + rs(cents / 100);
  const pdf = report(store, "Monthly sales " + month, [
    summary,
    ...Array.from(groups, ([k, n]) => k + " | " + rs(n / 100)),
    ...bills.flatMap(billLines),
  ]);
  return { pdf, summary, pairs, total: cents / 100 };
}
