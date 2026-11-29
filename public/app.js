async function loadProfile() {
  const response = await fetch("/api/me", { credentials: "same-origin", cache: "no-store" });
  if (!response.ok) { location.replace("/"); return; }
  const { user } = await response.json();
  document.getElementById("profile-name").textContent = user.displayName;
  document.getElementById("profile-role").textContent = user.role === "claire" ? "Claire · Team lead" : "Assistant";
  if (user.avatar) {
    const image = document.getElementById("profile-avatar");
    image.src = user.avatar;
    image.hidden = false;
  }
}
document.getElementById("logout").addEventListener("click", async () => {
  const result = await fetch("/api/logout", { method: "POST", credentials: "same-origin" });
  if (result.ok) location.replace("/");
});
loadProfile().catch(() => location.replace("/"));
