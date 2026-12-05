require("dotenv").config();

const express = require("express");
const path = require("path");
const crypto = require("crypto");
const store = require("./lib/store");

const app = express();
const PORT = process.env.PORT || 3000;
const IS_NETLIFY = Boolean(process.env.NETLIFY || process.env.AWS_LAMBDA_FUNCTION_NAME);
const IS_PROD = process.env.NODE_ENV === "production" || IS_NETLIFY;

app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));

/* ===================== Security headers & optional CORS ===================== */
const ALLOWED_ORIGINS = String(process.env.ALLOWED_ORIGIN || "")
  .split(",")
  .map(s => s.trim())
  .filter(Boolean);

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");

  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.length > 0 && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
    if (req.method === "OPTIONS") return res.status(204).end();
  }
  next();
});

/* ===================== Stateless Administrator Auth (Serverless-Safe) =====================
   Uses HMAC-SHA256 signed HttpOnly cookies (AUTH_SECRET) with a password-hash fingerprint
   so sessions survive serverless cold starts AND immediately revoke across all devices
   whenever the administrator password changes. */
const SESSION_MS = 8 * 60 * 60 * 1000; // 8 hours
const DEV_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");
const attempts = new Map(); // Best-effort per-instance login throttling

let warnedMissingSecret = false;
function getAuthSecret() {
  const envSecret = String(process.env.AUTH_SECRET || "").trim();
  if (envSecret) return envSecret;
  if (IS_PROD) {
    const err = new Error("Server auth is not configured: set AUTH_SECRET in environment variables.");
    err.statusCode = 500;
    throw err;
  }
  if (!warnedMissingSecret) {
    warnedMissingSecret = true;
    console.warn("Warning: AUTH_SECRET is not set. Using an ephemeral local dev secret.");
  }
  return DEV_FALLBACK_SECRET;
}

const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 64).toString("hex");
const b64url = buf => Buffer.from(buf).toString("base64url");
const signHmac = (secret, data) => crypto.createHmac("sha256", secret).update(data).digest("base64url");
const passwordFingerprint = (secret, hash) => crypto.createHmac("sha256", secret).update("pvh:" + hash).digest("hex").slice(0, 16);

function passwordMatches(password, rec) {
  const got = Buffer.from(hashPw(password, rec.salt), "hex");
  const want = Buffer.from(rec.hash, "hex");
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

function makeAdminRecord(username, password) {
  const salt = crypto.randomBytes(16).toString("hex");
  return { username, salt, hash: hashPw(password, salt) };
}

function makeDeterministicEnvAdminRecord(username, password) {
  const salt = crypto.createHmac("sha256", getAuthSecret()).update("admin-salt:" + username.toLowerCase()).digest("hex").slice(0, 32);
  return { username, salt, hash: hashPw(password, salt) };
}

const DEFAULT_ADMIN_USERNAME = "ishiipaquera@gmail.com";

let printedLocalBanner = false;
async function resolveAdminRecord() {
  const configuredUser = String(process.env.ADMIN_USERNAME || "").trim();
  const envUser = configuredUser || DEFAULT_ADMIN_USERNAME;
  const envPass = String(process.env.ADMIN_PASSWORD || "");

  const existing = await store.getAdminAccount();
  if (existing && existing.username && existing.salt && existing.hash) {
    // If ADMIN_USERNAME was explicitly changed via env and differs from stored row, allow re-seeding with ADMIN_PASSWORD
    if (!configuredUser || existing.username.toLowerCase() === configuredUser.toLowerCase()) {
      return existing;
    }
    if (!envPass) {
      return { ...existing, username: configuredUser };
    }
  }

  if (envPass) {
    const rec = makeAdminRecord(envUser, envPass);
    try {
      await store.saveAdminAccount(rec);
      return rec;
    } catch (_) {
      // If running read-only without DB seeded yet, verify deterministically against env vars
      return makeDeterministicEnvAdminRecord(envUser, envPass);
    }
  }

  if (IS_PROD) return null;

  // Local development convenience only (never used in production / Netlify)
  const devPass = "Admin@12345";
  const rec = makeAdminRecord(envUser, devPass);
  await store.saveAdminAccount(rec);
  if (!printedLocalBanner) {
    printedLocalBanner = true;
    console.log("\n  ==============================================================");
    console.log("   LOCAL DEV ADMIN LOGIN (shown on first start)");
    console.log("     Email / Username: " + envUser);
    console.log("     Password: " + devPass);
    console.log("   Sign in at /admin-login.html or set ADMIN_PASSWORD in .env.");
    console.log("  ==============================================================\n");
  }
  return rec;
}

function parseCookies(req) {
  const out = {};
  String(req.headers.cookie || "").split(";").forEach(part => {
    const i = part.indexOf("=");
    if (i > 0) {
      try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
      catch (_) { out[part.slice(0, i).trim()] = part.slice(i + 1).trim(); }
    }
  });
  return out;
}

function createSessionToken(rec) {
  const secret = getAuthSecret();
  const now = Date.now();
  const payload = {
    sub: rec.username,
    pvh: passwordFingerprint(secret, rec.hash),
    iat: now,
    exp: now + SESSION_MS
  };
  const body = b64url(JSON.stringify(payload));
  const sig = signHmac(secret, body);
  return `${body}.${sig}`;
}

async function getAuthenticatedAdmin(req) {
  const token = parseCookies(req).ais_admin;
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;

  let secret;
  try { secret = getAuthSecret(); } catch (_) { return null; }

  const expectedSig = signHmac(secret, body);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  let payload;
  try { payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); }
  catch (_) { return null; }

  if (!payload || typeof payload.exp !== "number" || payload.exp < Date.now()) return null;

  const rec = await resolveAdminRecord();
  if (!rec) return null;
  const currentPvh = passwordFingerprint(secret, rec.hash);
  if (payload.sub !== rec.username || payload.pvh !== currentPvh) return null;
  return rec;
}

