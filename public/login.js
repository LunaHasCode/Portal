const messages = {
  oauth: "Discord sign-in could not be completed. Please try again.",
  "not-approved": "This Discord account has not been approved for the staff portal."
};
const code = new URLSearchParams(location.search).get("error");
if (code && messages[code]) {
  const alert = document.getElementById("login-error");
  alert.textContent = messages[code];
  alert.hidden = false;
}
fetch("/api/me", { credentials: "same-origin", cache: "no-store" })
  .then((res) => { if (res.ok) location.replace("/app"); })
  .catch(() => {});
