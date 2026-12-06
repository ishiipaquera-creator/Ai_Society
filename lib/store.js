const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { createClient } = require("@supabase/supabase-js");

const ROOT_DIR = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");

const PRODUCTS_FILE = path.join(DATA_DIR, "products.json");
const ORDERS_FILE = path.join(DATA_DIR, "orders.json");
const INVENTORY_FILE = path.join(DATA_DIR, "inventory.json");
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
const ADMIN_FILE = path.join(DATA_DIR, "admin.json");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const PROMOS_FILE = path.join(DATA_DIR, "promos.json");

const DEFAULT_SETTINGS = {
  depositPerItem: 500,
  lateFeePerDay: 200,
  bufferDays: 1,
  cancelFreeDays: 3,
  refundDays: 5,
  termsVersion: "2026-11-25"
};

const DEFAULT_PROMOS = [
  { code: "WELCOME15", type: "percent", value: 15, minSpend: 0, newCustomersOnly: true, label: "15% off for new customers (first order)", active: true },
  { code: "NEWUSER100", type: "fixed", value: 100, minSpend: 1000, newCustomersOnly: true, label: "₱100 off your first order (min. ₱1,000)", active: true },
  { code: "AISOCIETY10", type: "percent", value: 10, minSpend: 500, newCustomersOnly: false, label: "10% off orders ₱500 and up", active: true }
];

let cachedClient = null;
let cachedClientKey = null;

function getSupabaseConfig() {
  const url = String(process.env.SUPABASE_URL || "").trim();
  const serviceKey = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || ""
  ).trim();
  return { url, serviceKey, enabled: Boolean(url && serviceKey) };
}

function getSupabase() {
  const cfg = getSupabaseConfig();
  if (!cfg.enabled) return null;
  const cacheKey = `${cfg.url}|${cfg.serviceKey.slice(0, 12)}`;
  if (!cachedClient || cachedClientKey !== cacheKey) {
    cachedClient = createClient(cfg.url, cfg.serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    cachedClientKey = cacheKey;
  }
  return cachedClient;
}

function getStorageMode() {
  return getSupabaseConfig().enabled ? "supabase" : "json";
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    if (fallback !== undefined) return fallback;
    throw err;
  }
}

function writeJson(file, data) {
  try {
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
  } catch (err) {
    if (process.env.NETLIFY || err.code === "EROFS") {
      const e = new Error("Local JSON writes are unavailable in serverless mode. Configure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Netlify environment variables.");
      e.statusCode = 503;
      throw e;
    }
    throw err;
  }
}

function ensureNoError(error, context) {
  if (!error) return;
  const e = new Error(`Database error (${context}): ${error.message}`);
  e.statusCode = 500;
  throw e;
}

// ----- Row mappers (Postgres snake_case <-> API camelCase) -----
const mapProductFromDb = r => ({
  id: Number(r.id),
  name: r.name,
  category: r.category,
  price: Number(r.price),
  days: Number(r.days),
  img: r.img,
  desc: r.description || "",
  sizes: Array.isArray(r.sizes) ? r.sizes : ["XS", "S", "M", "L", "XL"],
  sizeChart: r.size_chart || null
});

const mapProductToDb = p => ({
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
});

const mapInventoryFromDb = r => ({
  productId: Number(r.product_id),
  sizes: r.sizes || {}
});

const mapOrderFromDb = r => ({
  orderNumber: r.order_number,
  customer: r.customer,
  items: r.items || [],
  eventDate: r.event_date || null,
  deliveryDate: r.delivery_date || null,
  notes: r.notes || "",
  paymentMethod: r.payment_method || "",
  subtotal: Number(r.subtotal ?? r.total ?? 0),
  discount: Number(r.discount || 0),
  promoCode: r.promo_code || null,
  total: Number(r.total || 0),
  deposit: Number(r.deposit || 0),
  amountDue: Number(r.amount_due ?? r.total ?? 0),
  depositStatus: r.deposit_status || "Awaiting payment",
  depositDeduction: Number(r.deposit_deduction || 0),
  depositNote: r.deposit_note || "",
  returnedDate: r.returned_date || null,
  lateDays: Number(r.late_days || 0),
  lateFee: Number(r.late_fee || 0),
  terms: r.terms || null,
  status: r.status || "Pending confirmation",
  history: Array.isArray(r.history) ? r.history : [{ status: r.status || "Pending confirmation", at: r.created_at }],
  createdAt: r.created_at
});