function isHttps(req) {
  return IS_NETLIFY || req.headers["x-forwarded-proto"] === "https" || Boolean(req.socket && req.socket.encrypted);
}

function cookieFor(req, token, maxAge) {
  const secure = isHttps(req) ? "; Secure" : "";
  return `ais_admin=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`;
}

function originAllowedForCsrf(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const reqHost = String(req.headers["x-forwarded-host"] || req.headers.host || "").toLowerCase();
    return Boolean(reqHost && originHost === reqHost);
  } catch (_) {
    return false;
  }
}

const wrapAsync = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const USER_SESSION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const USERNAME_RULE = /^[a-z0-9._]{3,20}$/i;
const EMAIL_RULE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function createUserSessionToken(user) {
  const secret = getAuthSecret();
  const now = Date.now();
  const payload = { uid: user.id, iat: now, exp: now + USER_SESSION_MS };
  const body = b64url(JSON.stringify(payload));
  const sig = signHmac(secret, "usr:" + body);
  return `${body}.${sig}`;
}

async function getAuthenticatedUser(req) {
  const token = parseCookies(req).ais_user;
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;

  let secret;
  try { secret = getAuthSecret(); } catch (_) { return null; }

  const expectedSig = signHmac(secret, "usr:" + body);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  let payload;
  try { payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); }
  catch (_) { return null; }

  if (!payload || !payload.uid || typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
  return store.getCustomerById(payload.uid);
}

function userCookieFor(req, token, maxAge) {
  const secure = isHttps(req) ? "; Secure" : "";
  return `ais_user=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`;
}

function isReservedAdminId(val) {
  const clean = String(val || "").trim().toLowerCase();
  const configured = String(process.env.ADMIN_USERNAME || DEFAULT_ADMIN_USERNAME).trim().toLowerCase();
  return clean === "admin" || clean === "administrator" || clean === configured || clean === DEFAULT_ADMIN_USERNAME.toLowerCase();
}

const adminOnly = fn => wrapAsync(async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && !originAllowedForCsrf(req)) {
    return res.status(403).json({ success: false, message: "Forbidden origin." });
  }
  const admin = await getAuthenticatedAdmin(req);
  if (!admin) return res.status(401).json({ success: false, message: "Please sign in as an administrator." });
  req.admin = admin;
  return fn(req, res, next);
});

const userOnly = fn => wrapAsync(async (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && !originAllowedForCsrf(req)) {
    return res.status(403).json({ success: false, message: "Forbidden origin." });
  }
  const user = await getAuthenticatedUser(req);
  if (!user) return res.status(401).json({ success: false, message: "Please sign in to your account." });
  req.user = user;
  return fn(req, res, next);
});

/* ===================== API Router =====================
   Mounted on both /api and /.netlify/functions/api so local dev and Netlify
   redirect (/api/* -> /.netlify/functions/api/:splat) both resolve cleanly. */
const api = express.Router();

api.get("/health", (req, res) => {
  res.json({
    success: true,
    message: "AI Society API is running.",
    storage: store.getStorageMode(),
    runtime: IS_NETLIFY ? "netlify-functions" : "node-express"
  });
});

// ----- Customer auth & account endpoints (Supabase Auth + customer_profiles) -----
api.post("/auth/register", wrapAsync(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const b = req.body || {};
  const name = String(b.name || "").trim();
  const username = String(b.username || "").trim();
  const email = String(b.email || "").trim().toLowerCase();
  const password = String(b.password || "");

  if (!name) return res.status(400).json({ success: false, message: "Enter your full name." });
  if (!USERNAME_RULE.test(username)) {
    return res.status(400).json({ success: false, message: "Username must be 3–20 characters: letters, numbers, dots or underscores." });
  }
  if (!EMAIL_RULE.test(email)) return res.status(400).json({ success: false, message: "Enter a valid email address." });
  if (password.length < 6) return res.status(400).json({ success: false, message: "Use at least 6 characters for your password." });
  if (isReservedAdminId(email) || isReservedAdminId(username)) {
    return res.status(400).json({ success: false, message: "That email or username is reserved." });
  }
  if (await store.isCustomerEmailTaken(email)) {
    return res.status(409).json({ success: false, message: "An account with this email already exists." });
  }
  if (await store.isCustomerUsernameTaken(username)) {
    return res.status(409).json({ success: false, message: "That username is taken. Try another one." });
  }

  const user = await store.registerCustomer({ name, username, email, password });
  const token = createUserSessionToken(user);
  res.setHeader("Set-Cookie", userCookieFor(req, token, Math.floor(USER_SESSION_MS / 1000)));
  res.status(201).json({ success: true, data: user });
}));

