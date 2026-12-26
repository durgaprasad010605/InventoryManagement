const norm = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase();
export const designKey = (r) =>
  JSON.stringify([
    norm(r.category),
    norm(r.brand),
    norm(r.name),
    r.sizing,
    r.active !== false,
  ]);
export const sizeKey = (r) => JSON.stringify([norm(r.colour), r.size]);
export const variantKey = (r) =>
  JSON.stringify([
    sizeKey(r),
    Math.round(Number(r.price) * 100),
    Number(r.tax || 0),
  ]);

// Preserve the original IDs and historical receipts. Each displayed quantity is
// backed by one or more inventory rows, in deterministic order.
export function groupedCatalog(rows) {
  const designs = new Map();
  for (const row of rows) {
    const key = designKey(row);
    if (!designs.has(key)) designs.set(key, new Map());
    const variants = designs.get(key),
      vkey = variantKey(row);
    if (!variants.has(vkey)) variants.set(vkey, []);
    variants.get(vkey).push(row);
  }
  return [...designs.values()].map((variants) =>
    [...variants.values()]
      .map((parts) => {
        parts.sort((a, b) => a.id.localeCompare(b.id));
        const first = parts[0];
        return {
          ...first,
          parts,
          qty: parts.reduce((sum, r) => sum + Number(r.qty), 0),
        };
      })
      .sort(
        (a, b) =>
          a.colour.localeCompare(b.colour) ||
          Number(a.size) - Number(b.size) ||
          a.price - b.price,
      ),
  );
}

export function planDesign(data, category, rows) {
  const matching = rows
    .filter((r) => designKey(r) === designKey({ ...data, category }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const saved = [],
    fresh = [],
    seen = new Set();
  for (const input of data.items) {
    const key = sizeKey(input);
    if (seen.has(key)) throw Error("Enter one count per colour and size.");
    seen.add(key);
    const row = matching.find((r) => variantKey(input) === variantKey(r));
    if (!row) {
      fresh.push(input);
      continue;
    }
    if (input.barcode?.trim() && input.barcode.trim() !== row.barcode)
      throw Error(
        "This size already has a stock entry. Edit its barcode in Inventory.",
      );
    saved.push({ ...input, id: row.id, cost: row.cost, sku: row.sku });
  }
  // A different MRP on an existing size must never overwrite that price.
  const target = matching.find(
    (r) =>
      !matching.some(
        (v) =>
          v.product === r.product &&
          fresh.some((i) => sizeKey(i) === sizeKey(v)),
      ),
  );
  const design = target
    ? {
        ...data,
        id: target.product,
        name: target.name,
        brand: target.brand,
        description: target.description,
        image: target.image,
        items: fresh,
      }
    : { ...data, items: fresh };
  return { design, received: [...saved, ...fresh] };
}

export function allocate(row, quantity) {
  let left = quantity;
  const lines = [];
  for (const part of row.parts || [row]) {
    const qty = Math.min(left, part.qty);
    if (qty > 0) lines.push({ id: part.id, qty, expected: part.qty });
    left -= qty;
    if (!left) break;
  }
  if (left) throw Error("Not enough stock. Refresh and check quantities.");
  return lines;
}
export function adjustment(row, qty) {
  if (qty > 0) {
    const first = row.parts?.[0] ?? row;
    return [{ id: first.id, expected: first.qty, qty }];
  }
  return allocate(row, -qty).map((part) => ({ ...part, qty: -part.qty }));
}
export function checkoutRows(cart) {
  return cart.flatMap((row) => {
    if (!row.parts || row.parts.length === 1) return [row];
    const units = Number(row.qty);
    if (!Number.isInteger(units) || units <= 0 || units > row.available)
      return [row];
    let discount = Math.round(row.discount * 100);
    return allocate(row, units).map(({ id, qty }) => {
      const cut = Math.min(discount, Math.round(row.price * 100) * qty);
      discount -= cut;
      return { ...row, id, qty, discount: cut / 100 };
    });
  });
}
