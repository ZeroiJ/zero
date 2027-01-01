const SESSION_COOKIE = "zero_session";
const STATE_COOKIE = "zero_oauth_state";
const SESSION_TTL_SEC = 60 * 60 * 24 * 30;
const STATE_TTL_SEC = 60 * 10;
const MAX_BODY_BYTES = 4096;

const GITHUB_AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
const GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token";
const GITHUB_USER_URL = "https://api.github.com/user";

const FIELD_LIMITS = {
  role: 100,
  goal: 500,
  source: 200,
};

const HEX_64_RE = /^[0-9a-f]{64}$/;

const BASE_SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "Cache-Control": "no-store",
};

function withHeaders(headers, extra = {}) {
  const merged = new Headers(BASE_SECURITY_HEADERS);
  if (headers) {
    for (const [k, v] of Object.entries(headers)) merged.set(k, v);
  }
  for (const [k, v] of Object.entries(extra)) {
    if (k.toLowerCase() === "set-cookie" && Array.isArray(v)) {
      for (const c of v) merged.append("Set-Cookie", c);
    } else {
      merged.set(k, v);
    }
  }
  return merged;
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: withHeaders({ "Content-Type": "application/json; charset=utf-8" }, extraHeaders),
  });
}

function redirectResponse(location, cookies = []) {
  const headers = withHeaders({ Location: location });
  for (const c of cookies) headers.append("Set-Cookie", c);
  return new Response(null, { status: 302, headers });
}

function cookieString(name, value, { maxAge, path = "/" }) {
  return `${name}=${value}; Max-Age=${maxAge}; Path=${path}; HttpOnly; Secure; SameSite=Lax`;
}

function clearStateCookie() {
  return cookieString(STATE_COOKIE, "", { maxAge: 0, path: "/auth/github/callback" });
}

function clearSessionCookie() {
  return cookieString(SESSION_COOKIE, "", { maxAge: 0, path: "/" });
}

function readCookie(request, name) {
  const header = request.headers.get("Cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      return part.slice(eq + 1).trim();
    }
  }
  return null;
}

function randomHex32() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