api.post("/auth/login", wrapAsync(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const b = req.body || {};
  const identifier = String(b.identifier || b.email || b.username || "").trim();
  const password = String(b.password || "");
  if (!identifier || !password) {
    return res.status(400).json({ success: false, message: "Enter your email/username and password." });
  }

  // Check if this is the store administrator first
  const adminRec = await resolveAdminRecord();
  if (adminRec && identifier.toLowerCase() === adminRec.username.toLowerCase()) {
    const ip = req.ip || (req.socket && req.socket.remoteAddress) || "?";
    const a = attempts.get(ip) || { count: 0, until: 0 };
    if (a.until > Date.now()) {
      return res.status(429).json({ success: false, message: "Too many attempts. Please wait 15 minutes and try again." });
    }
    if (passwordMatches(password, adminRec)) {
      attempts.delete(ip);
      const token = createSessionToken(adminRec);
      res.setHeader("Set-Cookie", cookieFor(req, token, Math.floor(SESSION_MS / 1000)));
      return res.json({ success: true, role: "admin", username: adminRec.username });
    }
    a.count += 1;
    if (a.count >= 5) { a.until = Date.now() + 15 * 60 * 1000; a.count = 0; }
    attempts.set(ip, a);
    return res.status(401).json({ success: false, message: "Email, username or password is incorrect." });
  }

  const user = await store.findCustomerByLogin(identifier);
  if (!user || !(await store.verifyCustomerPassword(user, password))) {
    return res.status(401).json({
      success: false,
      message: "Email, username or password is incorrect. Create an account first if you are new."
    });
  }

  const token = createUserSessionToken(user);
  res.setHeader("Set-Cookie", userCookieFor(req, token, Math.floor(USER_SESSION_MS / 1000)));
  res.json({ success: true, role: "customer", data: user });
}));

api.post("/auth/logout", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Set-Cookie", userCookieFor(req, "", 0));
  res.json({ success: true });
});

api.get("/auth/me", userOnly((req, res) => {
  res.json({ success: true, data: req.user });
}));

api.put("/account/profile", userOnly(async (req, res) => {
  const b = req.body || {};
  const name = String(b.name || "").trim();
  const username = String(b.username || "").trim();
  const email = String(b.email || "").trim().toLowerCase();
  const phone = String(b.phone || "").trim();
  const address = String(b.address || "").trim();

  if (!name) return res.status(400).json({ success: false, message: "Enter your full name." });
  if (!USERNAME_RULE.test(username)) {
    return res.status(400).json({ success: false, message: "Username must be 3–20 characters: letters, numbers, dots or underscores." });
  }
  if (!EMAIL_RULE.test(email)) return res.status(400).json({ success: false, message: "Enter a valid email address." });
  if (isReservedAdminId(email) || isReservedAdminId(username)) {
    return res.status(400).json({ success: false, message: "That email or username is reserved." });
  }
  if (email !== req.user.email && (await store.isCustomerEmailTaken(email, req.user.id))) {
    return res.status(409).json({ success: false, message: "Another account already uses this email." });
  }
  if (await store.isCustomerUsernameTaken(username, req.user.id)) {
    return res.status(409).json({ success: false, message: "That username is taken. Try another one." });
  }

  const updated = await store.updateCustomerProfile(req.user.id, { name, username, email, phone, address });
  res.json({ success: true, data: updated });
}));

api.put("/account/avatar", userOnly(async (req, res) => {
  const photo = req.body ? req.body.photo : null;
  if (photo !== null && photo !== "") {
    if (typeof photo !== "string" || !/^data:image\/(jpeg|png|webp);base64,/.test(photo)) {
      return res.status(400).json({ success: false, message: "Choose a valid JPG, PNG or WebP image." });
    }
    if (photo.length > 600000) {
      return res.status(400).json({ success: false, message: "Profile image is too large." });
    }
  }
  const updated = await store.updateCustomerAvatar(req.user.id, photo || null);
  res.json({ success: true, data: updated });
}));

api.post("/account/password", userOnly(async (req, res) => {
  const { current, next } = req.body || {};
  if (!(await store.verifyCustomerPassword(req.user, String(current || "")))) {
    return res.status(400).json({ success: false, message: "Your current password is not correct." });
  }
  if (typeof next !== "string" || next.length < 6) {
    return res.status(400).json({ success: false, message: "Use at least 6 characters for your new password." });
  }
  if (next === current) {
    return res.status(400).json({ success: false, message: "Choose a password that is different from your current one." });
  }
  await store.updateCustomerPassword(req.user.id, next);
  res.json({ success: true });
}));

api.get("/account/orders", userOnly(async (req, res) => {
  const list = await store.getOrdersByCustomerEmail(req.user.email);
  res.json({ success: true, data: list });
}));

