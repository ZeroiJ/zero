# Zero Website & Accounts Worker

Serves the public Zero landing site (`../../site`) via Cloudflare Workers Static Assets alongside GitHub OAuth accounts and optional web onboarding backed by Cloudflare D1.

The Zero CLI remains completely local and requires no account. This Worker stores only GitHub identity (`github_id`, `login`, `avatar_url`, nullable `email`), SHA-256 hashed 30-day sessions, and optional onboarding answers (`role`, `goal`, `source`, `completed_at`). No repo contents, prompts, task logs, source code, or secrets are stored here.

## Free-plan limits

Designed for Cloudflare's Free plan with no paid add-ons (no R2, Durable Objects, Queues, Workers AI, Images, or email sending):

- **Workers Free:** 100,000 requests/day and 10 ms CPU/request account-wide. Static assets are served free and unlimited; `run_worker_first: ["/api/*", "/auth/*"]` ensures only API/auth routes invoke the Worker. `site/index.html` never calls `/api/me` on load.
- **D1 Free:** 5M rows read/day, 100k rows written/day, 5 GB, 10 databases. Sessions and users are looked up by primary/unique key and indexed columns only.

## Local development

```sh
cd workers/accounts
npm install
cp .dev.vars.example .dev.vars   # fill in dev GitHub OAuth App credentials (optional for non-OAuth checks)
npm run db:migrate:local
npm run dev
```

`wrangler dev` listens on `http://localhost:8787`.

Run the unit test suite (stubbed `fetch` + in-memory D1 mock, no network or credentials required):

```sh
npm test
```

## Creating the GitHub OAuth App

1. Open GitHub Settings -> Developer settings -> OAuth Apps -> **New OAuth App**.
2. Create one app for local dev and one for production (or update as needed):
   - Local callback URL: `http://localhost:8787/auth/github/callback`
   - Production callback URL: `https://<your-worker-domain>/auth/github/callback`
3. Copy the **Client ID** and generate a **Client Secret**.
4. The Worker requests only the `read:user` scope (no repository access).

Callback URLs are derived strictly from `new URL(request.url).origin`; the Worker never trusts the `Host` header.

## Provisioning D1 and deploying

Do this only after confirming `npx wrangler whoami` shows the intended Cloudflare account:

```sh
cd workers/accounts
npx wrangler login

# 1. Create the D1 database and copy the returned database_id into wrangler.jsonc
npx wrangler d1 create zero-accounts

# 2. Apply migrations remotely
npm run db:migrate:remote

# 3. Set GITHUB_CLIENT_ID in wrangler.jsonc ("vars") OR as a secret, and set the secret:
npx wrangler secret put GITHUB_CLIENT_SECRET

# 4. Deploy Worker + static assets
npm run deploy
```

Note: cookies always carry `HttpOnly; Secure; SameSite=Lax`. Production Cloudflare URLs use HTTPS. During local `curl` tests against `http://localhost:8787`, pass `-H "Cookie: zero_oauth_state=..."` explicitly because `curl` does not send `Secure` cookies over plain HTTP.