const mapOrderToDb = o => ({
  order_number: o.orderNumber,
  customer: o.customer,
  items: o.items,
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
});

const mapPromoFromDb = r => ({
  code: r.code,
  type: r.type,
  value: Number(r.value),
  minSpend: Number(r.min_spend || 0),
  newCustomersOnly: Boolean(r.new_customers_only),
  label: r.label || "",
  active: Boolean(r.active)
});

const mapSettingsFromDb = r => ({
  depositPerItem: Number(r.deposit_per_item),
  lateFeePerDay: Number(r.late_fee_per_day),
  bufferDays: Number(r.buffer_days),
  cancelFreeDays: Number(r.cancel_free_days),
  refundDays: Number(r.refund_days),
  termsVersion: r.terms_version || DEFAULT_SETTINGS.termsVersion
});

const mapSettingsToDb = s => ({
  id: "default",
  deposit_per_item: Number(s.depositPerItem),
  late_fee_per_day: Number(s.lateFeePerDay),
  buffer_days: Number(s.bufferDays),
  cancel_free_days: Number(s.cancelFreeDays),
  refund_days: Number(s.refundDays),
  terms_version: s.termsVersion || DEFAULT_SETTINGS.termsVersion,
  updated_at: new Date().toISOString()
});

// ===================== Products =====================
async function getProducts() {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.from("products").select("*").order("id", { ascending: true });
    ensureNoError(error, "getProducts");
    return (data || []).map(mapProductFromDb);
  }
  return readJson(PRODUCTS_FILE, []);
}

async function getProductById(id) {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.from("products").select("*").eq("id", id).maybeSingle();
    ensureNoError(error, "getProductById");
    return data ? mapProductFromDb(data) : null;
  }
  return readJson(PRODUCTS_FILE, []).find(p => Number(p.id) === Number(id)) || null;
}

async function createProduct(productData, initialStock) {
  const sb = getSupabase();
  if (sb) {
    const { data: maxRows, error: maxErr } = await sb
      .from("products")
      .select("id")
      .order("id", { ascending: false })
      .limit(1);
    ensureNoError(maxErr, "createProduct:nextId");
    const nextId = (maxRows && maxRows[0] ? Number(maxRows[0].id) : 0) + 1;
    const product = { ...productData, id: nextId };
    const { data, error } = await sb.from("products").insert(mapProductToDb(product)).select("*").single();
    ensureNoError(error, "createProduct:insert");
    const stockSizes = Object.fromEntries(product.sizes.map(s => [s, initialStock]));
    const { error: invErr } = await sb
      .from("inventory")
      .upsert({ product_id: nextId, sizes: stockSizes, updated_at: new Date().toISOString() });
    ensureNoError(invErr, "createProduct:inventory");
    return mapProductFromDb(data);
  }
  const products = readJson(PRODUCTS_FILE, []);
  const nextId = products.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1;
  const product = { ...productData, id: nextId };
  products.push(product);
  writeJson(PRODUCTS_FILE, products);

  const inventory = await getInventory();
  inventory.push({ productId: nextId, sizes: Object.fromEntries(product.sizes.map(s => [s, initialStock])) });
  writeJson(INVENTORY_FILE, inventory);
  return product;
}

async function updateProduct(id, updatedProduct, updatedInventorySizes) {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb
      .from("products")
      .update(mapProductToDb(updatedProduct))
      .eq("id", id)
      .select("*")
      .single();
    ensureNoError(error, "updateProduct");
    if (updatedInventorySizes) {
      const { error: invErr } = await sb
        .from("inventory")
        .upsert({ product_id: id, sizes: updatedInventorySizes, updated_at: new Date().toISOString() });
      ensureNoError(invErr, "updateProduct:inventory");
    }
    return mapProductFromDb(data);
  }
  const products = readJson(PRODUCTS_FILE, []);
  const idx = products.findIndex(p => Number(p.id) === Number(id));
  if (idx === -1) return null;
  products[idx] = updatedProduct;
  writeJson(PRODUCTS_FILE, products);

  if (updatedInventorySizes) {
    const inventory = await getInventory();
    const row = inventory.find(x => Number(x.productId) === Number(id));
    if (row) {
      row.sizes = updatedInventorySizes;
      writeJson(INVENTORY_FILE, inventory);
    }
  }
  return updatedProduct;
}