// ----- Admin auth endpoints -----
api.post("/admin/login", wrapAsync(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const ip = req.ip || (req.socket && req.socket.remoteAddress) || "?";
  const a = attempts.get(ip) || { count: 0, until: 0 };
  if (a.until > Date.now()) {
    return res.status(429).json({ success: false, message: "Too many attempts. Please wait 15 minutes and try again." });
  }

  const rec = await resolveAdminRecord();
  if (!rec) {
    return res.status(503).json({
      success: false,
      message: "Administrator login is not configured. Set ADMIN_USERNAME, ADMIN_PASSWORD, and AUTH_SECRET in environment variables."
    });
  }

  const { username, password } = req.body || {};
  const passOk = passwordMatches(String(password || ""), rec);
  const ok = passOk && typeof username === "string" && username.trim().toLowerCase() === rec.username.toLowerCase();
  if (!ok) {
    a.count += 1;
    if (a.count >= 5) {
      a.until = Date.now() + 15 * 60 * 1000;
      a.count = 0;
    }
    attempts.set(ip, a);
    return res.status(401).json({ success: false, message: "Incorrect username or password." });
  }

  attempts.delete(ip);
  const token = createSessionToken(rec);
  res.setHeader("Set-Cookie", cookieFor(req, token, Math.floor(SESSION_MS / 1000)));
  res.json({ success: true, username: rec.username });
}));

api.post("/admin/logout", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Set-Cookie", cookieFor(req, "", 0));
  res.json({ success: true });
});

api.get("/admin/me", adminOnly((req, res) => {
  res.json({ success: true, username: req.admin.username });
}));

api.post("/admin/password", adminOnly(async (req, res) => {
  const { current, next } = req.body || {};
  const rec = req.admin;
  if (!passwordMatches(String(current || ""), rec)) {
    return res.status(400).json({ success: false, message: "Your current password is not correct." });
  }
  if (typeof next !== "string" || next.length < 10) {
    return res.status(400).json({ success: false, message: "Use at least 10 characters for the new password." });
  }
  const updated = makeAdminRecord(rec.username, next);
  await store.saveAdminAccount(updated);
  // Issue fresh stateless token for this browser; all older tokens on other devices automatically fail pvh verification
  const freshToken = createSessionToken(updated);
  res.setHeader("Set-Cookie", cookieFor(req, freshToken, Math.floor(SESSION_MS / 1000)));
  res.json({ success: true });
}));

// ----- Rental rules / settings -----
api.get("/settings", wrapAsync(async (req, res) => {
  res.json({ success: true, data: await store.getSettings() });
}));

api.put("/admin/settings", adminOnly(async (req, res) => {
  const b = req.body || {};
  const limits = {
    depositPerItem: [0, 100000],
    lateFeePerDay: [0, 100000],
    bufferDays: [0, 14],
    cancelFreeDays: [0, 60],
    refundDays: [1, 60]
  };
  const next = await store.getSettings();
  for (const [key, [lo, hi]] of Object.entries(limits)) {
    const v = Number(b[key]);
    if (!Number.isInteger(v) || v < lo || v > hi) {
      return res.status(400).json({ success: false, message: `Enter a whole number from ${lo} to ${hi} for ${key}.` });
    }
    next[key] = v;
  }
  next.termsVersion = new Date().toISOString().slice(0, 10);
  const saved = await store.saveSettings(next);
  res.json({ success: true, data: saved });
}));

// ----- Products -----
api.get("/products", wrapAsync(async (req, res) => {
  let products = await store.getProducts();
  if (req.query.category) {
    products = products.filter(p => p.category.toLowerCase() === String(req.query.category).toLowerCase());
  }
  res.json({ success: true, count: products.length, data: products });
}));

api.get("/products/:id", wrapAsync(async (req, res) => {
  const product = await store.getProductById(Number(req.params.id));
  if (!product) return res.status(404).json({ success: false, message: "Product not found." });
  res.json({ success: true, data: product });
}));

api.get("/photos", wrapAsync(async (req, res) => {
  res.json({ success: true, data: await store.listProductPhotos() });
}));

const DEFAULT_SIZE_CHART = {
  unit: "in",
  columns: ["Bust", "Waist", "Hips", "Length"],
  rows: {
    XS: [[30, 32], [23, 25], [33, 35], 54.0],
    S: [[32, 34], [25, 27], [35, 37], 54.5],
    M: [[34, 36], [27, 29], [37, 39], 55.0],
    L: [[36, 38], [29, 31], [39, 41], 55.5],
    XL: [[38, 40], [31, 33], [41, 43], 56.0]
  }
};
const VALID_SIZES = ["XS", "S", "M", "L", "XL"];

api.post("/admin/products", adminOnly(async (req, res) => {
  const b = req.body || {};
  const name = String(b.name || "").trim();
  const category = String(b.category || "").trim();
  const price = Number(b.price);
  const days = Number(b.days || 3);
  const desc = String(b.desc || "").trim();
  const img = String(b.img || "images/products/01-midnight-bloom.jpg").trim();
  const sizes = Array.isArray(b.sizes) && b.sizes.length
    ? b.sizes.map(s => String(s).toUpperCase()).filter(s => VALID_SIZES.includes(s))
    : [...VALID_SIZES];
  if (!name) return res.status(400).json({ success: false, message: "Product name is required." });
  if (!category) return res.status(400).json({ success: false, message: "Category is required." });
  if (!Number.isFinite(price) || price <= 0) return res.status(400).json({ success: false, message: "Enter a valid positive price." });
  if (!Number.isInteger(days) || days < 1 || days > 30) return res.status(400).json({ success: false, message: "Rental days must be between 1 and 30." });
  if (!sizes.length) return res.status(400).json({ success: false, message: "Select at least one size." });

  const defaultQty = Number.isInteger(Number(b.initialStock)) && Number(b.initialStock) >= 0 ? Number(b.initialStock) : 2;
  const created = await store.createProduct({
    name,
    category,
    price: Math.round(price),
    days,
    img,
    desc: desc || `${name} — curated ${category.toLowerCase()} piece.`,
    sizes,
    sizeChart: DEFAULT_SIZE_CHART
  }, defaultQty);
  res.status(201).json({ success: true, data: created });
}));

