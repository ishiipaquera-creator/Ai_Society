/* Shared account helpers for the sign-in page and My account page.
   School-project demo: accounts live in this browser's LocalStorage. Passwords are salted and hashed
   when the browser allows it, but this is NOT real authentication. Use a proper auth service before launch. */
(function () {
  const USERS = "aiSocietyUsers", SESSION = "aiSocietyCurrentUser";
  const read = (key, fallback) => { try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch (e) { return fallback; } };
  const hex = bytes => [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");

  async function sha256(text) {
    if (!(window.crypto && crypto.subtle)) return null; // e.g. page opened over plain http on a network address
    return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
  }
  async function makeSecret(password) {
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    const hash = await sha256(salt + password);
    return hash ? { pw: { salt, hash } } : { password };
  }
  // Store a new password on a user record (removes any older plain-text copy).
  async function setPassword(user, password) {
    delete user.pw; delete user.password;
    Object.assign(user, await makeSecret(password));
  }
  async function checkPassword(user, password) {
    if (user.pw && user.pw.hash) return (await sha256(user.pw.salt + password)) === user.pw.hash;
    return user.password === password;
  }
  const USERNAME_RULE = /^[a-z0-9._]{3,20}$/i;
  const accountKey = (key, email) => `aiSociety:${String(email || (api.current() || {}).email || "guest").trim().toLowerCase()}:${key}`;
  const legacyKeys = ["aiSocietyCart", "aiSocietyWishlist", "aiSocietyRentalDates", "aiSocietyMyOrders", "aiSocietyLastOrder"];
  function clearLegacy() {
    legacyKeys.forEach(oldKey => localStorage.removeItem(oldKey));
  }
  function migrateLegacy(email) {
    legacyKeys.forEach(oldKey => {
      const scoped = accountKey(oldKey.replace(/^aiSociety/, ""), email);
      if (localStorage.getItem(scoped) === null && localStorage.getItem(oldKey) !== null) {
        localStorage.setItem(scoped, localStorage.getItem(oldKey));
      }
      localStorage.removeItem(oldKey);
    });
  }
  function initFreshAccountData(email) {
    localStorage.setItem(accountKey("Cart", email), JSON.stringify([]));
    localStorage.setItem(accountKey("Wishlist", email), JSON.stringify([]));
    localStorage.setItem(accountKey("MyOrders", email), JSON.stringify([]));
    localStorage.removeItem(accountKey("LastOrder", email));
    localStorage.removeItem(accountKey("RentalDates", email));
    clearLegacy();
  }
  const api = {
    USERNAME_RULE,
    storageKey: key => accountKey(key),
    getData: (key, fallback) => read(accountKey(key), fallback),
    setData: (key, value) => localStorage.setItem(accountKey(key), JSON.stringify(value)),
    removeData: key => localStorage.removeItem(accountKey(key)),
    users: () => read(USERS, []),
    saveUsers: list => localStorage.setItem(USERS, JSON.stringify(list)),
    current: () => read(SESSION, null),
    startSession: (user, opts = {}) => {
      if (opts && opts.isNew) initFreshAccountData(user.email);
      else migrateLegacy(user.email);
      localStorage.setItem(SESSION, JSON.stringify({ name: user.name, email: user.email, username: user.username || "" }));
    },
    findByEmail: email => api.users().find(u => u.email === String(email).trim().toLowerCase()),
    findByLogin: id => { const k = String(id).trim().toLowerCase(); return api.users().find(u => u.email === k || (u.username && u.username.toLowerCase() === k)); },
    usernameTaken: (name, exceptEmail) => ["admin", "administrator"].includes(String(name).trim().toLowerCase()) || api.users().some(u => u.username && u.username.toLowerCase() === String(name).toLowerCase() && u.email !== exceptEmail),
    setPassword, checkPassword
  };
  window.AISocietyUsers = api;
})();