async function deleteProduct(id) {
  const sb = getSupabase();
  if (sb) {
    const existing = await getProductById(id);
    if (!existing) return null;
    const { error } = await sb.from("products").delete().eq("id", id);
    ensureNoError(error, "deleteProduct");
    return existing;
  }
  const products = readJson(PRODUCTS_FILE, []);
  const idx = products.findIndex(p => Number(p.id) === Number(id));
  if (idx === -1) return null;
  const [removed] = products.splice(idx, 1);
  writeJson(PRODUCTS_FILE, products);
  const inventory = (await getInventory()).filter(x => Number(x.productId) !== Number(id));
  writeJson(INVENTORY_FILE, inventory);
  return removed;
}

// ===================== Inventory =====================
async function getInventory() {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.from("inventory").select("*").order("product_id", { ascending: true });
    ensureNoError(error, "getInventory");
    return (data || []).map(mapInventoryFromDb);
  }
  try {
    return readJson(INVENTORY_FILE);
  } catch (e) {
    const ps = readJson(PRODUCTS_FILE, []);
    const data = ps.map(p => ({
      productId: p.id,
      sizes: Object.fromEntries((p.sizes || ["XS", "S", "M", "L", "XL"]).map(s => [s, 2]))
    }));
    try { writeJson(INVENTORY_FILE, data); } catch (_) {}
    return data;
  }
}

async function updateInventoryRow(productId, sizes) {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb
      .from("inventory")
      .upsert({ product_id: productId, sizes, updated_at: new Date().toISOString() })
      .select("*")
      .single();
    ensureNoError(error, "updateInventoryRow");
    return mapInventoryFromDb(data);
  }
  const all = await getInventory();
  const row = all.find(x => Number(x.productId) === Number(productId));
  if (!row) return null;
  row.sizes = sizes;
  writeJson(INVENTORY_FILE, all);
  return row;
}

// ===================== Orders =====================
async function getOrders() {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.from("orders").select("*").order("created_at", { ascending: true });
    ensureNoError(error, "getOrders");
    return (data || []).map(mapOrderFromDb);
  }
  return readJson(ORDERS_FILE, []);
}

async function getOrderByNumber(orderNumber) {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.from("orders").select("*").eq("order_number", orderNumber).maybeSingle();
    ensureNoError(error, "getOrderByNumber");
    return data ? mapOrderFromDb(data) : null;
  }
  return readJson(ORDERS_FILE, []).find(o => o.orderNumber === orderNumber) || null;
}

async function createOrder(order, updatedInventoryRows = []) {
  const sb = getSupabase();
  if (sb) {
    for (const row of updatedInventoryRows) {
      const { error: invErr } = await sb
        .from("inventory")
        .upsert({ product_id: row.productId, sizes: row.sizes, updated_at: new Date().toISOString() });
      ensureNoError(invErr, "createOrder:inventory");
    }
    const { data, error } = await sb.from("orders").insert(mapOrderToDb(order)).select("*").single();
    ensureNoError(error, "createOrder");
    return mapOrderFromDb(data);
  }
  if (updatedInventoryRows.length) {
    const allInv = await getInventory();
    for (const u of updatedInventoryRows) {
      const row = allInv.find(x => Number(x.productId) === Number(u.productId));
      if (row) row.sizes = u.sizes;
    }
    writeJson(INVENTORY_FILE, allInv);
  }
  const existing = readJson(ORDERS_FILE, []);
  existing.push(order);
  writeJson(ORDERS_FILE, existing);
  return order;
}

async function updateOrder(order) {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb
      .from("orders")
      .update(mapOrderToDb(order))
      .eq("order_number", order.orderNumber)
      .select("*")
      .single();
    ensureNoError(error, "updateOrder");
    return mapOrderFromDb(data);
  }
  const orders = readJson(ORDERS_FILE, []);
  const idx = orders.findIndex(o => o.orderNumber === order.orderNumber);
  if (idx === -1) return null;
  orders[idx] = order;
  writeJson(ORDERS_FILE, orders);
  return order;
}

// ===================== Promos =====================
async function getPromos() {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.from("promos").select("*").order("code", { ascending: true });
    ensureNoError(error, "getPromos");
    return data && data.length ? data.map(mapPromoFromDb) : DEFAULT_PROMOS;
  }
  try {
    return readJson(PROMOS_FILE);
  } catch (e) {
    try { writeJson(PROMOS_FILE, DEFAULT_PROMOS); } catch (_) {}
    return DEFAULT_PROMOS;
  }
}