api.put("/admin/products/:id", adminOnly(async (req, res) => {
  const id = Number(req.params.id);
  const b = req.body || {};
  const product = await store.getProductById(id);
  if (!product) return res.status(404).json({ success: false, message: "Product not found." });

  if (b.name !== undefined) {
    const name = String(b.name).trim();
    if (!name) return res.status(400).json({ success: false, message: "Product name cannot be empty." });
    product.name = name;
  }
  if (b.category !== undefined) {
    const cat = String(b.category).trim();
    if (!cat) return res.status(400).json({ success: false, message: "Category cannot be empty." });
    product.category = cat;
  }
  if (b.price !== undefined) {
    const price = Number(b.price);
    if (!Number.isFinite(price) || price <= 0) return res.status(400).json({ success: false, message: "Enter a valid positive price." });
    product.price = Math.round(price);
  }
  if (b.days !== undefined) {
    const days = Number(b.days);
    if (!Number.isInteger(days) || days < 1 || days > 30) return res.status(400).json({ success: false, message: "Rental days must be between 1 and 30." });
    product.days = days;
  }
  if (b.desc !== undefined) product.desc = String(b.desc).trim();
  if (b.img !== undefined && String(b.img).trim()) product.img = String(b.img).trim();

  let updatedInventorySizes = null;
  if (Array.isArray(b.sizes) && b.sizes.length) {
    const sizes = b.sizes.map(s => String(s).toUpperCase()).filter(s => VALID_SIZES.includes(s));
    if (!sizes.length) return res.status(400).json({ success: false, message: "Select at least one valid size." });
    product.sizes = sizes;
    const inventory = await store.getInventory();
    const row = inventory.find(x => Number(x.productId) === id);
    if (row) {
      updatedInventorySizes = {};
      sizes.forEach(s => { updatedInventorySizes[s] = s in row.sizes ? row.sizes[s] : 2; });
    }
  }

  const saved = await store.updateProduct(id, product, updatedInventorySizes);
  res.json({ success: true, data: saved });
}));

api.delete("/admin/products/:id", adminOnly(async (req, res) => {
  const id = Number(req.params.id);
  const removed = await store.deleteProduct(id);
  if (!removed) return res.status(404).json({ success: false, message: "Product not found." });
  res.json({ success: true, data: removed });
}));

// ----- Promo codes -----
function evaluatePromo(promos, rawCode, email, subtotal, orders) {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code) return { valid: false, message: "Enter a promo code." };
  const promo = promos.find(p => p.active && p.code.toUpperCase() === code);
  if (!promo) return { valid: false, message: "Promo code not found or expired." };
  if (promo.newCustomersOnly) {
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!cleanEmail) return { valid: false, message: "Enter your email address first to verify new-customer eligibility." };
    const hasPrior = orders.some(o => o.status !== "Cancelled" && o.customer && String(o.customer.email || "").trim().toLowerCase() === cleanEmail);
    if (hasPrior) return { valid: false, message: "This promo code is for new customers' first order only." };
  }
  if (promo.minSpend && subtotal < promo.minSpend) {
    return { valid: false, message: `Minimum order of ₱${promo.minSpend.toLocaleString("en-PH")} required for ${promo.code}.` };
  }
  const rawDiscount = promo.type === "percent" ? Math.round(subtotal * (promo.value / 100)) : promo.value;
  const discount = Math.min(subtotal, Math.max(0, rawDiscount));
  return { valid: true, promo, code: promo.code, label: promo.label, discount };
}

api.post("/promos/validate", wrapAsync(async (req, res) => {
  const { code, email, subtotal } = req.body || {};
  const [promos, orders] = await Promise.all([store.getPromos(), store.getOrders()]);
  const check = evaluatePromo(promos, code, email, Number(subtotal) || 0, orders);
  if (!check.valid) return res.status(400).json({ success: false, message: check.message });
  res.json({
    success: true,
    data: { code: check.code, label: check.label, discount: check.discount, newCustomersOnly: Boolean(check.promo.newCustomersOnly) }
  });
}));

// ----- Inventory & availability -----
api.get("/inventory", adminOnly(async (req, res) => {
  res.json({ success: true, data: await store.getInventory() });
}));

api.put("/inventory/:id", adminOnly(async (req, res) => {
  const id = Number(req.params.id);
  const sizes = req.body && req.body.sizes;
  if (!sizes || typeof sizes !== "object") {
    return res.status(400).json({ success: false, message: "Size quantities are required." });
  }
  const all = await store.getInventory();
  const row = all.find(x => Number(x.productId) === id);
  if (!row) return res.status(404).json({ success: false, message: "Product inventory not found." });
  const nextSizes = { ...row.sizes };
  for (const [size, qty] of Object.entries(sizes)) {
    if (!(size in row.sizes) || !Number.isInteger(Number(qty)) || Number(qty) < 0) {
      return res.status(400).json({ success: false, message: "Enter valid non-negative stock quantities." });
    }
    nextSizes[size] = Number(qty);
  }
  const updated = await store.updateInventoryRow(id, nextSizes);
  res.json({ success: true, data: updated });
}));

