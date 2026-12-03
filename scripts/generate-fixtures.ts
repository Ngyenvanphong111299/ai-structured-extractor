/**
 * Generates synthetic, fictional eval fixtures (no real people/companies).
 * Run once: npx tsx scripts/generate-fixtures.ts
 */
import fs from "fs";
import path from "path";

const ROOT = path.join(process.cwd(), "evals", "fixtures");

type Case = {
  id: string;
  schemaId: "order-email" | "invoice" | "product-row";
  difficulty: "easy" | "medium" | "hard";
  input: string;
  expected: Record<string, unknown>;
  notes?: string;
};

const cases: Case[] = [];

// ---------- Order emails (20) ----------
const customers = [
  { name: "Mira Chen", email: "mira.chen@northwind-demo.example" },
  { name: "Jonah Blake", email: "j.blake@harbor-goods-demo.example" },
  { name: "Asha Patel", email: "asha.p@lumen-retail-demo.example" },
  { name: "Theo Nguyen", email: "theo.n@cascade-shop-demo.example" },
  { name: "Elena Rossi", email: "elena.r@pine-market-demo.example" },
];

const orderProducts = [
  { sku: "SKU-WOOL-22", name: "Merino Crew Socks", price: 6.5 },
  { sku: "SKU-CAP-09", name: "Trail Cap Olive", price: 18 },
  { sku: "SKU-BAG-03", name: "Canvas Tote Navy", price: 24 },
  { sku: "SKU-MUG-12", name: "Stoneware Mug 12oz", price: 14.99 },
  { sku: "SKU-TEE-41", name: "Organic Tee White", price: 22 },
  { sku: "SKU-BOT-07", name: "Steel Bottle 750ml", price: 29.5 },
];

for (let i = 1; i <= 20; i++) {
  const cust = customers[i % customers.length];
  const p1 = orderProducts[i % orderProducts.length];
  const p2 = orderProducts[(i + 2) % orderProducts.length];
  const orderId = `PO-${10000 + i}`;
  const qty1 = 2 + (i % 5);
  const qty2 = 1 + (i % 3);
  const month = ((i % 12) + 1).toString().padStart(2, "0");
  const day = ((i % 27) + 1).toString().padStart(2, "0");
  const iso = `2024-${month}-${day}`;
  const usDate = `${month}/${day}/2024`;

  let input: string;
  let difficulty: Case["difficulty"] = "easy";

  if (i <= 8) {
    difficulty = "easy";
    input = `Subject: ${orderId}

Customer: ${cust.name} <${cust.email}>
Order date: ${iso}
Ship to: ${100 + i} Demo Street, Suite ${i}, Portland, OR 9720${i % 10}
Currency: USD

- ${p1.sku} | ${p1.name} | qty ${qty1} | $${p1.price.toFixed(2)}
- ${p2.sku} | ${p2.name} | qty ${qty2} | $${p2.price.toFixed(2)}

Notes: Please confirm stock.
`;
  } else if (i <= 14) {
    difficulty = "medium";
    input = `Hi team,

From: ${cust.name}
Email: ${cust.email}
PO number ${orderId}
Dated ${usDate}
Deliver to ${200 + i} Harbor Rd, Seattle WA

Items:
* ${p1.sku} ${p1.name} x${qty1} @ ${p1.price}
* ${p2.sku} ${p2.name} x${qty2} @ ${p2.price}

USD please. Notes: leave at front desk.
`;
  } else {
    difficulty = "hard";
    // Intentionally messy: euro date style day-first when day>12 impossible... use clear day>12
    const messyDate = day > "12" ? `${day}/${month}/2024` : `March ${Number(day)}, 2024`;
    input = `fwd: reorder??

hey can you process ${orderId} for ${cust.name} (${cust.email})
ordered on ${messyDate} ship -> ${300 + i} Pine Ave #${i} Austin TX 7870${i % 10}

${p1.sku} ${p1.name} qty:${qty1} price ${p1.price} dollars
and also ${p2.sku} / ${p2.name} quantity ${qty2}

thx
`;
  }

  cases.push({
    id: `order-email-${String(i).padStart(2, "0")}`,
    schemaId: "order-email",
    difficulty,
    input,
    expected: {
      orderId,
      orderDate: iso,
      customerName: cust.name,
      customerEmail: cust.email,
      currency: "USD",
      lineItems: [
        { sku: p1.sku, name: p1.name, quantity: qty1, unitPrice: p1.price },
        { sku: p2.sku, name: p2.name, quantity: qty2, unitPrice: p2.price },
      ],
    },
  });
}