// ===================== Settings =====================
async function getSettings() {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.from("settings").select("*").eq("id", "default").maybeSingle();
    ensureNoError(error, "getSettings");
    return data ? { ...DEFAULT_SETTINGS, ...mapSettingsFromDb(data) } : { ...DEFAULT_SETTINGS };
  }
  try {
    return { ...DEFAULT_SETTINGS, ...readJson(SETTINGS_FILE) };
  } catch (e) {
    return { ...DEFAULT_SETTINGS };
  }
}

async function saveSettings(next) {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.from("settings").upsert(mapSettingsToDb(next)).select("*").single();
    ensureNoError(error, "saveSettings");
    return mapSettingsFromDb(data);
  }
  writeJson(SETTINGS_FILE, next);
  return next;
}

// ===================== Admin account =====================
async function getAdminAccount() {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.from("admin_accounts").select("*").limit(1).maybeSingle();
    ensureNoError(error, "getAdminAccount");
    return data ? { username: data.username, salt: data.salt, hash: data.hash } : null;
  }
  try {
    if (!fs.existsSync(ADMIN_FILE)) return null;
    return readJson(ADMIN_FILE);
  } catch (e) {
    return null;
  }
}

async function saveAdminAccount(rec) {
  const sb = getSupabase();
  if (sb) {
    const { error } = await sb
      .from("admin_accounts")
      .upsert({
        username: rec.username,
        salt: rec.salt,
        hash: rec.hash,
        updated_at: new Date().toISOString()
      });
    ensureNoError(error, "saveAdminAccount");
    return rec;
  }
  writeJson(ADMIN_FILE, rec);
  return rec;
}

// ===================== Customer accounts & profiles =====================
const hashCustomerPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 64).toString("hex");

function mapCustomerFromDb(r) {
  return {
    id: r.id,
    name: r.full_name || "",
    username: r.username || "",
    email: (r.email || "").toLowerCase(),
    phone: r.phone || "",
    address: r.address || "",
    photo: r.avatar_url || null,
    createdAt: r.created_at || null,
    updatedAt: r.updated_at || null
  };
}

function publicCustomer(u) {
  if (!u) return null;
  return {
    id: u.id,
    name: u.name || "",
    username: u.username || "",
    email: (u.email || "").toLowerCase(),
    phone: u.phone || "",
    address: u.address || "",
    photo: u.photo || null,
    createdAt: u.createdAt || null,
    updatedAt: u.updatedAt || null
  };
}

async function getCustomerById(id) {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.from("customer_profiles").select("*").eq("id", id).maybeSingle();
    ensureNoError(error, "getCustomerById");
    return data ? mapCustomerFromDb(data) : null;
  }
  const list = readJson(USERS_FILE, []);
  const found = list.find(u => u.id === id);
  return publicCustomer(found);
}

async function findCustomerByLogin(identifier) {
  const clean = String(identifier || "").trim().toLowerCase();
  if (!clean) return null;
  const sb = getSupabase();
  if (sb) {
    const { data: byEmail, error: e1 } = await sb
      .from("customer_profiles")
      .select("*")
      .ilike("email", clean)
      .maybeSingle();
    ensureNoError(e1, "findCustomerByLogin:email");
    if (byEmail) return mapCustomerFromDb(byEmail);
    const { data: byUser, error: e2 } = await sb
      .from("customer_profiles")
      .select("*")
      .ilike("username", clean)
      .maybeSingle();
    ensureNoError(e2, "findCustomerByLogin:username");
    return byUser ? mapCustomerFromDb(byUser) : null;
  }
  const list = readJson(USERS_FILE, []);
  const found = list.find(
    u => (u.email || "").toLowerCase() === clean || (u.username || "").toLowerCase() === clean
  );
  return publicCustomer(found);
}

async function isCustomerEmailTaken(email, exceptId = null) {
  const clean = String(email || "").trim().toLowerCase();
  const sb = getSupabase();
  if (sb) {
    let q = sb.from("customer_profiles").select("id").ilike("email", clean);
    if (exceptId) q = q.neq("id", exceptId);
    const { data, error } = await q.limit(1);
    ensureNoError(error, "isCustomerEmailTaken");
    return Boolean(data && data.length);
  }
  return readJson(USERS_FILE, []).some(u => (u.email || "").toLowerCase() === clean && u.id !== exceptId);
}

