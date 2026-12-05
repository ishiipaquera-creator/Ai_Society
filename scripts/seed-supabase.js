#!/usr/bin/env node
/**
 * One-time (and idempotent) seed script: imports data/*.json into Supabase Postgres.
 * Usage:
 *   1. Run supabase/schema.sql in your Supabase Dashboard SQL Editor.
 *   2. Put SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env (or your shell env).
 *   3. Run: npm run seed
 */
require("dotenv").config();

const fs = require("fs");
const path = require("path");
const { createClient } = require("@supabase/supabase-js");
const { DEFAULT_SETTINGS, DEFAULT_PROMOS } = require("../lib/store");

const DATA_DIR = path.resolve(__dirname, "..", "data");

function readJsonIfExists(filename, fallback) {
  const full = path.join(DATA_DIR, filename);
  if (!fs.existsSync(full)) return fallback;
  return JSON.parse(fs.readFileSync(full, "utf8"));
}

async function main() {
  const url = String(process.env.SUPABASE_URL || "").trim();
  const serviceKey = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || ""
  ).trim();

  if (!url || !serviceKey) {
    console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
    console.error("Copy .env.example to .env and fill in both values, then re-run: npm run seed");
    process.exit(1);
  }

  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  console.log(`Seeding Supabase Postgres at ${url} ...`);

  // 1. Products
  const products = readJsonIfExists("products.json", []);
  if (products.length) {
    const productRows = products.map(p => ({
      id: Number(p.id),
      name: p.name,
      category: p.category,
      price: Math.round(Number(p.price)),
      days: Number(p.days || 3),
      img: p.img,
      description: p.desc || "",
      sizes: p.sizes || ["XS", "S", "M", "L", "XL"],
      size_chart: p.sizeChart || null,
      updated_at: new Date().toISOString()
    }));
    const { error } = await supabase.from("products").upsert(productRows, { onConflict: "id" });
    if (error) throw new Error(`Failed seeding products: ${error.message}`);
    console.log(`  ✓ Seeded ${productRows.length} products`);
  }

  // 2. Inventory
  const inventory = readJsonIfExists("inventory.json", []);
  const inventoryRows = (inventory.length ? inventory : products.map(p => ({
    productId: p.id,
    sizes: Object.fromEntries((p.sizes || ["XS", "S", "M", "L", "XL"]).map(s => [s, 2]))
  }))).map(row => ({
    product_id: Number(row.productId),
    sizes: row.sizes || {},
    updated_at: new Date().toISOString()
  }));
  if (inventoryRows.length) {
    const { error } = await supabase.from("inventory").upsert(inventoryRows, { onConflict: "product_id" });
    if (error) throw new Error(`Failed seeding inventory: ${error.message}`);
    console.log(`  ✓ Seeded ${inventoryRows.length} inventory rows`);
  }

  // 3. Promos
  const promos = readJsonIfExists("promos.json", DEFAULT_PROMOS);
  if (promos.length) {
    const promoRows = promos.map(p => ({
      code: String(p.code).toUpperCase(),
      type: p.type,
      value: Number(p.value),
      min_spend: Number(p.minSpend || 0),
      new_customers_only: Boolean(p.newCustomersOnly),
      label: p.label || "",
      active: p.active !== false
    }));
    const { error } = await supabase.from("promos").upsert(promoRows, { onConflict: "code" });
    if (error) throw new Error(`Failed seeding promos: ${error.message}`);
    console.log(`  ✓ Seeded ${promoRows.length} promo codes`);
  }

  // 4. Settings
  const settings = { ...DEFAULT_SETTINGS, ...readJsonIfExists("settings.json", {}) };
  {
    const { error } = await supabase.from("settings").upsert({
      id: "default",
      deposit_per_item: Number(settings.depositPerItem),
      late_fee_per_day: Number(settings.lateFeePerDay),
      buffer_days: Number(settings.bufferDays),
      cancel_free_days: Number(settings.cancelFreeDays),
      refund_days: Number(settings.refundDays),
      terms_version: settings.termsVersion || DEFAULT_SETTINGS.termsVersion,
      updated_at: new Date().toISOString()
    }, { onConflict: "id" });
    if (error) throw new Error(`Failed seeding settings: ${error.message}`);
    console.log("  ✓ Seeded rental settings");
  }

  // 5. Existing orders (if any)
  const orders = readJsonIfExists("orders.json", []);
  if (orders.length) {
    const orderRows = orders.map(o => ({
      order_number: o.orderNumber,
      customer: o.customer,
      items: o.items || [],
      event_date: o.eventDate || null,
      delivery_date: o.deliveryDate || null,
      notes: o.notes || "",
      payment_method: o.paymentMethod || "",
      subtotal: Number(o.subtotal ?? o.total ?? 0),
      discount: Number(o.discount || 0),
      promo_code: o.promoCode || null,
      total: Number(o.total || 0),
      deposit: Number(o.deposit || 0),
      amount_due: Number(o.amountDue ?? o.total ?? 0),
      deposit_status: o.depositStatus || "Awaiting payment",
      deposit_deduction: Number(o.depositDeduction || 0),
      deposit_note: o.depositNote || "",
      returned_date: o.returnedDate || null,
      late_days: Number(o.lateDays || 0),
      late_fee: Number(o.lateFee || 0),
      terms: o.terms || null,
      status: o.status || "Pending confirmation",
      history: o.history || [{ status: o.status || "Pending confirmation", at: o.createdAt }],
      created_at: o.createdAt || new Date().toISOString(),
      updated_at: new Date().toISOString()
    }));
    const { error } = await supabase.from("orders").upsert(orderRows, { onConflict: "order_number" });
    if (error) throw new Error(`Failed seeding orders: ${error.message}`);
    console.log(`  ✓ Seeded ${orderRows.length} orders`);
  } else {
    console.log("  ✓ No existing orders in data/orders.json to seed");
  }

  console.log("\nDone! Your Supabase database is seeded and ready.");
}

main().catch(err => {
  console.error("\nSeed failed:", err.message);
  process.exit(1);
});