function toHex(bytes) {
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

async function sha256Hex(value) {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return toHex(new Uint8Array(digest));
}

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

function isSameOrigin(request, requestUrl) {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  return origin === requestUrl.origin;
}

function sanitizeAvatarUrl(raw) {
  if (typeof raw !== "string") return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:" && parsed.hostname === "avatars.githubusercontent.com") {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function handleGithubStart(requestUrl, env) {
  const clientId = typeof env.GITHUB_CLIENT_ID === "string" ? env.GITHUB_CLIENT_ID.trim() : "";
  if (!clientId) {
    return jsonResponse({ error: "GitHub OAuth is not configured (missing GITHUB_CLIENT_ID)." }, 503);
  }

  const state = randomHex32();
  const callbackUrl = `${requestUrl.origin}/auth/github/callback`;
  const authorize = new URL(GITHUB_AUTHORIZE_URL);
  authorize.searchParams.set("client_id", clientId);
  authorize.searchParams.set("redirect_uri", callbackUrl);
  authorize.searchParams.set("scope", "read:user");
  authorize.searchParams.set("state", state);

  return redirectResponse(authorize.toString(), [
    cookieString(STATE_COOKIE, state, { maxAge: STATE_TTL_SEC, path: "/auth/github/callback" }),
  ]);
}

async function handleGithubCallback(request, requestUrl, env) {
  const clearState = clearStateCookie();

  if (requestUrl.searchParams.has("error")) {
    return redirectResponse("/onboarding?error=access_denied", [clearState]);
  }

  const stateParam = requestUrl.searchParams.get("state");
  const stateCookie = readCookie(request, STATE_COOKIE);
  if (
    !stateParam ||
    !stateCookie ||
    !HEX_64_RE.test(stateParam) ||
    !HEX_64_RE.test(stateCookie) ||
    !constantTimeEqual(stateParam, stateCookie)
  ) {
    return jsonResponse({ error: "Invalid or missing OAuth state." }, 400, {
      "Set-Cookie": clearState,
    });
  }

  const code = requestUrl.searchParams.get("code");
  if (!code || code.length > 256) {
    return jsonResponse({ error: "Missing or invalid OAuth code." }, 400, {
      "Set-Cookie": clearState,
    });
  }

  const clientId = typeof env.GITHUB_CLIENT_ID === "string" ? env.GITHUB_CLIENT_ID.trim() : "";
  const clientSecret =
    typeof env.GITHUB_CLIENT_SECRET === "string" ? env.GITHUB_CLIENT_SECRET.trim() : "";
  if (!clientId || !clientSecret) {
    return jsonResponse(
      { error: "GitHub OAuth is not configured (missing client credentials)." },
      503,
      { "Set-Cookie": clearState }
    );
  }

  let accessToken;
  try {
    const tokenRes = await fetch(GITHUB_TOKEN_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        "User-Agent": "zero-web",
      },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: `${requestUrl.origin}/auth/github/callback`,
      }),
    });
    if (!tokenRes.ok) {
      console.error("GitHub token exchange HTTP error:", tokenRes.status);
      return redirectResponse("/onboarding?error=oauth_failed", [clearState]);
    }
    const tokenData = await tokenRes.json();
    if (!tokenData || typeof tokenData.access_token !== "string" || !tokenData.access_token) {
      console.error("GitHub token exchange missing access_token");
      return redirectResponse("/onboarding?error=oauth_failed", [clearState]);
    }
    accessToken = tokenData.access_token;
  } catch (err) {
    console.error("GitHub token exchange failed:", err && err.message ? err.message : String(err));
    return redirectResponse("/onboarding?error=oauth_failed", [clearState]);
  }

  let ghUser;
  try {
    const userRes = await fetch(GITHUB_USER_URL, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "zero-web",
      },
    });
    if (!userRes.ok) {
      console.error("GitHub user fetch HTTP error:", userRes.status);
      return redirectResponse("/onboarding?error=oauth_failed", [clearState]);
    }
    ghUser = await userRes.json();
  } catch (err) {
    console.error("GitHub user fetch failed:", err && err.message ? err.message : String(err));
    return redirectResponse("/onboarding?error=oauth_failed", [clearState]);
  }

  if (
    !ghUser ||
    !Number.isInteger(ghUser.id) ||
    ghUser.id <= 0 ||
    typeof ghUser.login !== "string" ||
    ghUser.login.trim().length === 0
  ) {
    console.error("GitHub user payload invalid");
    return redirectResponse("/onboarding?error=oauth_failed", [clearState]);
  }

  const avatarUrl = sanitizeAvatarUrl(ghUser.avatar_url);
  const email = typeof ghUser.email === "string" && ghUser.email.trim() ? ghUser.email.trim() : null;
  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + SESSION_TTL_SEC * 1000).toISOString();

  try {
    const userRow = await env.DB.prepare(
      `INSERT INTO users (github_id, login, avatar_url, email)
       VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT(github_id) DO UPDATE SET
         login = excluded.login,
         avatar_url = excluded.avatar_url,
         email = excluded.email
       RETURNING id`
    )
      .bind(ghUser.id, ghUser.login.trim(), avatarUrl, email)
      .first();

    if (!userRow || !Number.isInteger(userRow.id)) {
      throw new Error("User upsert did not return id");
    }

    const sessionToken = randomHex32();
    const tokenHash = await sha256Hex(sessionToken);

    await env.DB.batch([
      env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?1").bind(nowIso),
      env.DB.prepare(
        "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?1, ?2, ?3)"
      ).bind(tokenHash, userRow.id, expiresIso),
    ]);

    return redirectResponse("/onboarding", [
      clearState,
      cookieString(SESSION_COOKIE, sessionToken, { maxAge: SESSION_TTL_SEC, path: "/" }),
    ]);
  } catch (err) {
    console.error("D1 session creation failed:", err && err.message ? err.message : String(err));
    return redirectResponse("/onboarding?error=oauth_failed", [clearState]);
  }
}

async function getSession(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return { status: "missing", session: null };
  if (!HEX_64_RE.test(token)) return { status: "invalid", session: null };

  const tokenHash = await sha256Hex(token);
  const nowIso = new Date().toISOString();

  const row = await env.DB.prepare(
    `SELECT
       s.token_hash AS token_hash,
       u.id AS user_id,
       u.github_id AS github_id,
       u.login AS login,
       u.avatar_url AS avatar_url,
       u.created_at AS created_at,
       o.role AS role,
       o.goal AS goal,
       o.source AS source,
       o.completed_at AS completed_at,
       o.updated_at AS updated_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN onboarding o ON o.user_id = u.id
     WHERE s.token_hash = ?1 AND s.expires_at > ?2`
  )
    .bind(tokenHash, nowIso)
    .first();

  if (!row) return { status: "invalid", session: null };
  return { status: "ok", session: row };
}

async function handleLogout(request, requestUrl, env) {
  if (!isSameOrigin(request, requestUrl)) {
    return jsonResponse({ error: "Invalid or missing Origin header." }, 403);
  }

  const token = readCookie(request, SESSION_COOKIE);
  if (token && HEX_64_RE.test(token)) {
    const tokenHash = await sha256Hex(token);
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?1").bind(tokenHash).run();
  }

  return jsonResponse({ ok: true }, 200, { "Set-Cookie": clearSessionCookie() });
}

async function handleGetMe(request, env) {
  const { status, session } = await getSession(request, env);
  if (status !== "ok") {
    const headers = status === "invalid" ? { "Set-Cookie": clearSessionCookie() } : {};
    return jsonResponse({ error: "Authentication required." }, 401, headers);
  }

  const hasOnboarding = session.updated_at !== null && session.updated_at !== undefined;
  return jsonResponse({
    user: {
      id: session.user_id,
      github_id: session.github_id,
      login: session.login,
      avatar_url: session.avatar_url,
      created_at: session.created_at,
    },
    onboarding: hasOnboarding
      ? {
          role: session.role,
          goal: session.goal,
          source: session.source,
          completed_at: session.completed_at,
          updated_at: session.updated_at,
        }
      : null,
  });
}