async function isCustomerUsernameTaken(username, exceptId = null) {
  const clean = String(username || "").trim().toLowerCase();
  const sb = getSupabase();
  if (sb) {
    let q = sb.from("customer_profiles").select("id").ilike("username", clean);
    if (exceptId) q = q.neq("id", exceptId);
    const { data, error } = await q.limit(1);
    ensureNoError(error, "isCustomerUsernameTaken");
    return Boolean(data && data.length);
  }
  return readJson(USERS_FILE, []).some(u => (u.username || "").toLowerCase() === clean && u.id !== exceptId);
}

async function registerCustomer({ name, username, email, password }) {
  const cleanEmail = String(email).trim().toLowerCase();
  const cleanUsername = String(username).trim();
  const cleanName = String(name).trim();
  const sb = getSupabase();
  if (sb) {
    const { data: authData, error: authErr } = await sb.auth.admin.createUser({
      email: cleanEmail,
      password: String(password),
      email_confirm: true,
      user_metadata: { full_name: cleanName, username: cleanUsername }
    });
    if (authErr) {
      const msg = /already|registered|exists/i.test(authErr.message)
        ? "An account with this email already exists."
        : `Could not create account: ${authErr.message}`;
      const e = new Error(msg);
      e.statusCode = /already|registered|exists/i.test(authErr.message) ? 409 : 400;
      throw e;
    }
    const userId = authData.user.id;
    const now = new Date().toISOString();
    const { data: profile, error: profErr } = await sb
      .from("customer_profiles")
      .insert({
        id: userId,
        full_name: cleanName,
        username: cleanUsername,
        email: cleanEmail,
        phone: "",
        address: "",
        avatar_url: null,
        created_at: now,
        updated_at: now
      })
      .select("*")
      .single();
    if (profErr) {
      try { await sb.auth.admin.deleteUser(userId); } catch (_) {}
      ensureNoError(profErr, "registerCustomer:profile");
    }
    return mapCustomerFromDb(profile);
  }
  const list = readJson(USERS_FILE, []);
  const salt = crypto.randomBytes(16).toString("hex");
  const now = new Date().toISOString();
  const rec = {
    id: crypto.randomUUID(),
    name: cleanName,
    username: cleanUsername,
    email: cleanEmail,
    phone: "",
    address: "",
    photo: null,
    salt,
    hash: hashCustomerPw(password, salt),
    createdAt: now,
    updatedAt: now
  };
  list.push(rec);
  writeJson(USERS_FILE, list);
  return publicCustomer(rec);
}

