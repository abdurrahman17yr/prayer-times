/* Admin sign-in. The server sets an HttpOnly session cookie; no token is kept here. */
const form = document.getElementById("login-form");
const errorBox = document.getElementById("login-error");
const button = form.querySelector("button");

function fail(message) {
  errorBox.textContent = message;
  errorBox.hidden = false;
  button.disabled = false;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  errorBox.hidden = true;
  const username = form.username.value.trim();
  const password = form.password.value;
  if (!username || !password) return fail("ইউজারনেম ও পাসওয়ার্ড দিন।");

  button.disabled = true;
  try {
    const response = await fetch("../api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    if (response.ok) {
      location.replace("dashboard.html");
      return;
    }
    const body = await response.json().catch(() => null);
    fail(typeof body?.detail === "string" ? body.detail : "লগইন করা যায়নি। আবার চেষ্টা করুন।");
  } catch {
    fail("সার্ভারে সংযোগ হচ্ছে না। ইন্টারনেট দেখে আবার চেষ্টা করুন।");
  }
});
