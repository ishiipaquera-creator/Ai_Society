/* Rental availability calendar. Reads GET /api/availability/calendar (per-day pieces left). */
(() => {
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = n => String(n).padStart(2, "0");
  const ymd = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;                 // m is 0-based
  const toDate = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const todayStr = (() => { const t = new Date(); return ymd(t.getFullYear(), t.getMonth(), t.getDate()); })();
  const monthKey = s => s.slice(0, 7);
  const longDate = s => toDate(s).toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric" });
  const dayCount = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000) + 1;
  const MAX_MONTHS_AHEAD = 11;

  const st = { product: null, size: null, month: todayStr.slice(0, 7), start: null, end: null, verdict: null, added: false };
  const cache = new Map();            // "id|size|YYYY-MM" -> {stock, days}
  let unreachable = false;

  async function loadMonth(id, size, month) {
    const key = `${id}|${size}|${month}`;
    if (cache.has(key)) return cache.get(key);
    const r = await fetch(`/api/availability/calendar?productId=${id}&size=${encodeURIComponent(size)}&month=${month}`);
    const d = await r.json();
    if (!r.ok || !d.success) throw new Error(d.message || "Could not load availability.");
    cache.set(key, d.data);
    return d.data;
  }
  const monthsBetween = (a, b) => { const out = []; let [y, m] = monthKey(a).split("-").map(Number); const [ey, em] = monthKey(b).split("-").map(Number); while (y < ey || (y === ey && m <= em)) { out.push(`${y}-${pad(m)}`); m++; if (m > 12) { m = 1; y++; } } return out; };

  // ---------- Controls ----------
  function fillProducts(products) {
    const groups = {};
    products.forEach(p => (groups[p.category] ||= []).push(p));
    $("#availProduct").innerHTML = Object.entries(groups).map(([cat, list]) => `<optgroup label="${esc(cat)}">${list.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</optgroup>`).join("");
  }
  function fillSizes() {
    const sizes = st.product.sizes || ["XS", "S", "M", "L", "XL"];
    if (!sizes.includes(st.size)) st.size = sizes.includes("M") ? "M" : sizes[0];
    $("#availSizes").innerHTML = sizes.map(s => `<button type="button" data-size="${s}" aria-pressed="${s === st.size}">${s}</button>`).join("");
  }
  function resetSelection() { st.start = st.end = st.verdict = null; st.added = false; }

  // ---------- Calendar ----------
  async function renderCalendar() {
    const [y, m] = st.month.split("-").map(Number);
    $("#calTitle").textContent = new Date(y, m - 1, 1).toLocaleDateString("en-PH", { month: "long", year: "numeric" });
    $("#calPrev").disabled = st.month <= todayStr.slice(0, 7);
    const limit = new Date(); limit.setMonth(limit.getMonth() + MAX_MONTHS_AHEAD);
    $("#calNext").disabled = st.month >= ymd(limit.getFullYear(), limit.getMonth(), 1).slice(0, 7);
    const grid = $("#calGrid"), msg = $("#calMessage");
    grid.setAttribute("aria-busy", "true");
    let data = null;
    try { data = await loadMonth(st.product.id, st.size, st.month); unreachable = false; const bn = $("#bufferNote"); if (bn && data.bufferDays) bn.innerHTML = `After each rental the dress needs ${data.bufferDays} ${data.bufferDays === 1 ? "day" : "days"} for cleaning, so those days show as booked. <a class="underlink" href="rental-terms.html">Rental terms</a>`; msg.textContent = data.stock === 0 ? `Size ${st.size} is not stocked right now. Try another size.` : ""; }
    catch (e) { unreachable = true; msg.textContent = e.message === "Failed to fetch" ? "Could not reach the store server. Start it with npm start, then reload this page." : e.message; }
    const first = new Date(y, m - 1, 1).getDay(), total = new Date(y, m, 0).getDate();
    let html = "";
    for (let i = 0; i < first; i++) html += `<span class="cal-blank"></span>`;
    for (let d = 1; d <= total; d++) {
      const ds = ymd(y, m - 1, d), left = data ? data.days[ds] : null;
      const past = ds < todayStr, booked = data && left === 0, limited = data && left > 0 && left < data.stock;
      const cls = ["cal-day", past ? "is-past" : booked ? "is-booked" : limited ? "is-limited" : data ? "is-open" : "",
        ds === st.start ? "is-start" : "", ds === st.end ? "is-end" : "", st.start && st.end && ds > st.start && ds < st.end ? "is-between" : ""].filter(Boolean).join(" ");
      const label = `${toDate(ds).toLocaleDateString("en-PH", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}, ${past ? "past" : !data ? "unknown" : booked ? "booked" : left + " available"}`;
      html += `<button type="button" class="${cls}" data-date="${ds}" aria-label="${esc(label)}" aria-pressed="${ds === st.start || ds === st.end}" ${past || booked || !data ? "disabled" : ""}><span>${d}</span>${limited && !past ? `<small>${left} left</small>` : ""}</button>`;
    }
    grid.innerHTML = html; grid.setAttribute("aria-busy", "false");
  }

  // ---------- Summary ----------
  function renderSummary() {
    const p = st.product, host = $("#availSummary");
    const head = `<h3>${esc(p.name)}</h3><p class="muted small">${esc(p.category)} · Size ${esc(st.size)} · ₱${Number(p.price).toLocaleString("en-PH")} per ${p.days}-day rental</p>`;
    if (!st.start) { host.innerHTML = head + `<p>Pick the day you want it delivered or start renting.</p>`; return; }
    if (!st.end) { host.innerHTML = head + `<div class="avail-dates"><strong>${longDate(st.start)}</strong><span>Now pick your event or return date.</span></div><button type="button" class="underlink linklike" id="clearDates">Clear dates</button>`; return; }
    const n = dayCount(st.start, st.end), v = st.verdict;
    let status = `<p class="avail-status checking">Checking these dates…</p>`;
    if (v) status = v.ok ? `<p class="avail-status ok">Available for all ${n} ${n === 1 ? "day" : "days"}${v.left <= 2 ? ` (${v.left} ${v.left === 1 ? "piece" : "pieces"} left in this size)` : ""}.${v.buffer ? ` Includes ${v.buffer} cleaning ${v.buffer === 1 ? "day" : "days"} after your return date.` : ""}</p>` : `<p class="avail-status no">${esc(v.reason)}</p>`;
    const extra = n > p.days ? `<p class="fine-print">Priced for ${p.days} days. The store will confirm the cost of the extra ${n - p.days} ${n - p.days === 1 ? "day" : "days"}.</p>` : "";
    host.innerHTML = head + `<div class="avail-dates"><strong>${longDate(st.start)} – ${longDate(st.end)}</strong><span>${n} ${n === 1 ? "day" : "days"}</span></div>${status}${extra}`
      + (st.added ? `<a class="btn btn-dark full" href="checkout.html">Continue to checkout →</a><p class="center"><a class="underlink" href="collection.html">Keep browsing</a></p>`
        : `<button type="button" class="btn btn-dark full" id="addWithDates" ${v && v.ok ? "" : "disabled"}>Add to bag with these dates</button><button type="button" class="underlink linklike" id="clearDates">Clear dates</button>`);
  }

  const addDays = (ds, n) => { const d = toDate(ds); d.setDate(d.getDate() + n); return ymd(d.getFullYear(), d.getMonth(), d.getDate()); };
  async function verifyRange() {
    st.verdict = null; renderSummary();
    const { start, end } = st, key = `${st.product.id}|${st.size}`;
    if (dayCount(start, end) > 120) { st.verdict = { ok: false, reason: "Rentals longer than 120 days need to be arranged with the store." }; renderSummary(); return; }
    try {
      // The dress also needs its cleaning days after the return date, so those must be free too.
      const first = await loadMonth(st.product.id, st.size, monthKey(start)), buffer = first.bufferDays || 0, last = addDays(end, buffer);
      const months = await Promise.all(monthsBetween(start, last).map(m => loadMonth(st.product.id, st.size, m)));
      if (key !== `${st.product.id}|${st.size}` || start !== st.start || end !== st.end) return;   // selection changed meanwhile
      const days = Object.assign({}, ...months.map(m => m.days));
      let left = Infinity, blocked = null;
      for (let ds = start; ds <= last; ds = addDays(ds, 1)) {
        const n = days[ds] ?? 0;
        if (n < 1 && !blocked) blocked = ds;
        if (ds <= end) left = Math.min(left, n);
      }
      if (!blocked) st.verdict = { ok: true, left, buffer };
      else if (blocked <= end) st.verdict = { ok: false, reason: `Not available on ${longDate(blocked)}. Choose different dates or another size.` };
      else st.verdict = { ok: false, reason: `Another rental starts on ${longDate(blocked)}, and the dress needs ${buffer} cleaning ${buffer === 1 ? "day" : "days"} after your return date. Choose an earlier return date or other dates.` };
    } catch (e) { st.verdict = { ok: false, reason: e.message === "Failed to fetch" ? "Could not reach the store server." : e.message }; }
    renderSummary();
  }

  // ---------- Events ----------
  function pick(ds) {
    st.added = false;
    if (!st.start || st.end || ds < st.start) { st.start = ds; st.end = st.verdict = null; renderSummary(); renderCalendar(); return; }
    st.end = ds; renderCalendar(); verifyRange();
  }
  function refresh() { renderCalendar(); renderSummary(); }

  function init() {
    const products = window.products || [];
    if (!products.length) { $("#calMessage").textContent = "The catalog could not be loaded."; return; }
    fillProducts(products);
    const q = new URLSearchParams(location.search), want = products.find(p => p.id === Number(q.get("product"))) || products[0];
    st.product = want; st.size = (q.get("size") || "M").toUpperCase();
    $("#availProduct").value = want.id; fillSizes(); refresh();

    $("#availProduct").addEventListener("change", e => { st.product = products.find(p => p.id === Number(e.target.value)); resetSelection(); fillSizes(); refresh(); });
    $("#availSizes").addEventListener("click", e => { const b = e.target.closest("[data-size]"); if (!b) return; st.size = b.dataset.size; resetSelection(); fillSizes(); refresh(); });
    $("#calPrev").addEventListener("click", () => { const [y, m] = st.month.split("-").map(Number); st.month = ymd(y, m - 2, 1).slice(0, 7); renderCalendar(); });
    $("#calNext").addEventListener("click", () => { const [y, m] = st.month.split("-").map(Number); st.month = ymd(y, m, 1).slice(0, 7); renderCalendar(); });
    $("#calGrid").addEventListener("click", e => { const b = e.target.closest("[data-date]"); if (b && !unreachable) pick(b.dataset.date); });
    $("#availSummary").addEventListener("click", e => {
      if (e.target.id === "clearDates") { resetSelection(); refresh(); }
      if (e.target.id === "addWithDates" && st.verdict?.ok) {
        if (window.AISocietyUsers && window.AISocietyUsers.current()) { window.AISocietyUsers.setData("RentalDates", { start: st.start, end: st.end }); } else { localStorage.setItem("aiSocietyGuest:RentalDates", JSON.stringify({ start: st.start, end: st.end })); }
        addToCart(st.product.id, st.size, 1);   // from app.js; shows the "added" toast
        st.added = true; renderSummary();
      }
    });
  }
  document.addEventListener("aisociety:ready", init, { once: true });
})();