async function verifyCustomerPassword(customer, password) {
  if (!customer || !customer.email) return false;
  const cfg = getSupabaseConfig();
  if (cfg.enabled) {
    // Use an isolated throwaway client so signInWithPassword never mutates the shared service-role client
    const authClient = createClient(cfg.url, cfg.serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    const { data, error } = await authClient.auth.signInWithPassword({
      email: customer.email,
      password: String(password)
    });
    return Boolean(!error && data && data.user && data.user.id === customer.id);
  }
  const list = readJson(USERS_FILE, []);
  const rec = list.find(u => u.id === customer.id);
  if (!rec || !rec.salt || !rec.hash) return false;
  const got = Buffer.from(hashCustomerPw(password, rec.salt), "hex");
  const want = Buffer.from(rec.hash, "hex");
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

async function updateCustomerProfile(id, { name, username, email, phone, address }) {
  const cleanEmail = String(email).trim().toLowerCase();
  const cleanUsername = String(username).trim();
  const cleanName = String(name).trim();
  const cleanPhone = String(phone || "").trim();
  const cleanAddress = String(address || "").trim();
  const sb = getSupabase();
  if (sb) {
    const current = await getCustomerById(id);
    if (!current) return null;
    const authUpdate = { user_metadata: { full_name: cleanName, username: cleanUsername } };
    if (cleanEmail !== current.email) {
      authUpdate.email = cleanEmail;
      authUpdate.email_confirm = true;
    }
    const { error: authErr } = await sb.auth.admin.updateUserById(id, authUpdate);
    if (authErr) {
      const e = new Error(authErr.message);
      e.statusCode = 400;
      throw e;
    }
    const { data, error } = await sb
      .from("customer_profiles")
      .update({
        full_name: cleanName,
        username: cleanUsername,
        email: cleanEmail,
        phone: cleanPhone,
        address: cleanAddress,
        updated_at: new Date().toISOString()
      })
      .eq("id", id)
      .select("*")
      .single();
    ensureNoError(error, "updateCustomerProfile");
    return mapCustomerFromDb(data);
  }
  const list = readJson(USERS_FILE, []);
  const rec = list.find(u => u.id === id);
  if (!rec) return null;
  Object.assign(rec, {
    name: cleanName,
    username: cleanUsername,
    email: cleanEmail,
    phone: cleanPhone,
    address: cleanAddress,
    updatedAt: new Date().toISOString()
  });
  writeJson(USERS_FILE, list);
  return publicCustomer(rec);
}

async function updateCustomerAvatar(id, photo) {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb
      .from("customer_profiles")
      .update({ avatar_url: photo || null, updated_at: new Date().toISOString() })
      .eq("id", id)
      .select("*")
      .single();
    ensureNoError(error, "updateCustomerAvatar");
    return mapCustomerFromDb(data);
  }
  const list = readJson(USERS_FILE, []);
  const rec = list.find(u => u.id === id);
  if (!rec) return null;
  rec.photo = photo || null;
  rec.updatedAt = new Date().toISOString();
  writeJson(USERS_FILE, list);
  return publicCustomer(rec);
}

async function updateCustomerPassword(id, newPassword) {
  const sb = getSupabase();
  if (sb) {
    const { error: authErr } = await sb.auth.admin.updateUserById(id, { password: String(newPassword) });
    if (authErr) {
      const e = new Error(authErr.message);
      e.statusCode = 400;
      throw e;
    }
    await sb.from("customer_profiles").update({ updated_at: new Date().toISOString() }).eq("id", id);
    return true;
  }
  const list = readJson(USERS_FILE, []);
  const rec = list.find(u => u.id === id);
  if (!rec) return false;
  const salt = crypto.randomBytes(16).toString("hex");
  rec.salt = salt;
  rec.hash = hashCustomerPw(newPassword, salt);
  rec.updatedAt = new Date().toISOString();
  writeJson(USERS_FILE, list);
  return true;
}

async function deleteCustomer(id) {
  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.auth.admin.deleteUser(id);
    ensureNoError(error, "deleteCustomer");
    return true;
  }
  const list = readJson(USERS_FILE, []);
  const next = list.filter(u => u.id !== id);
  writeJson(USERS_FILE, next);
  return true;
}

async function getOrdersByCustomerEmail(email) {
  const clean = String(email || "").trim().toLowerCase();
  if (!clean) return [];
  const all = await getOrders();
  return all
    .filter(o => o.customer && String(o.customer.email || "").trim().toLowerCase() === clean)
    .reverse();
}

// ===================== Product photo filenames =====================
async function listProductPhotos() {
  const files = new Set();
  try {
    const dir = path.join(PUBLIC_DIR, "images", "products");
    if (fs.existsSync(dir)) {
      for (const f of fs.readdirSync(dir)) {
        if (/\.(jpe?g|png|webp)$/i.test(f)) files.add(f);
      }
    }
  } catch (_) {}
  try {
    const products = await getProducts();
    for (const p of products) {
      const m = /^images\/products\/([^/]+\.(?:jpe?g|png|webp))$/i.exec(p.img || "");
      if (m) files.add(m[1]);
    }
  } catch (_) {}
  return [...files].sort();
}

module.exports = {
  ROOT_DIR,
  DATA_DIR,
  PUBLIC_DIR,
  DEFAULT_SETTINGS,
  DEFAULT_PROMOS,
  getSupabaseConfig,
  getStorageMode,
  getProducts,
  getProductById,
  createProduct,
  updateProduct,
  deleteProduct,
  getInventory,
  updateInventoryRow,
  getOrders,
  getOrderByNumber,
  getOrdersByCustomerEmail,
  createOrder,
  updateOrder,
  getPromos,
  getSettings,
  saveSettings,
  getAdminAccount,
  saveAdminAccount,
  getCustomerById,
  findCustomerByLogin,
  isCustomerEmailTaken,
  isCustomerUsernameTaken,
  registerCustomer,
  verifyCustomerPassword,
  updateCustomerProfile,
  updateCustomerAvatar,
  updateCustomerPassword,
  deleteCustomer,
  listProductPhotos
};
