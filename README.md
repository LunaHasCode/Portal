# The Office — Staff Portal

A private staff workspace for Claire and her three assistants, deployed on Cloudflare Workers.

## Current implementation

- Responsive sign-in page and authenticated workspace shell.
- Discord OAuth2 authorization-code flow with PKCE (S256) and state-cookie validation.
- Server-side Discord token exchange; the client secret is never sent to the browser.
- Explicit Discord user-ID allowlist. A valid Discord login is not enough to enter.
- Seven-day opaque sessions. Only a SHA-256 hash of each session token is stored in D1.
- HttpOnly, Secure, SameSite=Lax cookies; logout revokes the stored session.
- Cloudflare D1 schema for users, sessions, announcements, community channels/messages, direct messages, reminders, notes, personal notebooks and audit logs.
- Security response headers and protected `/app` route.

The workspace tools are currently UI placeholders. Their database tables are prepared, but feature APIs and live messaging will be implemented in the next stage.

## Cloudflare setup

### 1. Create the Worker and D1 database

1. Install Node.js 20 or newer.
2. Clone this repository and run `npm install`.
3. Authenticate with Cloudflare: `npx wrangler login`.
4. Create the database: `npx wrangler d1 create portal-db`.
5. Copy the returned database ID into `wrangler.jsonc`, replacing `REPLACE_WITH_D1_DATABASE_ID`.
6. Apply the schema: `npm run db:remote`.

For local development, use `npm run db:local` and `npm run dev`.

### 2. Configure Discord OAuth

In the Discord Developer Portal, add this exact OAuth2 redirect URL:

```
https://asst.woofybark.wtf/api/auth/callback/discord
```

Add these Worker secrets from the repository root. Wrangler prompts for each value; never commit them:

```sh
npx wrangler secret put DISCORD_CLIENT_ID
npx wrangler secret put DISCORD_CLIENT_SECRET
npx wrangler secret put STAFF_DISCORD_IDS
npx wrangler secret put CLAIRE_DISCORD_ID
```

- `DISCORD_CLIENT_ID`: your Discord application's Client ID.
- `DISCORD_CLIENT_SECRET`: your Discord application's Client Secret.
- `STAFF_DISCORD_IDS`: comma-separated Discord user IDs allowed to sign in (Claire and all three assistants).
- `CLAIRE_DISCORD_ID`: Claire's Discord user ID. This account receives the `claire` role; every other allowlisted account receives `assistant`.

Use Discord user IDs, not usernames. Enable Developer Mode in Discord, then use Copy User ID. Include Claire's ID in both `STAFF_DISCORD_IDS` and `CLAIRE_DISCORD_ID`.

The application origin and redirect URI default to the production domain above. If you change domains, set the optional `APP_ORIGIN` and `DISCORD_REDIRECT_URI` Worker variables to the new HTTPS values.

### 3. Deploy and attach the domain

1. Run `npm run deploy`.
2. In the Cloudflare dashboard, open the Worker, go to **Settings → Domains & Routes**, and add the custom domain `asst.woofybark.wtf`.
3. Ensure the domain's DNS zone is active in Cloudflare and wait for the custom domain and TLS certificate to become active.
4. Confirm the Discord redirect URL still exactly matches the callback above.

You can also connect this GitHub repository to Cloudflare Workers Builds for automatic deployments from your chosen branch. Do not deploy until the D1 database ID and required secrets are configured.

## Local checks

```sh
npm run typecheck
npm run db:local
npm run dev
```

The Worker health endpoint is `/api/health`.

## Security notes

- Keep Discord credentials in Worker secrets, never in source control or browser code.
- Keep the staff allowlist small and maintain it using Discord user IDs.
- The Claire role is assigned only when the authenticated Discord ID exactly matches `CLAIRE_DISCORD_ID`.
- Session tokens are random, stored only as hashes in D1, and expire after seven days.
- The OAuth callback validates state and PKCE before accepting the Discord identity.
- The current release is the authentication and persistence foundation, not the completed chat/notes/reminders product. Do not treat placeholder dashboard cards as working features.
