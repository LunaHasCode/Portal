# The Office — Staff Portal

A private staff workspace for Claire and her three assistants.

## Current scope

This first commit contains the responsive sign-in screen only.

- Responsive desktop and mobile layouts
- Discord sign-in call-to-action at `/auth/discord`
- No passwords or client-side credential handling
- No database or authentication implementation yet

## Authentication and deployment

The Discord button is a UI entry point, not a working OAuth flow yet. Before production, implement Discord OAuth on the server with:

- OAuth state validation and PKCE where supported
- Server-side token exchange; never expose the client secret
- An explicit allowlist of Claire and the three approved assistant Discord user IDs
- Secure, HTTP-only, SameSite cookies and session rotation
- HTTPS-only deployment at `asst.woofybark.wtf`
- A persistent database for users, sessions, and portal content

Do not treat a successful Discord login alone as authorization to enter the portal.
