(function () {
  const $ = (id) => document.getElementById(id);
  const err = (m) => { $("err").textContent = m; };
  const params = new URLSearchParams(location.search);
  if (params.get("expired")) $("notice").textContent = "Your session ended. Sign in again to continue.";
  fetch("/api/auth-status").then((r) => r.json()).then((s) => {
    if (s.signed_in) location.replace("/app");
  }).catch(() => err("Can't reach the server. Check that it is running, then reload this page."));
  $("toggle").addEventListener("click", () => {
    const show = $("pw").type === "password";
    $("pw").type = show ? "text" : "password";
    $("toggle").textContent = show ? "Hide" : "Show";
    $("toggle").setAttribute("aria-pressed", String(show));
  });
  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    err("");
    if (!$("pw").value) { err("Enter the password."); $("pw").focus(); return; }
    $("go").disabled = true;
    try {
      const res = await fetch("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: $("pw").value }) });
      if (res.ok) { location.replace("/app"); return; }
      const body = await res.json().catch(() => ({}));
      err(res.status === 429 ? (body.error || "Too many wrong passwords. Wait a few minutes before trying again.")
        : res.status === 401 ? "That password does not match. Check it and try again."
        : (body.error || "Sign-in failed (" + res.status + ")."));
      $("pw").select();
    } catch (x) {
      err("Can't reach the server. Check that it is running, then try again.");
    } finally {
      $("go").disabled = false;
    }
  });
  document.body.dataset.ready = "1";  // all handlers attached (used by the browser tests)
})();