// ---------- Invoices (20) ----------
const vendors = [
  { name: "Cedar Supply Co.", email: "billing@cedar-supply-demo.example" },
  { name: "Lumen Packaging LLC", email: "ar@lumen-pack-demo.example" },
  { name: "North Peak Materials", email: "invoices@northpeak-demo.example" },
  { name: "Riverbend Labels Inc.", email: "accounts@riverbend-demo.example" },
];

for (let i = 1; i <= 20; i++) {
  const vendor = vendors[i % vendors.length];
  const inv = `INV-${7000 + i}`;
  const month = ((i % 12) + 1).toString().padStart(2, "0");
  const day = ((i % 27) + 1).toString().padStart(2, "0");
  const iso = `2024-${month}-${day}`;
  const dueIso = `2024-${month}-${String(Math.min(28, Number(day) + 14)).padStart(2, "0")}`;
  const q1 = 1 + (i % 4);
  const q2 = 2 + (i % 3);
  const p1 = 10 + i;
  const p2 = 5.5 + (i % 7);
  const a1 = +(q1 * p1).toFixed(2);
  const a2 = +(q2 * p2).toFixed(2);
  const subtotal = +(a1 + a2).toFixed(2);
  const tax = +((subtotal * 0.08).toFixed(2));
  const total = +(subtotal + tax).toFixed(2);
  const desc1 = i % 2 === 0 ? "Warehouse labels" : "Corrugated mailers";
  const desc2 = i % 2 === 0 ? "Packing tape (case)" : "Void fill bags";

  let difficulty: Case["difficulty"] = "easy";
  let input: string;

  if (i <= 8) {
    difficulty = "easy";
    input = `INVOICE ${inv}
From: ${vendor.name}
Vendor email: ${vendor.email}
Bill to: Harbor Goods LLC
Invoice date: ${iso}
Due date: ${dueIso}
Currency: USD

Description | Qty | Unit | Amount
${desc1} | ${q1} | ${p1.toFixed(2)} | ${a1.toFixed(2)}
${desc2} | ${q2} | ${p2.toFixed(2)} | ${a2.toFixed(2)}

Subtotal: $${subtotal.toFixed(2)}
Tax: $${tax.toFixed(2)}
Total due: $${total.toFixed(2)}
`;
  } else if (i <= 14) {
    difficulty = "medium";
    // Wrong line amount on purpose — post-process should recompute
    const wrongAmount = +(a1 + 1.11).toFixed(2);
    input = `Invoice No. ${inv}
Vendor: ${vendor.name} (${vendor.email})
Issued: ${month}/${day}/2024
Payment due: ${dueIso}
Bill to Harbor Goods LLC
USD

- ${desc1} x${q1} @ ${p1.toFixed(2)} = ${wrongAmount.toFixed(2)}
- ${desc2} x${q2} @ ${p2.toFixed(2)} = ${a2.toFixed(2)}

Sub-total ${subtotal.toFixed(2)}
VAT ${tax.toFixed(2)}
Grand total ${total.toFixed(2)}
`;
  } else {
    difficulty = "hard";
    // Keep prose date aligned with expected ISO (same month/day as `iso`)
    const monthNames = [
      "January",
      "February",
      "March",
      "April",
      "May",
      "June",
      "July",
      "August",
      "September",
      "October",
      "November",
      "December",
    ];
    const proseDate = `${monthNames[Number(month) - 1]} ${Number(day)}, 2024`;
    input = `${vendor.name}
INV# ${inv} dated ${proseDate} due ${dueIso}
mailto:${vendor.email}
customer Harbor Goods LLC
currency $

${desc1}\t${q1}\t$${p1}\t$${a1}
${desc2}\t${q2}\t$${p2}\t$${a2}

tax ${tax}
amount due ${total}
`;
  }

  cases.push({
    id: `invoice-${String(i).padStart(2, "0")}`,
    schemaId: "invoice",
    difficulty,
    input,
    expected: {
      invoiceNumber: inv,
      invoiceDate: iso,
      dueDate: dueIso,
      vendorName: vendor.name,
      vendorEmail: vendor.email,
      billTo: "Harbor Goods LLC",
      currency: "USD",
      lineItems: [
        { description: desc1, quantity: q1, unitPrice: p1, amount: a1 },
        { description: desc2, quantity: q2, unitPrice: p2, amount: a2 },
      ],
      subtotal,
      tax,
      total,
    },
    notes:
      i > 8 && i <= 14
        ? "Input has intentional wrong line amount; post-process should recompute."
        : undefined,
  });
}