const FREED = ["Cancelled", "Completed"];
const STILL_OUT = ["Out for delivery", "Rented"];
const DAY_MS = 86400000;
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v)) && !Number.isNaN(Date.parse(v + "T00:00:00Z"));
const dayNum = v => Math.floor(Date.parse(v + "T00:00:00Z") / DAY_MS);
const dayStr = n => new Date(n * DAY_MS).toISOString().slice(0, 10);
const todayStr = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10); // Philippine time (UTC+8)

function bookedOnDay(orders, productId, size, day, buffer) {
  let n = 0;
  for (const o of orders) {
    if (FREED.includes(o.status) || !o.deliveryDate || !o.eventDate || dayNum(o.deliveryDate) > day) continue;
    let end = dayNum(o.eventDate) + buffer;
    if (STILL_OUT.includes(o.status)) end = Math.max(end, dayNum(todayStr()));
    if (end < day) continue;
    for (const it of o.items || []) {
      if ((it.mode || "rent") === "rent" && Number(it.productId) === productId && it.size === size) n += it.quantity;
    }
  }
  return n;
}

const stockFor = (inventory, productId, size) => (inventory.find(x => Number(x.productId) === productId) || {}).sizes?.[size] ?? 0;

function availableForWindow(inventory, orders, productId, size, startDay, endDay, buffer) {
  let worst = 0;
  for (let d = startDay; d <= endDay; d++) worst = Math.max(worst, bookedOnDay(orders, productId, size, d, buffer));
  return Math.max(0, stockFor(inventory, productId, size) - worst);
}

api.post("/availability", wrapAsync(async (req, res) => {
  const { items, eventDate, deliveryDate } = req.body || {};
  if (!Array.isArray(items) || !items.length || !isDate(eventDate) || !isDate(deliveryDate) || deliveryDate > eventDate) {
    return res.status(400).json({ success: false, message: "Choose valid event and delivery dates and add items." });
  }
  const start = dayNum(deliveryDate), end = dayNum(eventDate);
  if (end - start > 120) {
    return res.status(400).json({ success: false, message: "Rental windows longer than 120 days need to be arranged with the store." });
  }
  const [settings, inventory, orders] = await Promise.all([store.getSettings(), store.getInventory(), store.getOrders()]);
  const buffer = settings.bufferDays;
  const results = items.map(it => {
    const productId = Number(it.productId), size = String(it.size || "M").toUpperCase();
    return {
      productId,
      size,
      requested: Number(it.quantity) || 1,
      available: availableForWindow(inventory, orders, productId, size, start, end + buffer, buffer)
    };
  });
  res.json({ success: true, available: results.every(x => x.available >= x.requested), data: results });
}));

api.get("/availability/calendar", wrapAsync(async (req, res) => {
  const productId = Number(req.query.productId);
  const size = String(req.query.size || "M").toUpperCase();
  const month = String(req.query.month || "");
  const product = await store.getProductById(productId);
  if (!product) return res.status(404).json({ success: false, message: "Product not found." });
  if (!(product.sizes || VALID_SIZES).includes(size)) return res.status(400).json({ success: false, message: "Choose a valid size." });
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ success: false, message: "Month must look like 2026-12." });

  const [settings, inventory, orders] = await Promise.all([store.getSettings(), store.getInventory(), store.getOrders()]);
  const buffer = settings.bufferDays;
  const stock = stockFor(inventory, productId, size);
  const first = dayNum(month + "-01");
  const [y, m] = month.split("-").map(Number);
  const last = dayNum(new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10));
  const days = {};
  for (let d = first; d <= last; d++) days[dayStr(d)] = Math.max(0, stock - bookedOnDay(orders, productId, size, d, buffer));
  res.json({ success: true, data: { productId, size, month, stock, bufferDays: buffer, days } });
}));

