interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  DISCORD_CLIENT_ID: string;
  DISCORD_CLIENT_SECRET: string;
  STAFF_DISCORD_IDS: string;
  CLAIRE_DISCORD_ID?: string;
  APP_ORIGIN?: string;
  DISCORD_REDIRECT_URI?: string;
}

interface PortalUser {
  discord_id: string;
  username: string;
  global_name: string | null;
  avatar_hash: string | null;
  role: "claire" | "assistant";
}

const SESSION_COOKIE = "portal_session";
const STATE_COOKIE = "portal_oauth_state";
const VERIFIER_COOKIE = "portal_oauth_verifier";
const CALLBACK_PATH = "/api/auth/callback/discord";
const SESSION_SECONDS = 60 * 60 * 24 * 7;
const OAUTH_SECONDS = 60 * 10;

function origin(env: Env): string {
  return (env.APP_ORIGIN || "https://asst.woofybark.wtf").replace(/\/$/, "");
}

function redirectUri(env: Env): string {
  return env.DISCORD_REDIRECT_URI || origin(env) + CALLBACK_PATH;
}

function randomToken(bytes = 32): string {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  return Array.from(data, (v) => v.toString(16).padStart(2, "0")).join("");
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, "0")).join("");
}

async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

function cookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}

function setCookie(name: string, value: string, maxAge: number): string {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

function clearCookie(name: string): string {
  return `${name}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

function response(body: BodyInit | null, status = 200, headers?: HeadersInit): Response {
  const result = new Response(body, { status, headers });
  result.headers.set("X-Content-Type-Options", "nosniff");
  result.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  result.headers.set("X-Frame-Options", "DENY");
  result.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  result.headers.set("Content-Security-Policy", "default-src 'self'; img-src 'self' https://cdn.discordapp.com data:; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self' https://discord.com; frame-ancestors 'none'; object-src 'none'");
  return result;
}

function json(data: unknown, status = 200): Response {
  return response(JSON.stringify(data), status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
}

function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const value of cookies) headers.append("Set-Cookie", value);
  return response(null, 302, headers);
}

function approvedIds(env: Env): Set<string> {
  return new Set((env.STAFF_DISCORD_IDS || "").split(",").map((id) => id.trim()).filter(Boolean));
}

async function currentUser(request: Request, env: Env): Promise<PortalUser | null> {
  const raw = cookie(request, SESSION_COOKIE);
  if (!raw) return null;
  const tokenHash = await sha256(raw);
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    `SELECT users.discord_id, users.username, users.global_name, users.avatar_hash, users.role
     FROM sessions JOIN users ON users.discord_id = sessions.user_id
     WHERE sessions.id = ? AND sessions.expires_at > ? LIMIT 1`
  ).bind(tokenHash, now).first<PortalUser>();
  return row || null;
}

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/api/health") return json({ ok: true, service: "the-office-portal" });

  if (path === "/auth/discord" && request.method === "GET") {
    if (!env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET) {
      return response("Discord OAuth is not configured. Add the Worker secrets described in README.md.", 503);
    }
    const state = randomToken(24);
    const verifier = randomToken(48);
    const authorize = new URL("https://discord.com/oauth2/authorize");
    authorize.searchParams.set("client_id", env.DISCORD_CLIENT_ID);
    authorize.searchParams.set("redirect_uri", redirectUri(env));
    authorize.searchParams.set("response_type", "code");
    authorize.searchParams.set("scope", "identify");
    authorize.searchParams.set("state", state);
    authorize.searchParams.set("code_challenge", await pkceChallenge(verifier));
    authorize.searchParams.set("code_challenge_method", "S256");
    return redirect(authorize.toString(), [
      setCookie(STATE_COOKIE, state, OAUTH_SECONDS),
      setCookie(VERIFIER_COOKIE, verifier, OAUTH_SECONDS)
    ]);
  }

  if (path === CALLBACK_PATH && request.method === "GET") {
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const savedState = cookie(request, STATE_COOKIE);
    const verifier = cookie(request, VERIFIER_COOKIE);
    const clearOAuth = [clearCookie(STATE_COOKIE), clearCookie(VERIFIER_COOKIE)];
    if (!code || !state || !savedState || !verifier || state !== savedState) {
      return redirect("/?error=oauth", clearOAuth);
    }

    try {
      const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: env.DISCORD_CLIENT_ID,
          client_secret: env.DISCORD_CLIENT_SECRET,
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri(env),
          code_verifier: verifier
        })
      });
      if (!tokenResponse.ok) return redirect("/?error=oauth", clearOAuth);
      const tokenData = await tokenResponse.json() as { access_token?: string; token_type?: string };
      if (!tokenData.access_token) return redirect("/?error=oauth", clearOAuth);

      const profileResponse = await fetch("https://discord.com/api/users/@me", {
        headers: { Authorization: `${tokenData.token_type || "Bearer"} ${tokenData.access_token}` }
      });
      if (!profileResponse.ok) return redirect("/?error=oauth", clearOAuth);
      const profile = await profileResponse.json() as {
        id: string; username: string; global_name?: string | null; avatar?: string | null;
      };

      if (!profile.id || !approvedIds(env).has(profile.id)) {
        return redirect("/?error=not-approved", clearOAuth);
      }

      const now = Math.floor(Date.now() / 1000);
      const role = profile.id === env.CLAIRE_DISCORD_ID ? "claire" : "assistant";
      await env.DB.prepare(
        `INSERT INTO users (discord_id, username, global_name, avatar_hash, role, created_at, updated_at, last_login_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(discord_id) DO UPDATE SET
           username = excluded.username, global_name = excluded.global_name,
           avatar_hash = excluded.avatar_hash, role = excluded.role,
           updated_at = excluded.updated_at, last_login_at = excluded.last_login_at`
      ).bind(profile.id, profile.username, profile.global_name || null, profile.avatar || null, role, now, now, now).run();

      const sessionToken = randomToken(32);
      const sessionHash = await sha256(sessionToken);
      await env.DB.prepare("INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
        .bind(sessionHash, profile.id, now + SESSION_SECONDS, now).run();
      await env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now).run();
      return redirect("/app", [...clearOAuth, setCookie(SESSION_COOKIE, sessionToken, SESSION_SECONDS)]);
    } catch {
      return redirect("/?error=oauth", clearOAuth);
    }
  }

  if (path === "/api/me" && request.method === "GET") {
    const user = await currentUser(request, env);
    if (!user) return json({ authenticated: false }, 401);
    return json({
      authenticated: true,
      user: {
        id: user.discord_id,
        username: user.username,
        displayName: user.global_name || user.username,
        avatar: user.avatar_hash ? `https://cdn.discordapp.com/avatars/${user.discord_id}/${user.avatar_hash}.png?size=96` : null,
        role: user.role
      }
    });
  }

  if (path === "/api/logout" && request.method === "POST") {
    if (request.headers.get("Origin") !== origin(env)) return json({ error: "Invalid origin" }, 403);
    const raw = cookie(request, SESSION_COOKIE);
    if (raw) await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(await sha256(raw)).run();
    return response(JSON.stringify({ ok: true }), 200, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Set-Cookie": clearCookie(SESSION_COOKIE)
    });
  }

  if (path === "/app" || path === "/app/") {
    if (!(await currentUser(request, env))) return redirect("/");
    const app = await env.ASSETS.fetch(new Request(new URL("/app.html", request.url), { headers: request.headers }));
    return response(app.body, app.status, app.headers);
  }

  if (path === "/app.html" && !(await currentUser(request, env))) {
    return response("Not found", 404);
  }

  const asset = await env.ASSETS.fetch(request);
  const headers = new Headers(asset.headers);
  headers.set("Cache-Control", path === "/" ? "no-store" : "public, max-age=3600");
  return response(asset.body, asset.status, headers);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await handle(request, env);
    } catch {
      return json({ error: "An unexpected server error occurred." }, 500);
    }
  }
};
