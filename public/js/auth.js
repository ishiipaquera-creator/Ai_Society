const Users = window.AISocietyUsers;
const tabs = document.querySelectorAll("[data-tab]");
const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");

function showTab(name) {
  document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t.dataset.tab === name));
  loginForm.classList.toggle("hidden", name !== "login");
  registerForm.classList.toggle("hidden", name !== "register");
}
tabs.forEach(t => t.addEventListener("click", () => showTab(t.dataset.tab)));
document.querySelectorAll(".text-button").forEach(b => b.addEventListener("click", () => showTab(b.dataset.tab)));

registerForm.addEventListener("submit", async e => {
  e.preventDefault();
  const msg = document.getElementById("registerMessage");
  msg.textContent = "";
  const name = document.getElementById("registerName").value.trim();
  const username = document.getElementById("registerUsername").value.trim();
  const email = document.getElementById("registerEmail").value.trim().toLowerCase();
  const password = document.getElementById("registerPassword").value;
  if (!Users.USERNAME_RULE.test(username)) {
    msg.textContent = "Username must be 3–20 characters: letters, numbers, dots or underscores.";
    return;
  }
  const btn = registerForm.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    const r = await fetch("/api/auth/register", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, username, email, password })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.success) {
      msg.textContent = d.message || "Could not create your account. Please try again.";
      return;
    }
    Users.startSession(d.data, { isNew: true });
    location.href = "home.html";
  } catch (err) {
    msg.textContent = "Could not reach the server. Please try again.";
  } finally {
    if (btn) btn.disabled = false;
  }
});

loginForm.addEventListener("submit", async e => {
  e.preventDefault();
  const msg = document.getElementById("loginMessage");
  msg.textContent = "";
  const identifier = document.getElementById("loginEmail").value.trim();
  const password = document.getElementById("loginPassword").value;
  const btn = loginForm.querySelector('button[type="submit"]');
  if (btn) btn.disabled = true;
  try {
    const r = await fetch("/api/auth/login", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier, password })
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.success) {
      msg.textContent = d.message || "Email, username or password is incorrect. Create an account first if you are new.";
      return;
    }
    if (d.role === "admin") {
      location.href = "admin-orders.html";
      return;
    }
    Users.startSession(d.data);
    location.href = "home.html";
  } catch (err) {
    msg.textContent = "Could not reach the server. Please try again.";
  } finally {
    if (btn) btn.disabled = false;
  }
});