// ----- Orders -----
api.post("/orders", wrapAsync(async (req, res) => {
  const { customer, items, eventDate, deliveryDate, notes, agreedToTerms, paymentMethod, promoCode } = req.body || {};
  if (!customer || !customer.name || !customer.email || !customer.phone || !customer.address) {
    return res.status(400).json({ success: false, message: "Please provide complete customer details." });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, message: "Your cart is empty." });
  }
  const hasRentals = items.some(item => String(item.mode || "rent").toLowerCase() !== "buy");
  if (hasRentals) {
    if (!isDate(eventDate) || !isDate(deliveryDate)) {
      return res.status(400).json({ success: false, message: "Event and delivery dates are required for rental items." });
    }
    if (deliveryDate > eventDate) {
      return res.status(400).json({ success: false, message: "The delivery date must be on or before the event / return date." });
    }
    if (dayNum(deliveryDate) < dayNum(todayStr())) {
      return res.status(400).json({ success: false, message: "Choose a delivery date that is today or later." });
    }
    if (agreedToTerms !== true) {
      return res.status(400).json({ success: false, message: "Please read and agree to the rental terms to continue." });
    }
  }

  const [settings, products, inventory, existing, promos] = await Promise.all([
    store.getSettings(),
    store.getProducts(),
    store.getInventory(),
    store.getOrders(),
    store.getPromos()
  ]);

  const orderItems = [];
  for (const item of items) {
    const product = products.find(p => Number(p.id) === Number(item.productId));
    const quantity = Number(item.quantity);
    if (!product || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      return res.status(400).json({ success: false, message: "One or more cart items are invalid." });
    }
    const size = String(item.size || "M").toUpperCase();
    if (!(product.sizes || VALID_SIZES).includes(size)) {
      return res.status(400).json({ success: false, message: "Please choose a valid clothing size." });
    }
    const mode = String(item.mode || "rent").toLowerCase();
    if (!["rent", "buy"].includes(mode)) {
      return res.status(400).json({ success: false, message: "Choose whether each item is for rent or purchase." });
    }
    const unitPrice = product.price * (mode === "buy" ? 2 : 1);
    orderItems.push({
      productId: product.id,
      name: product.name,
      size,
      quantity,
      mode,
      unitPrice,
      rentalPrice: product.price,
      lineTotal: unitPrice * quantity
    });
  }

  const rentalItems = orderItems.filter(i => i.mode === "rent");
  const start = hasRentals ? dayNum(deliveryDate) : 0;
  const end = hasRentals ? dayNum(eventDate) + settings.bufferDays : -1;
  const wanted = {};
  for (const it of rentalItems) {
    const k = it.productId + "|" + it.size;
    wanted[k] = (wanted[k] || 0) + it.quantity;
  }
  for (const [k, qty] of Object.entries(wanted)) {
    const [pid, size] = k.split("|");
    if (availableForWindow(inventory, existing, Number(pid), size, start, end, settings.bufferDays) < qty) {
      const name = orderItems.find(i => i.productId === Number(pid)).name;
      return res.status(409).json({
        success: false,
        message: `${name} in size ${size} is not available for those dates. Please check the availability calendar.`
      });
    }
  }

  const purchases = orderItems.filter(i => i.mode === "buy");
  const updatedInventoryRows = [];
  for (const item of purchases) {
    const row = inventory.find(x => Number(x.productId) === item.productId);
    if (!row || Number(row.sizes[item.size] || 0) < item.quantity) {
      return res.status(409).json({
        success: false,
        message: `${item.name} in size ${item.size} does not have enough stock to purchase.`
      });
    }
  }
  for (const item of purchases) {
    const row = inventory.find(x => Number(x.productId) === item.productId);
    row.sizes[item.size] -= item.quantity;
    if (!updatedInventoryRows.some(r => r.productId === row.productId)) {
      updatedInventoryRows.push(row);
    }
  }

  const pieces = rentalItems.reduce((n, i) => n + i.quantity, 0);
  const subtotal = orderItems.reduce((sum, i) => sum + i.lineTotal, 0);
  let discount = 0, appliedPromo = null;
  if (promoCode && String(promoCode).trim()) {
    const check = evaluatePromo(promos, promoCode, customer.email, subtotal, existing);
    if (!check.valid) return res.status(400).json({ success: false, message: check.message });
    discount = check.discount;
    appliedPromo = check.code;
  }
  const total = Math.max(0, subtotal - discount);
  const deposit = settings.depositPerItem * pieces;
  const now = new Date().toISOString();
  const order = {
    orderNumber: "AIS-" + Date.now().toString().slice(-7),
    customer: {
      name: String(customer.name).trim(),
      email: String(customer.email).trim(),
      phone: String(customer.phone).trim(),
      address: String(customer.address).trim()
    },
    items: orderItems,
    eventDate: eventDate || null,
    deliveryDate: deliveryDate || null,
    notes: String(notes || "").trim().slice(0, 1000),
    paymentMethod: String(paymentMethod || "").slice(0, 40),
    subtotal,
    discount,
    promoCode: appliedPromo,
    total,
    deposit,
    amountDue: total + deposit,
    depositStatus: "Awaiting payment",
    terms: hasRentals ? { version: settings.termsVersion, agreedAt: now } : null,
    status: "Pending confirmation",
    createdAt: now,
    history: [{ status: "Pending confirmation", at: now }]
  };

  const saved = await store.createOrder(order, updatedInventoryRows);
  res.status(201).json({ success: true, message: "Rental request received.", data: saved });
}));

api.post("/track-order", wrapAsync(async (req, res) => {
  const number = String((req.body && req.body.orderNumber) || "").trim().toUpperCase();
  const email = String((req.body && req.body.email) || "").trim().toLowerCase();
  if (!number || !email) return res.status(400).json({ success: false, message: "Enter your order number and email." });
  const [orders, settings] = await Promise.all([store.getOrders(), store.getSettings()]);
  const o = orders.find(x => x.orderNumber.toUpperCase() === number && x.customer.email.toLowerCase() === email);
  if (!o) return res.status(404).json({ success: false, message: "No matching order found. Check your order number and email." });
  res.json({
    success: true,
    data: {
      orderNumber: o.orderNumber,
      status: o.status,
      eventDate: o.eventDate,
      deliveryDate: o.deliveryDate,
      items: o.items,
      subtotal: o.subtotal ?? o.total,
      discount: o.discount || 0,
      promoCode: o.promoCode || null,
      total: o.total,
      createdAt: o.createdAt,
      history: o.history || [{ status: "Pending confirmation", at: o.createdAt }],
      deposit: o.deposit || 0,
      depositStatus: o.depositStatus || null,
      depositDeduction: o.depositDeduction || 0,
      amountDue: o.amountDue ?? o.total,
      returnedDate: o.returnedDate || null,
      lateDays: o.lateDays || 0,
      lateFee: o.lateFee || 0,
      lateFeePerDay: settings.lateFeePerDay,
      today: todayStr()
    }
  });
}));

