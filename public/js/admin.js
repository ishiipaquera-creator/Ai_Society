/* Administrator screens: orders, inventory and rental rules.
   This file is only sent to browsers that are signed in as the administrator. */
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const peso = n => "₱" + Number(n || 0).toLocaleString("en-PH");
  const todayPH = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const fmt = d => { const x = new Date(String(d).slice(0, 10) + "T00:00:00"); return isNaN(x) ? esc(d) : x.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" }); };
  const page = document.body.dataset.page;
  const STATUSES = ["Pending confirmation", "Confirmed", "Preparing", "Out for delivery", "Rented", "Returned", "Completed", "Cancelled"];
  const DEPOSIT = ["Awaiting payment", "Held", "Refunded", "Partly refunded", "Kept"];

  async function api(url, opts = {}) {
    const r = await fetch(url, { credentials: "same-origin", ...opts, headers: { "Content-Type": "application/json", ...(opts.headers || {}) } });
    if (r.status === 401) { location.replace("admin-login.html"); throw new Error("Please sign in again."); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok || d.success === false) throw new Error(d.message || "Something went wrong.");
    return d;
  }
  const send = (url, method, body) => api(url, { method, body: JSON.stringify(body) });

  // ----- header -----
  const links = [["admin-orders.html", "Orders"], ["admin-inventory.html", "Inventory"], ["admin-rules.html", "Rental rules"]];
  $("#adminHeader").innerHTML = `<header class="site-header"><div class="container nav-wrap"><div class="admin-brand"><a class="brand" href="admin-orders.html">AI<span>SOCIETY</span></a><span class="admin-tag">ADMIN</span></div><nav class="nav-links">${links.map(([h, t]) => `<a href="${h}"${location.pathname.endsWith(h) ? ' aria-current="page"' : ""}>${t}</a>`).join("")}</nav><div class="nav-actions"><a href="home.html" target="_blank" rel="noopener">View website</a><a href="#" id="adminLogout">Sign out</a></div></div></header>`;
  $("#adminLogout").addEventListener("click", async e => { e.preventDefault(); try { await fetch("/api/admin/logout", { method: "POST", credentials: "same-origin" }); } catch (x) {} location.href = "index.html"; });

  // ----- orders -----
  async function ordersPage() {
    const host = $("#adminOrders"), msg = $("#adminOrderMessage");
    let orders = [];
    try { orders = (await api("/api/orders")).data; } catch (e) { host.innerHTML = `<p>${esc(e.message)}</p>`; return; }
    // Sales are grouped by the order's creation month. Cancelled orders and
    // refundable rental deposits are excluded; the total is the item/order value.
    function drawMonthlySales() {
      const now = new Date(), year = now.getFullYear(), monthNow = now.getMonth();
      const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const totals = Array(12).fill(0);
      orders.forEach(o => {
        if (o.status === "Cancelled" || !o.createdAt) return;
        const d = new Date(o.createdAt);
        if (!Number.isNaN(d.getTime()) && d.getFullYear() === year) {
          // Use item totals rather than amountDue so refundable deposits are not sales.
          totals[d.getMonth()] += Number(o.total || 0);
        }
      });
      const yearTotal = totals.reduce((a, b) => a + b, 0);
      $("#salesYearLabel").textContent = String(year);
      $("#salesYearTotal").textContent = peso(yearTotal);
      $("#salesMonthTotal").textContent = peso(totals[monthNow]);
      const max = Math.max(...totals, 1);
      $("#monthlySalesChart").innerHTML = totals.map((value, i) => {
        const height = value > 0 ? Math.max(5, (value / max) * 100) : 2;
        return `<div class="sales-month" title="${months[i]} ${year}: ${peso(value)}">
          <span class="sales-value">${value ? peso(value) : "—"}</span>
          <div class="sales-bar-track"><div class="sales-bar-fill" style="height:${height}%"></div></div>
          <span class="sales-month-label">${months[i]}</span>
        </div>`;
      }).join("");
      $("#monthlySalesChart").setAttribute("aria-label", `Monthly order sales for ${year}. Total ${peso(yearTotal)}.`);
    }
    drawMonthlySales();

    const draw = () => {
      const f = $("#orderFilter").value, q = $("#orderSearch").value.trim().toLowerCase();
      const list = [...orders].reverse().filter(o => (f === "All" || o.status === f) && (!q || [o.orderNumber, o.customer.name, o.customer.email, o.customer.phone].join(" ").toLowerCase().includes(q)));
      $("#orderCount").textContent = `${list.length} of ${orders.length} orders`;
      host.innerHTML = list.length ? list.map(card).join("") : `<div class="empty-state"><h3>No orders to show.</h3></div>`;
    };
    function card(o) {
      const pieces = o.items.reduce((n, i) => n + i.quantity, 0), today = todayPH();
      const overdue = ["Out for delivery", "Rented"].includes(o.status) && today > o.eventDate;
      const lateNow = overdue ? Math.round((new Date(today) - new Date(o.eventDate)) / 86400000) : 0;
      const dep = o.deposit || 0, kept = o.depositDeduction || 0;
      return `<article class="inventory-card order-card" data-order="${esc(o.orderNumber)}" data-late="${o.lateFee || 0}" data-deposit="${dep}">
        <div class="order-head"><h3>${esc(o.orderNumber)}</h3><span class="pill ${o.status === "Cancelled" ? "pill-no" : ""}">${esc(o.status)}</span>${overdue ? `<span class="pill pill-no">Overdue ${lateNow} ${lateNow === 1 ? "day" : "days"}</span>` : ""}</div>
        <p class="muted small">Placed ${fmt(o.createdAt)}${o.terms ? ` · Agreed to terms v${esc(o.terms.version)}` : ""}</p>
        <p><strong>${esc(o.customer.name)}</strong> · ${esc(o.customer.email)} · ${esc(o.customer.phone)}</p>
        <p>${esc(o.customer.address)}</p>
        ${o.notes ? `<p class="muted">Notes: ${esc(o.notes)}</p>` : ""}
        <p>${o.items.map(i => `${esc(i.name)} · ${esc(i.size)} × ${esc(i.quantity)} · ${i.mode === "buy" ? "Purchase" : "Rental"}`).join("<br>")}</p>
        ${o.deliveryDate && o.eventDate ? `<p>Delivery or start: <strong>${fmt(o.deliveryDate)}</strong> · Event or return: <strong>${fmt(o.eventDate)}</strong>${o.returnedDate ? ` · Returned: <strong>${fmt(o.returnedDate)}</strong>` : ""}</p>` : `<p class="muted">Purchase order · No rental dates</p>`}
        <div class="money-grid">${o.discount ? `<span>Subtotal</span><strong>${peso(o.subtotal ?? (o.total + o.discount))}</strong><span>Promo (${esc(o.promoCode || "Discount")})</span><strong>−${peso(o.discount)}</strong>` : ""}<span>Order total</span><strong>${peso(o.total)}</strong><span>Deposit (${pieces} ${pieces === 1 ? "piece" : "pieces"})</span><strong>${peso(dep)}</strong>${o.lateFee ? `<span>Late fee (${o.lateDays} ${o.lateDays === 1 ? "day" : "days"})</span><strong>${peso(o.lateFee)}</strong>` : ""}<span>Total due at checkout</span><strong>${peso(o.amountDue ?? o.total)}</strong></div>
        <div class="admin-row"><label>Order status<select class="order-status">${STATUSES.map(s => `<option ${o.status === s ? "selected" : ""}>${s}</option>`).join("")}</select></label>
        <label class="return-date" ${o.status === "Returned" ? "" : "hidden"}>Date returned<input type="date" class="returned-date" value="${esc(o.returnedDate || today)}"></label>
        <button type="button" class="btn btn-dark save-status">Save status</button></div>
        ${dep ? `<div class="admin-row"><label>Deposit<select class="dep-status">${DEPOSIT.map(s => `<option ${o.depositStatus === s ? "selected" : ""}>${s}</option>`).join("")}</select></label>
        <label>Kept from deposit (₱)<input type="number" min="0" max="${dep}" step="1" class="dep-kept" value="${kept}"></label>
        <label class="grow">Note<input class="dep-note" maxlength="500" value="${esc(o.depositNote || "")}" placeholder="e.g. stain on hem, repair cost"></label>
        <button type="button" class="btn btn-outline save-deposit">Save deposit</button></div>
        <p class="refund-hint muted small"></p>` : ""}
        <p class="card-msg form-message" role="status"></p></article>`;
    }
    const refresh = el => {                       // suggested refund text on one card
      const hint = $(".refund-hint", el); if (!hint) return;
      const dep = Number(el.dataset.deposit), late = Number(el.dataset.late), kept = Number($(".dep-kept", el).value || 0);
      hint.textContent = `Suggested refund: ${peso(Math.max(0, dep - late - kept))} (deposit ${peso(dep)}${late ? ` minus late fee ${peso(late)}` : ""}${kept ? ` minus ${peso(kept)} kept` : ""}).`;
    };
    host.addEventListener("change", e => {
      const el = e.target.closest(".order-card"); if (!el) return;
      if (e.target.classList.contains("order-status")) $(".return-date", el).hidden = e.target.value !== "Returned";
    });
    host.addEventListener("input", e => { const el = e.target.closest(".order-card"); if (el && e.target.classList.contains("dep-kept")) refresh(el); });
    host.addEventListener("click", async e => {
      const btn = e.target.closest("button"); const el = btn && btn.closest(".order-card"); if (!el) return;
      const num = el.dataset.order, note = $(".card-msg", el);
      const replace = o => { const i = orders.findIndex(x => x.orderNumber === o.orderNumber); orders[i] = o; el.outerHTML = card(o); const n = $(`[data-order="${CSS.escape(o.orderNumber)}"]`); refresh(n); $(".card-msg", n).textContent = "Saved."; };
      try {
        btn.disabled = true;
        if (btn.classList.contains("save-status")) {
          const status = $(".order-status", el).value, body = { status };
          if (status === "Returned") body.returnedDate = $(".returned-date", el).value;
          replace((await send(`/api/orders/${encodeURIComponent(num)}/status`, "PATCH", body)).data);
        } else if (btn.classList.contains("save-deposit")) {
          replace((await send(`/api/orders/${encodeURIComponent(num)}/deposit`, "PATCH", { status: $(".dep-status", el).value, deduction: Number($(".dep-kept", el).value || 0), note: $(".dep-note", el).value })).data);
        } else return;
      } catch (err) { note.textContent = err.message; btn.disabled = false; }
    });
    $("#orderFilter").addEventListener("change", draw); $("#orderSearch").addEventListener("input", draw);
    draw(); $$(".order-card", host).forEach(refresh);
  }

  // ----- inventory & products CRUD -----
  async function inventoryPage() {
    const host = $("#inventoryList"), msg = $("#inventoryMessage"), SIZES = ["XS", "S", "M", "L", "XL"];
    const CATS = ["Formal", "Cocktail", "Casual", "Wedding Guest", "Party", "Co-ords", "Outerwear", "Minimal"];
    let products = [], inventory = [], photos = [];
    try {
      const [pRes, iRes, phRes] = await Promise.all([api("/api/products"), api("/api/inventory"), api("/api/photos").catch(() => ({ data: [] }))]);
      products = pRes.data; inventory = iRes.data; photos = phRes.data || [];
    } catch (e) { host.innerHTML = `<p>${esc(e.message)}</p>`; return; }

    const photoPick = $("#newProdPhotoPick");
    if (photoPick && photos.length) {
      photoPick.innerHTML = `<option value="">-- Select existing photo --</option>` + photos.map(f => `<option value="images/products/${esc(f)}">${esc(f)}</option>`).join("");
      photoPick.addEventListener("change", () => { if (photoPick.value) $("#newProdImg").value = photoPick.value; });
    }
    const addForm = $("#addProductForm"), toggleAdd = $("#toggleAddProduct"), cancelAdd = $("#cancelAddProduct"), addMsg = $("#addProductMessage");
    if (toggleAdd && addForm) {
      toggleAdd.addEventListener("click", () => { addForm.hidden = !addForm.hidden; toggleAdd.textContent = addForm.hidden ? "+ New dress" : "Close"; });
      cancelAdd?.addEventListener("click", () => { addForm.hidden = true; toggleAdd.textContent = "+ New dress"; addMsg.textContent = ""; });
      addForm.addEventListener("submit", async e => {
        e.preventDefault(); addMsg.textContent = "";
        const body = {
          name: $("#newProdName").value.trim(),
          category: $("#newProdCat").value,
          price: Number($("#newProdPrice").value),
          initialStock: Number($("#newProdStock").value || 2),
          desc: $("#newProdDesc").value.trim(),
          img: $("#newProdImg").value.trim() || "images/products/01-midnight-bloom.jpg"
        };
        try {
          const res = await send("/api/admin/products", "POST", body);
          products.push(res.data);
          inventory.push({ productId: res.data.id, sizes: Object.fromEntries(res.data.sizes.map(s => [s, body.initialStock])) });
          addForm.reset(); addForm.hidden = true; toggleAdd.textContent = "+ New dress";
          msg.textContent = `Added "${res.data.name}" (${peso(res.data.price)}).`;
          draw();
        } catch (err) { addMsg.textContent = err.message; }
      });
    }

    const draw = () => {
      const q = $("#inventorySearch").value.trim().toLowerCase();
      host.innerHTML = products.filter(p => !q || (p.name + " " + p.category).toLowerCase().includes(q)).map(p => {
        const row = inventory.find(x => x.productId === p.id) || { sizes: {} };
        return `<article class="inventory-card" data-product="${p.id}">
          <div class="admin-prod-head">
            <img class="admin-prod-thumb" src="${esc(p.img)}" alt="">
            <div class="grow">
              <h3>${esc(p.name)}</h3>
              <p class="muted">${esc(p.category)} · <strong>${peso(p.price)}</strong></p>
            </div>
            <div class="admin-prod-actions">
              <button class="btn btn-outline toggle-edit" type="button">Edit</button>
              <button class="btn btn-outline btn-danger delete-prod" type="button">Delete</button>
            </div>
          </div>
          <form class="admin-edit-form" hidden>
            <div class="two-fields">
              <label>Name<input class="edit-name" value="${esc(p.name)}" required></label>
              <label>Category<select class="edit-cat">${CATS.map(c => `<option ${p.category === c ? "selected" : ""}>${c}</option>`).join("")}</select></label>
            </div>
            <div class="two-fields">
              <label>Rental price (₱)<input class="edit-price" type="number" min="1" step="1" value="${Number(p.price)}" required></label>
              <label>Image path<input class="edit-img" value="${esc(p.img)}"></label>
            </div>
            <label>Description<textarea class="edit-desc" rows="2">${esc(p.desc || "")}</textarea></label>
            <div class="admin-row">
              <button class="btn btn-dark save-prod" type="submit">Save product</button>
              <button class="btn btn-outline cancel-edit" type="button">Cancel</button>
            </div>
          </form>
          <div class="stock-grid">${SIZES.filter(s => (p.sizes || SIZES).includes(s)).map(s => `<label>${s}<input type="number" min="0" step="1" data-size="${s}" value="${row.sizes[s] ?? 0}"></label>`).join("")}</div>
          <button class="btn btn-dark save-stock" type="button">Save stock</button>
        </article>`;
      }).join("");
    };

    host.addEventListener("click", async e => {
      const card = e.target.closest("[data-product]"); if (!card) return;
      const id = Number(card.dataset.product);
      if (e.target.closest(".toggle-edit")) {
        const f = $(".admin-edit-form", card); f.hidden = !f.hidden; return;
      }
      if (e.target.closest(".cancel-edit")) {
        $(".admin-edit-form", card).hidden = true; return;
      }
      if (e.target.closest(".delete-prod")) {
        const prod = products.find(x => x.id === id);
        if (!confirm(`Delete "${prod ? prod.name : "this product"}"? This removes it from the store catalog.`)) return;
        try {
          await api("/api/admin/products/" + id, { method: "DELETE" });
          products = products.filter(x => x.id !== id);
          inventory = inventory.filter(x => x.productId !== id);
          msg.textContent = "Product deleted."; draw();
        } catch (err) { msg.textContent = err.message; }
        return;
      }
      const btn = e.target.closest(".save-stock"); if (!btn) return;
      const stock = {};
      $$("[data-size]", card).forEach(i => { stock[i.dataset.size] = Number(i.value); });
      btn.disabled = true;
      try { const d = await send("/api/inventory/" + id, "PUT", { sizes: stock }); const row = inventory.find(x => x.productId === id); if (row) row.sizes = d.data.sizes; msg.textContent = "Inventory updated successfully."; }
      catch (err) { msg.textContent = err.message; } finally { btn.disabled = false; }
    });

    host.addEventListener("submit", async e => {
      const form = e.target.closest(".admin-edit-form"); if (!form) return;
      e.preventDefault();
      const card = form.closest("[data-product]"), id = Number(card.dataset.product);
      try {
        const res = await send("/api/admin/products/" + id, "PUT", {
          name: $(".edit-name", form).value.trim(),
          category: $(".edit-cat", form).value,
          price: Number($(".edit-price", form).value),
          img: $(".edit-img", form).value.trim(),
          desc: $(".edit-desc", form).value.trim()
        });
        const idx = products.findIndex(x => x.id === id);
        if (idx !== -1) products[idx] = res.data;
        msg.textContent = `Updated "${res.data.name}" (${peso(res.data.price)}).`;
        draw();
      } catch (err) { msg.textContent = err.message; }
    });

    $("#inventorySearch").addEventListener("input", draw); draw();
  }

  // ----- rental rules + password -----
  async function rulesPage() {
    const ids = ["depositPerItem", "lateFeePerDay", "bufferDays", "cancelFreeDays", "refundDays"], msg = $("#rulesMessage"), pmsg = $("#passwordMessage");
    try { const s = (await api("/api/settings")).data; ids.forEach(k => { $("#" + k).value = s[k]; }); $("#termsVersion").textContent = s.termsVersion; } catch (e) { msg.textContent = e.message; }
    $("#rulesForm").addEventListener("submit", async e => {
      e.preventDefault(); msg.textContent = "";
      try { const body = {}; ids.forEach(k => { body[k] = Number($("#" + k).value); }); const d = await send("/api/admin/settings", "PUT", body); $("#termsVersion").textContent = d.data.termsVersion; msg.textContent = "Rental rules saved. The rental terms page and checkout now use these numbers."; }
      catch (err) { msg.textContent = err.message; }
    });
    $("#passwordForm").addEventListener("submit", async e => {
      e.preventDefault(); pmsg.textContent = "";
      const cur = $("#adminCurrent").value, next = $("#adminNew").value, again = $("#adminConfirm").value;
      if (next !== again) { pmsg.textContent = "The new passwords do not match."; return; }
      try { await send("/api/admin/password", "POST", { current: cur, next }); e.target.reset(); pmsg.textContent = "Password changed. Other signed-in devices were signed out."; }
      catch (err) { pmsg.textContent = err.message; }
    });
  }
  document.documentElement.style.visibility = "hidden";
  api("/api/admin/me")
    .then(() => {
      document.documentElement.style.visibility = "";
      ({ orders: ordersPage, inventory: inventoryPage, rules: rulesPage }[page] || (() => {}))();
    })
    .catch(() => {});
})();
