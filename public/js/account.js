(() => {
  const Users = window.AISocietyUsers;
  const $ = s => document.querySelector(s);
  const session = Users.current();
  if (!session) { location.replace("index.html"); return; }
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmtDate = d => { const x = new Date(String(d).slice(0, 10) + "T00:00:00"); return isNaN(x) ? String(d) : x.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" }); };
  let me = Users.findByEmail(session.email);
  if (!me) { localStorage.removeItem("aiSocietyCurrentUser"); location.replace("index.html"); return; }

  // ----- Profile picture (resized in the browser, stored with the account) -----
  const avatarBox = $("#avatarPreview"), avatarMsg = $("#avatarMessage");
  const initials = () => (me.name || "?").trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase();
  function drawAvatar() {
    avatarBox.innerHTML = me.photo ? `<img src="${me.photo}" alt="Your profile picture">` : `<span aria-hidden="true">${esc(initials())}</span>`;
    $("#avatarRemove").hidden = !me.photo; $("#avatarPick").textContent = me.photo ? "Change photo" : "Upload photo";
    const link = document.querySelector('.nav-actions a[href="account.html"]');
    if (link) { link.querySelector(".nav-avatar")?.remove(); if (me.photo) { const i = document.createElement("img"); i.className = "nav-avatar"; i.alt = ""; i.src = me.photo; link.prepend(i); } }
  }
  async function toSquareJpeg(file, size = 320) {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); }
    catch (e) { bmp = await new Promise((ok, no) => { const img = new Image(); img.onload = () => ok(img); img.onerror = no; img.src = URL.createObjectURL(file); }); }
    const w = bmp.width, h = bmp.height, side = Math.min(w, h), c = document.createElement("canvas");
    c.width = c.height = size;
    c.getContext("2d").drawImage(bmp, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
    return c.toDataURL("image/jpeg", 0.85);
  }
  function savePhoto(photo) {
    const list = Users.users(), rec = list.find(u => u.email === me.email);
    if (photo) rec.photo = photo; else delete rec.photo;
    Users.saveUsers(list); me = rec; drawAvatar();
  }
  $("#avatarPick").addEventListener("click", () => $("#avatarFile").click());
  $("#avatarFile").addEventListener("change", async e => {
    const file = e.target.files[0]; e.target.value = ""; avatarMsg.textContent = "";
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { avatarMsg.textContent = "Choose a JPG, PNG or WebP image."; return; }
    if (file.size > 10 * 1024 * 1024) { avatarMsg.textContent = "That photo is over 10 MB. Choose a smaller one."; return; }
    try { savePhoto(await toSquareJpeg(file)); avatarMsg.textContent = "Profile picture saved."; }
    catch (err) { avatarMsg.textContent = "Could not use that image. Try a different photo."; }
  });
  $("#avatarRemove").addEventListener("click", () => { savePhoto(null); avatarMsg.textContent = "Profile picture removed."; });
  drawAvatar();

  // ----- Profile -----
  const f = { name: $("#accName"), username: $("#accUsername"), email: $("#accEmail"), phone: $("#accPhone"), address: $("#accAddress") };
  const fill = () => { f.name.value = me.name || ""; f.username.value = me.username || ""; f.email.value = me.email || ""; f.phone.value = me.phone || ""; f.address.value = me.address || ""; };
  fill();
  $("#profileForm").addEventListener("submit", e => {
    e.preventDefault();
    const msg = $("#profileMessage"); msg.textContent = "";
    const name = f.name.value.trim(), username = f.username.value.trim(), email = f.email.value.trim().toLowerCase();
    if (!name) { msg.textContent = "Enter your full name."; f.name.focus(); return; }
    if (!Users.USERNAME_RULE.test(username)) { msg.textContent = "Username must be 3–20 characters: letters, numbers, dots or underscores."; f.username.focus(); return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { msg.textContent = "Enter a valid email address."; f.email.focus(); return; }
    if (email !== me.email && Users.findByEmail(email)) { msg.textContent = "Another account already uses this email."; f.email.focus(); return; }
    if (Users.usernameTaken(username, me.email)) { msg.textContent = "That username is taken. Try another one."; f.username.focus(); return; }
    const list = Users.users(), rec = list.find(u => u.email === me.email);
    Object.assign(rec, { name, username, email, phone: f.phone.value.trim(), address: f.address.value.trim() });
    Users.saveUsers(list); Users.startSession(rec); me = rec;
    msg.textContent = "Profile saved.";
    if (window.showToast) showToast("Profile saved.");
  });

  // ----- Password -----
  const pw = { cur: $("#accCurrent"), next: $("#accNew"), confirm: $("#accConfirm") };
  $("#showPasswords").addEventListener("change", e => Object.values(pw).forEach(i => { i.type = e.target.checked ? "text" : "password"; }));
  $("#passwordForm").addEventListener("submit", async e => {
    e.preventDefault();
    const msg = $("#passwordMessage"); msg.textContent = "";
    if (!(await Users.checkPassword(me, pw.cur.value))) { msg.textContent = "Your current password is not correct."; pw.cur.focus(); return; }
    if (pw.next.value.length < 6) { msg.textContent = "Use at least 6 characters for your new password."; pw.next.focus(); return; }
    if (pw.next.value === pw.cur.value) { msg.textContent = "Choose a password that is different from your current one."; pw.next.focus(); return; }
    if (pw.next.value !== pw.confirm.value) { msg.textContent = "The new passwords do not match."; pw.confirm.focus(); return; }
    const list = Users.users(), rec = list.find(u => u.email === me.email);
    await Users.setPassword(rec, pw.next.value);
    Users.saveUsers(list); me = rec;
    Object.values(pw).forEach(i => { i.value = ""; });
    msg.textContent = "Password updated.";
    if (window.showToast) showToast("Password updated.");
  });

  // ----- Orders placed from this browser -----
  async function loadOrders() {
    const host = $("#accountOrders");
    let mine = []; try { mine = Users.getData("MyOrders", []); } catch (e) {}
    if (!mine.length) {
      host.innerHTML = `<h3>Your orders</h3><p class="muted">Orders you place on this device will show up here.</p><a class="btn btn-dark full" href="collection.html">Explore collection →</a><p class="center"><a class="underlink" href="track-order.html">Track an order by number</a></p>`;
      return;
    }
    const results = await Promise.allSettled(mine.map(o => fetch("/api/track-order", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderNumber: o.number, email: o.email }) }).then(r => r.json().then(d => { if (!r.ok) throw new Error(d.message); return d.data; }))));
    const rows = results.map((r, i) => {
      const num = esc(mine[i].number), link = `track-order.html?order=${encodeURIComponent(mine[i].number)}`;
      if (r.status !== "fulfilled") return `<li class="order-row"><div><strong>${num}</strong><small>Status unavailable. Start the store server to refresh.</small></div><a class="underlink" href="${link}">Track</a></li>`;
      const o = r.value, count = o.items.reduce((n, x) => n + x.quantity, 0);
      return `<li class="order-row"><div><strong>${num}</strong><small>${count} ${count === 1 ? "piece" : "pieces"} · ${fmtDate(o.deliveryDate)} to ${fmtDate(o.eventDate)} · ₱${Number(o.total).toLocaleString("en-PH")}</small></div><span class="status-pill ${o.status === "Cancelled" ? "is-cancelled" : ""}">${esc(o.status)}</span><a class="underlink" href="${link}">Track</a></li>`;
    });
    host.innerHTML = `<h3>Your orders</h3><ul class="order-list">${rows.join("")}</ul><p class="fine-print">Showing orders placed on this device. <a class="underlink" href="track-order.html">Track another order</a></p>`;
  }
  loadOrders();
})();