// ----- Administrator order management -----
api.get("/orders", adminOnly(async (req, res) => {
  const all = await store.getOrders();
  res.json({ success: true, count: all.length, data: all });
}));

api.patch("/orders/:number/status", adminOnly(async (req, res) => {
  const allowed = ["Pending confirmation", "Confirmed", "Preparing", "Out for delivery", "Rented", "Returned", "Completed", "Cancelled"];
  const status = String((req.body && req.body.status) || "");
  if (!allowed.includes(status)) return res.status(400).json({ success: false, message: "Invalid order status." });
  const order = await store.getOrderByNumber(req.params.number);
  if (!order) return res.status(404).json({ success: false, message: "Order not found." });
  if (status === "Returned") {
    const given = req.body.returnedDate;
    const returnedDate = given ? String(given) : todayStr();
    if (!isDate(returnedDate)) return res.status(400).json({ success: false, message: "Enter a valid return date." });
    const pieces = (order.items || []).reduce((n, i) => n + i.quantity, 0);
    const settings = await store.getSettings();
    order.returnedDate = returnedDate;
    order.lateDays = order.eventDate ? Math.max(0, dayNum(returnedDate) - dayNum(order.eventDate)) : 0;
    order.lateFee = order.lateDays * settings.lateFeePerDay * pieces;
  }
  if (order.status !== status) {
    order.history = order.history || [{ status: "Pending confirmation", at: order.createdAt }];
    order.history.push({ status, at: new Date().toISOString() });
  }
  order.status = status;
  const saved = await store.updateOrder(order);
  res.json({ success: true, data: saved });
}));

api.patch("/orders/:number/deposit", adminOnly(async (req, res) => {
  const allowed = ["Awaiting payment", "Held", "Refunded", "Partly refunded", "Kept"];
  const status = String((req.body && req.body.status) || "");
  const deduction = Number((req.body && req.body.deduction) || 0);
  if (!allowed.includes(status)) return res.status(400).json({ success: false, message: "Invalid deposit status." });
  const order = await store.getOrderByNumber(req.params.number);
  if (!order) return res.status(404).json({ success: false, message: "Order not found." });
  if (!Number.isFinite(deduction) || deduction < 0 || deduction > (order.deposit || 0)) {
    return res.status(400).json({ success: false, message: "The amount kept from the deposit must be between 0 and the deposit." });
  }
  order.depositStatus = status;
  order.depositDeduction = deduction;
  order.depositNote = String((req.body && req.body.note) || "").slice(0, 500);
  const saved = await store.updateOrder(order);
  res.json({ success: true, data: saved });
}));

api.use((req, res) => res.status(404).json({ success: false, message: "API endpoint not found." }));

// Mount API router at both /api and /.netlify/functions/api
app.use("/api", api);
app.use("/.netlify/functions/api", api);

/* ===================== Static Frontend (local dev via public/) =====================
   On Netlify, static files in public/ are served directly by Netlify's CDN.
   Locally, Express serves ONLY files inside public/ so server.js, data/, package.json,
   and .env can never be downloaded. */
const ADMIN_ASSETS = /^\/(admin-(?!login\.html$)[a-z0-9-]+\.html|js\/admin\.js)$/i;
app.use(wrapAsync(async (req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  let p;
  try { p = decodeURIComponent(req.path); }
  catch (e) { return res.status(400).json({ success: false, message: "Bad request." }); }
  if (p.includes("..") || p.includes("\\") || p.includes("//")) {
    return res.status(404).json({ success: false, message: "Not found." });
  }
  const isPublic = p === "/" || /^\/[a-z0-9-]+\.html$/i.test(p) || /^\/(css|js|images)\/[\w./-]+$/i.test(p);
  if (!isPublic) return res.status(404).json({ success: false, message: "Not found." });
  if (ADMIN_ASSETS.test(p)) {
    res.setHeader("Cache-Control", "no-store");
    if (!(await getAuthenticatedAdmin(req))) {
      if (p.endsWith(".js")) return res.status(404).json({ success: false, message: "Not found." });
      res.statusCode = 302;
      res.setHeader("Location", "/admin-login.html");
      return res.end();
    }
  }
  next();
}));

app.use(express.static(store.PUBLIC_DIR, { dotfiles: "ignore", index: false }));
app.get("/", (req, res) => res.sendFile(path.join(store.PUBLIC_DIR, "index.html")));

/* ===================== Centralized Error Handler ===================== */
app.use((err, req, res, next) => {
  console.error("[server error]", err.message);
  const status = Number(err.statusCode) || 500;
  res.status(status).json({
    success: false,
    message: status < 500 ? err.message : (IS_PROD ? "Internal server error." : err.message)
  });
});

if (require.main === module) {
  resolveAdminRecord()
    .catch(err => console.error("Admin bootstrap check failed:", err.message))
    .finally(() => {
      app.listen(PORT, () => {
        console.log(`AI Society website and API running at http://localhost:${PORT} (storage: ${store.getStorageMode()})`);
      });
    });
}

module.exports = app;