function validateTextField(payload, key) {
  if (!Object.prototype.hasOwnProperty.call(payload, key)) {
    return { provided: false, value: null, error: null };
  }
  const raw = payload[key];
  if (raw === null) return { provided: true, value: null, error: null };
  if (typeof raw !== "string") {
    return { provided: true, value: null, error: `${key} must be a string or null.` };
  }
  const trimmed = raw.trim();
  const limit = FIELD_LIMITS[key];
  if (trimmed.length > limit) {
    return {
      provided: true,
      value: null,
      error: `${key} must be at most ${limit} characters.`,
    };
  }
  return { provided: true, value: trimmed.length > 0 ? trimmed : null, error: null };
}

async function handlePostOnboarding(request, requestUrl, env) {
  if (!isSameOrigin(request, requestUrl)) {
    return jsonResponse({ error: "Invalid or missing Origin header." }, 403);
  }

  const { status, session } = await getSession(request, env);
  if (status !== "ok") {
    const headers = status === "invalid" ? { "Set-Cookie": clearSessionCookie() } : {};
    return jsonResponse({ error: "Authentication required." }, 401, headers);
  }

  const contentType = request.headers.get("Content-Type") || "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return jsonResponse({ error: "Content-Type must be application/json." }, 415);
  }

  const contentLength = Number(request.headers.get("Content-Length") || "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: "Request body too large." }, 413);
  }

  let payload;
  try {
    const buf = await request.arrayBuffer();
    if (buf.byteLength > MAX_BODY_BYTES) {
      return jsonResponse({ error: "Request body too large." }, 413);
    }
    const text = new TextDecoder().decode(buf);
    payload = JSON.parse(text);
  } catch {
    return jsonResponse({ error: "Invalid JSON body." }, 400);
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return jsonResponse({ error: "Request body must be a JSON object." }, 400);
  }

  const role = validateTextField(payload, "role");
  const goal = validateTextField(payload, "goal");
  const source = validateTextField(payload, "source");
  const fieldError = role.error || goal.error || source.error;
  if (fieldError) {
    return jsonResponse({ error: fieldError }, 400);
  }

  let markComplete = false;
  if (Object.prototype.hasOwnProperty.call(payload, "complete")) {
    if (typeof payload.complete !== "boolean") {
      return jsonResponse({ error: "complete must be a boolean." }, 400);
    }
    markComplete = payload.complete;
  }

  const nextRole = role.provided ? role.value : session.role ?? null;
  const nextGoal = goal.provided ? goal.value : session.goal ?? null;
  const nextSource = source.provided ? source.value : session.source ?? null;
  const nowIso = new Date().toISOString();
  const nextCompletedAt = markComplete
    ? session.completed_at ?? nowIso
    : session.completed_at ?? null;

  const saved = await env.DB.prepare(
    `INSERT INTO onboarding (user_id, role, goal, source, completed_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6)
     ON CONFLICT(user_id) DO UPDATE SET
       role = excluded.role,
       goal = excluded.goal,
       source = excluded.source,
       completed_at = excluded.completed_at,
       updated_at = excluded.updated_at
     RETURNING role, goal, source, completed_at, updated_at`
  )
    .bind(session.user_id, nextRole, nextGoal, nextSource, nextCompletedAt, nowIso)
    .first();

  return jsonResponse({ onboarding: saved });
}

export default {
  async fetch(request, env) {
    const requestUrl = new URL(request.url);
    const { pathname } = requestUrl;
    const method = request.method;

    try {
      if (pathname === "/auth/github") {
        if (method !== "GET") {
          return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "GET" });
        }
        return handleGithubStart(requestUrl, env);
      }

      if (pathname === "/auth/github/callback") {
        if (method !== "GET") {
          return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "GET" });
        }
        return await handleGithubCallback(request, requestUrl, env);
      }

      if (pathname === "/auth/logout") {
        if (method !== "POST") {
          return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "POST" });
        }
        return await handleLogout(request, requestUrl, env);
      }

      if (pathname === "/api/me") {
        if (method !== "GET") {
          return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "GET" });
        }
        return await handleGetMe(request, env);
      }

      if (pathname === "/api/onboarding") {
        if (method !== "POST") {
          return jsonResponse({ error: "Method not allowed." }, 405, { Allow: "POST" });
        }
        return await handlePostOnboarding(request, requestUrl, env);
      }

      if (pathname.startsWith("/api/") || pathname.startsWith("/auth/")) {
        return jsonResponse({ error: "Not found." }, 404);
      }

      return jsonResponse({ error: "Not found." }, 404);
    } catch (err) {
      console.error("Unhandled Worker error:", err && err.message ? err.message : String(err));
      return jsonResponse({ error: "Internal server error." }, 500);
    }
  },
};
