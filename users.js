/* Shared customer session & account-scoped cart/wishlist helpers.
   Customer accounts and profiles are persisted on the backend (Supabase Auth + customer_profiles).
   Browser localStorage caches the active profile and scopes cart/wishlist/drafts per account email. */
(function () {
  const SESSION = "aiSocietyCurrentUser";
  const read = (key, fallback) => {
    try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; }
    catch (e) { return fallback; }
  };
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
    current: () => read(SESSION, null),
    startSession: (user, opts = {}) => {
      if (!user || !user.email) return;
      if (opts && opts.isNew) initFreshAccountData(user.email);
      else migrateLegacy(user.email);
      localStorage.setItem(SESSION, JSON.stringify({
        id: user.id || "",
        name: user.name || "",
        email: user.email,
        username: user.username || "",
        phone: user.phone || "",
        address: user.address || "",
        photo: user.photo || null
      }));
    },
    clearSession: () => {
      localStorage.removeItem(SESSION);
    },
    syncSession: async () => {
      try {
        const r = await fetch("/api/auth/me", { credentials: "same-origin" });
        if (r.status === 401) {
          api.clearSession();
          return null;
        }
        if (!r.ok) return api.current();
        const d = await r.json();
        if (d && d.success && d.data) {
          api.startSession(d.data);
          return d.data;
        }
      } catch (_) {}
      return api.current();
    }
  };
  window.AISocietyUsers = api;
})();