// ---------- Product rows (20) ----------
const products = [
  { sku: "SKU-MUG-12", title: "Stoneware Mug 12oz", brand: "Harborware", category: "Kitchen" },
  { sku: "SKU-LMP-03", title: "Desk Lamp Brass", brand: "Lumen Home", category: "Lighting" },
  { sku: "SKU-NTB-18", title: "Notebook Softcover A5", brand: "Pine Press", category: "Stationery" },
  { sku: "SKU-CND-05", title: "Soy Candle Cedar", brand: "Northwick", category: "Home" },
  { sku: "SKU-BAG-03", title: "Canvas Tote Navy", brand: "Trailform", category: "Bags" },
];

for (let i = 1; i <= 20; i++) {
  const p = products[i % products.length];
  const price = +(9.99 + i * 1.5).toFixed(2);
  const stock = 20 + i * 3;
  const currency = i % 5 === 0 ? "EUR" : "USD";
  const tags = i % 2 === 0 ? ["bestseller", "gift"] : ["new"];
  const active = i % 4 !== 0;

  let difficulty: Case["difficulty"] = "easy";
  let input: string;

  if (i <= 8) {
    difficulty = "easy";
    input = `sku,title,price,currency,stock,category,brand,tags,active
${p.sku},${p.title},${price.toFixed(2)},${currency},${stock},${p.category},${p.brand},"${tags.join(";")}",${active}
`;
  } else if (i <= 14) {
    difficulty = "medium";
    input = `SKU,Product Name,Unit Price,CCY,On Hand,Category,Brand,Keywords,Status
${p.sku},"${p.title}","$${price.toFixed(2)}",${currency === "USD" ? "$" : currency},${stock},${p.category},${p.brand},"${tags.join(",")}",${active ? "yes" : "no"}
`;
  } else {
    difficulty = "hard";
    input = `sku: ${p.sku}
title: ${p.title}
price: ${currency === "USD" ? "$" : ""}${price.toFixed(2)} ${currency}
stock: ${stock}
category: ${p.category}
brand: ${p.brand}
tags: ${tags.join(" | ")}
active: ${active ? "active" : "false"}
`;
  }

  cases.push({
    id: `product-row-${String(i).padStart(2, "0")}`,
    schemaId: "product-row",
    difficulty,
    input,
    expected: {
      sku: p.sku,
      title: p.title,
      price,
      currency,
      stock,
      category: p.category,
      brand: p.brand,
      tags,
      active,
    },
  });
}

// Write files
for (const c of cases) {
  const dir = path.join(ROOT, c.schemaId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `${c.id}.json`),
    JSON.stringify(c, null, 2) + "\n",
  );
}

console.log(`Wrote ${cases.length} fixtures to evals/fixtures/`);
