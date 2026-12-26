export const sizes = {
  Kids: ["08", "09", "10", "11", "12", "13"],
  Boys: Array.from({ length: 10 }, (_, i) => String(i + 1)),
  Girls: Array.from({ length: 9 }, (_, i) => String(i + 1)),
};
export const money = (n) =>
  "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
export function calculate(cart, discount, inclusive) {
  const rows = [...cart].sort((a, b) => a.id.localeCompare(b.id));
  let gross = rows.reduce(
      (s, r) =>
        s + Math.round(r.price * 100) * r.qty - Math.round(r.discount * 100),
      0,
    ),
    left = Math.round(discount * 100),
    total = 0,
    tax = 0;
  for (const r of rows) {
    let net = Math.round(r.price * 100) * r.qty - Math.round(r.discount * 100);
    const share = gross ? Math.round((left * net) / gross) : 0;
    gross -= net;
    left -= share;
    net -= share;
    const t = Math.round(
      (net * Math.round(r.tax * 100)) /
        (10000 + (inclusive ? Math.round(r.tax * 100) : 0)),
    );
    tax += t;
    total += net + (inclusive ? 0 : t);
  }
  return { tax: tax / 100, total: total / 100 };
}
