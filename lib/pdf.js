import { autoTable } from "jspdf-autotable";
import { paymentParts } from "./shop.js";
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
      d.loose
        ? d.name
        : d.name + " / " + d.colour + " / Size " + d.size + " / " + d.category,
      d.qty +
        " x " +
        rs(d.price) +
        " | Less " +
        rs(d.discount + d.billDiscount) +
        (d.taxAmount ? " | Tax " + rs(d.taxAmount) : "") +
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
export function billTables(b, thermal = false) {
  const items = (b.sale_items || b.debt_items).map((i) => i.details);
  const tax = items.some((i) => i.taxAmount > 0);
  const rows = [
    "#" + b.id,
    stamp(b.created) + " | " + b.method,
    [b.customer || "Walk-in", b.phone, b.notes].filter(Boolean).join(" | "),
    {
      head: thermal
        ? ["Item / Size", "Qty", "Amount"]
        : [
            "Item",
            "Colour",
            "Size",
            "Qty",
            "Price",
            "Discount",
            ...(tax ? ["Tax"] : []),
            "Amount",
          ],
      body: items.map((d) =>
        thermal
          ? [
              [d.name, d.colour, d.size].join(" ") +
                "\n" +
                rs(d.price) +
                " less " +
                rs(d.discount + d.billDiscount) +
                (d.taxAmount ? " tax " + rs(d.taxAmount) : ""),
              d.qty,
              rs(d.amount),
            ]
          : [
              d.loose ? d.name : d.name + "\n" + d.category,
              d.colour,
              d.size,
              d.qty,
              rs(d.price),
              rs(d.discount + d.billDiscount),
              ...(tax ? [rs(d.taxAmount)] : []),
              rs(d.amount),
            ],
      ),
    },
    {
      head: ["Total", "Paid", "Due"],
      body: [[rs(b.total), rs(b.paid), rs(b.total - b.paid)]],
    },
  ];
  if (b.debt_payments)
    rows.push(
      {
        head: thermal
          ? ["Payment", "Amount"]
          : ["Date", "Method", "Notes", "Amount"],
        body: [...b.debt_payments]
          .sort((a, b) => a.created.localeCompare(b.created))
          .map((p) =>
            thermal
              ? [[stamp(p.created), p.method, p.notes].join(" "), rs(p.amount)]
              : [stamp(p.created), p.method, p.notes || "", rs(p.amount)],
          ),
      },
      "Owner signature __________________",
    );
  return rows;
}
export function report(store, title, lines, thermal = false) {
  const pdf = new jsPDF(thermal ? { format: [80, 250] } : {});
  const w = pdf.internal.pageSize.getWidth(),
    h = pdf.internal.pageSize.getHeight(),
    m = thermal ? 4 : 12,
    top = thermal ? 18 : 25;
  const created = stamp(Date.now());
  let y = top;
  const page = () => {
    pdf.addPage();
    y = top;
  };
  for (const line of [
    store.address,
    store.phone,
    store.GSTIN && "GSTIN " + store.GSTIN,
    ...lines,
  ].filter(Boolean)) {
    if (typeof line === "object") {
      const columnStyles = {};
      line.head.forEach((key, index) => {
        if (
          [
            "Amount",
            "Total",
            "Paid",
            "Due",
            "Cost",
            "Value",
            "MRP",
            "Discount",
            "Tax",
            "Pairs",
            "Before",
            "After",
            "Change",
            "Qty",
          ].includes(key)
        )
          columnStyles[index] = { halign: "right" };
      });
      if (y > h - 32) page();
      autoTable(pdf, {
        startY: y,
        margin: { left: m, right: m, top, bottom: 14 },
        head: [line.head],
        body: line.body,
        theme: "grid",
        rowPageBreak: "avoid",
        showHead: "everyPage",
        columnStyles,
        styles: {
          fontSize: thermal ? 7 : 9,
          cellPadding: thermal ? 1 : 2,
          lineColor: [212, 222, 226],
          lineWidth: 0.15,
          overflow: "linebreak",
          textColor: [22, 42, 56],
        },
        headStyles: { fillColor: [24, 65, 78], textColor: 255 },
        alternateRowStyles: { fillColor: [242, 247, 248] },
        didParseCell: ({ section, column, cell }) => {
          if (section === "head" && columnStyles[column.index])
            cell.styles.halign = "right";
        },
      });
      y = pdf.lastAutoTable.finalY + 5;
      continue;
    }
    if (line.startsWith("#") && y > h - 65) page();
    pdf.setFont("helvetica", line.startsWith("#") ? "bold" : "normal");
    pdf.setTextColor(21, 42, 57);
    pdf.setFontSize(thermal ? 8 : 10);
    for (const part of pdf.splitTextToSize(line, w - 2 * m)) {
      if (y > h - 15) page();
      pdf.text(part, m, y);
      y += thermal ? 4.5 : 5.5;
    }
  }
  const count = pdf.getNumberOfPages();
  for (let i = 1; i <= count; i++) {
    pdf.setPage(i);
    pdf.setTextColor(24, 65, 78);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(thermal ? 10 : 15);
    pdf.text(store.name || "SOLESTOCK", m, thermal ? 6 : 11, {
      maxWidth: w - 2 * m,
      maxLines: 1,
    });
    pdf.setFontSize(thermal ? 8 : 11);
    pdf.text(title, m, thermal ? 12 : 18);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(thermal ? 7 : 9);
    pdf.text(created, m, h - 6);
    pdf.text(i + " / " + count, w - m, h - 6, { align: "right" });
  }
  pdf.filename =
    title.replace(/[^a-z0-9]+/gi, "-") +
    "-" +
    (lines
      .find((l) => typeof l === "string" && l.startsWith("#"))
      ?.slice(1, 9) || new Date().toISOString().slice(0, 10)) +
    ".pdf";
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
    for (const [method, cents] of paymentParts(b.method, n))
      sum("Method " + method, cents);
    sum("Day " + stamp(b.created).split(",")[0], n);
    for (const { details: d } of b.sale_items) {
      if (d.loose) {
        sum("Loose item " + d.name, Math.round(d.amount * 100));
        continue;
      }
      pairs += d.qty;
      sum("Design " + d.name, Math.round(d.amount * 100));
      sum("Size " + d.size, Math.round(d.amount * 100));
    }
  }
  const summary =
    bills.length + " bills | " + pairs + " pairs | " + rs(cents / 100);
  const pdf = report(store, "Monthly sales " + month, [
    summary,
    {
      head: ["Summary", "Amount"],
      body: Array.from(groups, ([k, n]) => [k, rs(n / 100)]).sort((a, b) =>
        a[0].localeCompare(b[0]),
      ),
    },
    ...bills.flatMap((b) => billTables(b)),
  ]);
  return { pdf, summary, pairs, total: cents / 100 };
}
