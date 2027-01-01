import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

function createFakeDB() {
  let nextUserId = 1;
  const users = new Map(); // github_id -> row
  const usersById = new Map(); // id -> row
  const sessions = new Map(); // token_hash -> row
  const onboarding = new Map(); // user_id -> row

  function prepare(sql) {
    const normalized = sql.replace(/\s+/g, " ").trim();
    return {
      _args: [],
      bind(...args) {
        this._args = args;
        return this;
      },
      async first() {
        if (normalized.startsWith("INSERT INTO users")) {
          const [github_id, login, avatar_url, email] = this._args;
          let row = users.get(github_id);
          if (!row) {
            row = {
              id: nextUserId++,
              github_id,
              login,
              avatar_url,
              email,
              created_at: new Date().toISOString(),
            };
            users.set(github_id, row);
            usersById.set(row.id, row);
          } else {
            row.login = login;
            row.avatar_url = avatar_url;
            row.email = email;
          }
          return { id: row.id };
        }
        if (normalized.includes("FROM sessions s JOIN users u")) {
          const [token_hash, nowIso] = this._args;
          const s = sessions.get(token_hash);
          if (!s || s.expires_at <= nowIso) return null;
          const u = usersById.get(s.user_id);
          if (!u) return null;
          const o = onboarding.get(u.id) || {};
          return {
            token_hash: s.token_hash,
            user_id: u.id,
            github_id: u.github_id,
            login: u.login,
            avatar_url: u.avatar_url,
            created_at: u.created_at,
            role: o.role ?? null,
            goal: o.goal ?? null,
            source: o.source ?? null,
            completed_at: o.completed_at ?? null,
            updated_at: o.updated_at ?? null,
          };
        }
        if (normalized.startsWith("INSERT INTO onboarding")) {
          const [user_id, role, goal, source, completed_at, updated_at] = this._args;
          const row = { user_id, role, goal, source, completed_at, updated_at };
          onboarding.set(user_id, row);
          return { role, goal, source, completed_at, updated_at };
        }
        throw new Error(`Unhandled first(): ${normalized}`);
      },
      async run() {
        if (normalized.startsWith("DELETE FROM sessions WHERE expires_at <=")) {
          const [cutoff] = this._args;
          for (const [k, s] of sessions) {
            if (s.expires_at <= cutoff) sessions.delete(k);
          }
          return { success: true };
        }
        if (normalized.startsWith("DELETE FROM sessions WHERE token_hash =")) {
          sessions.delete(this._args[0]);
          return { success: true };
        }
        if (normalized.startsWith("INSERT INTO sessions")) {
          const [token_hash, user_id, expires_at] = this._args;
          sessions.set(token_hash, {
            token_hash,
            user_id,
            expires_at,
            created_at: new Date().toISOString(),
          });
          return { success: true };
        }
        throw new Error(`Unhandled run(): ${normalized}`);
      },
    };
  }

  return {
    prepare,
    async batch(stmts) {
      const results = [];
      for (const stmt of stmts) results.push(await stmt.run());
      return results;
    },
    _sessions: sessions,
  };
}

function extractCookieValue(setCookies, name) {
  for (const header of setCookies) {
    const match = header.match(new RegExp(`^${name}=([^;]*)`));
    if (match) return match[1];
  }
  return null;
}

test("full OAuth flow (stubbed GitHub), /api/me, onboarding validation, and logout", async () => {
  const DB = createFakeDB();
  const env = {
    DB,
    GITHUB_CLIENT_ID: "test-client-id",
    GITHUB_CLIENT_SECRET: "test-client-secret",
  };
  const origin = "https://zero.example";

  // Unauthenticated /api/me -> 401
  const meAnon = await worker.fetch(new Request(`${origin}/api/me`), env);
  assert.equal(meAnon.status, 401);

  // Start OAuth -> 302 to GitHub with read:user scope and HttpOnly Secure state cookie
  const start = await worker.fetch(new Request(`${origin}/auth/github`), env);
  assert.equal(start.status, 302);
  const location = new URL(start.headers.get("Location"));
  assert.equal(location.origin, "https://github.com");
  assert.equal(location.pathname, "/login/oauth/authorize");
  assert.equal(location.searchParams.get("scope"), "read:user");
  assert.equal(location.searchParams.get("redirect_uri"), `${origin}/auth/github/callback`);
  const startCookies = start.headers.getSetCookie();
  assert.match(startCookies[0], /HttpOnly/);
  assert.match(startCookies[0], /Secure/);
  assert.match(startCookies[0], /SameSite=Lax/);
  const state = extractCookieValue(startCookies, "zero_oauth_state");
  assert.match(state, /^[0-9a-f]{64}$/);

  // Callback with missing/mismatched state -> 400
  const badState = await worker.fetch(
    new Request(`${origin}/auth/github/callback?code=abc&state=${"0".repeat(64)}`, {
      headers: { Cookie: `zero_oauth_state=${state}` },
    }),
    env
  );
  assert.equal(badState.status, 400);

  // Stub fetch for GitHub token + user endpoints
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s === "https://github.com/login/oauth/access_token") {
      return new Response(JSON.stringify({ access_token: "gho_fake_token" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (s === "https://api.github.com/user") {
      return new Response(
        JSON.stringify({
          id: 42,
          login: "octo",
          avatar_url: "https://avatars.githubusercontent.com/u/42?v=4",
          email: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    throw new Error(`Unexpected fetch: ${s}`);
  };

  let sessionToken;
  try {
    const cb = await worker.fetch(
      new Request(`${origin}/auth/github/callback?code=validcode&state=${state}`, {
        headers: { Cookie: `zero_oauth_state=${state}` },
      }),
      env
    );
    assert.equal(cb.status, 302);
    assert.equal(cb.headers.get("Location"), "/onboarding");
    const cbCookies = cb.headers.getSetCookie();
    sessionToken = extractCookieValue(cbCookies, "zero_session");
    assert.match(sessionToken, /^[0-9a-f]{64}$/);
    // Raw session token must not be stored in D1
    assert.equal(DB._sessions.has(sessionToken), false);
    assert.equal(DB._sessions.size, 1);
  } finally {
    globalThis.fetch = origFetch;
  }

  // Authenticated /api/me returns user and null onboarding
  const me = await worker.fetch(
    new Request(`${origin}/api/me`, { headers: { Cookie: `zero_session=${sessionToken}` } }),
    env
  );
  assert.equal(me.status, 200);
  const meBody = await me.json();
  assert.equal(meBody.user.login, "octo");
  assert.equal(meBody.onboarding, null);

  // Bad Origin on POST /api/onboarding -> 403
  const badOrigin = await worker.fetch(
    new Request(`${origin}/api/onboarding`, {
      method: "POST",
      headers: {
        Origin: "https://evil.example",
        "Content-Type": "application/json",
        Cookie: `zero_session=${sessionToken}`,
      },
      body: JSON.stringify({ role: "dev" }),
    }),
    env
  );
  assert.equal(badOrigin.status, 403);

  // Invalid type -> 400
  const badType = await worker.fetch(
    new Request(`${origin}/api/onboarding`, {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        Cookie: `zero_session=${sessionToken}`,
      },
      body: JSON.stringify({ role: 123 }),
    }),
    env
  );
  assert.equal(badType.status, 400);

  // Too long -> 400
  const tooLong = await worker.fetch(
    new Request(`${origin}/api/onboarding`, {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        Cookie: `zero_session=${sessionToken}`,
      },
      body: JSON.stringify({ role: "x".repeat(101) }),
    }),
    env
  );
  assert.equal(tooLong.status, 400);

  // Partial update preserves unset fields and does not set completed_at
  const save1 = await worker.fetch(
    new Request(`${origin}/api/onboarding`, {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        Cookie: `zero_session=${sessionToken}`,
      },
      body: JSON.stringify({ role: "Systems engineer" }),
    }),
    env
  );
  assert.equal(save1.status, 200);
  const s1Body = await save1.json();
  assert.equal(s1Body.onboarding.role, "Systems engineer");
  assert.equal(s1Body.onboarding.completed_at, null);

  // Complete update keeps existing role
  const save2 = await worker.fetch(
    new Request(`${origin}/api/onboarding`, {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        Cookie: `zero_session=${sessionToken}`,
      },
      body: JSON.stringify({ goal: "Repeatable verify gates", complete: true }),
    }),
    env
  );
  assert.equal(save2.status, 200);
  const s2Body = await save2.json();
  assert.equal(s2Body.onboarding.role, "Systems engineer");
  assert.equal(s2Body.onboarding.goal, "Repeatable verify gates");
  assert.ok(s2Body.onboarding.completed_at);

  // Bad Origin on logout -> 403
  const logoutBad = await worker.fetch(
    new Request(`${origin}/auth/logout`, {
      method: "POST",
      headers: { Origin: "https://evil.example", Cookie: `zero_session=${sessionToken}` },
    }),
    env
  );
  assert.equal(logoutBad.status, 403);

  // Valid logout deletes session and clears cookie
  const logout = await worker.fetch(
    new Request(`${origin}/auth/logout`, {
      method: "POST",
      headers: { Origin: origin, Cookie: `zero_session=${sessionToken}` },
    }),
    env
  );
  assert.equal(logout.status, 200);
  assert.equal(DB._sessions.size, 0);
  assert.match(logout.headers.get("Set-Cookie"), /Max-Age=0/);

  // /api/me after logout -> 401
  const meAfter = await worker.fetch(
    new Request(`${origin}/api/me`, { headers: { Cookie: `zero_session=${sessionToken}` } }),
    env
  );
  assert.equal(meAfter.status, 401);
});

test("rejects unconfigured OAuth, hostile avatar_url, and oversized body", async () => {
  const DB = createFakeDB();
  const res = await worker.fetch(new Request("https://zero.example/auth/github"), { DB });
  assert.equal(res.status, 503);

  const origin = "https://zero.example";
  const env = { DB, GITHUB_CLIENT_ID: "id", GITHUB_CLIENT_SECRET: "secret" };
  const start = await worker.fetch(new Request(`${origin}/auth/github`), env);
  const state = extractCookieValue(start.headers.getSetCookie(), "zero_oauth_state");

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url) === "https://github.com/login/oauth/access_token") {
      return new Response(JSON.stringify({ access_token: "tok" }), { status: 200 });
    }
    return new Response(
      JSON.stringify({ id: 9, login: "bob", avatar_url: "javascript:alert(1)" }),
      { status: 200 }
    );
  };

  let token;
  try {
    const cb = await worker.fetch(
      new Request(`${origin}/auth/github/callback?code=ok&state=${state}`, {
        headers: { Cookie: `zero_oauth_state=${state}` },
      }),
      env
    );
    assert.equal(cb.status, 302);
    token = extractCookieValue(cb.headers.getSetCookie(), "zero_session");
  } finally {
    globalThis.fetch = origFetch;
  }

  const me = await worker.fetch(
    new Request(`${origin}/api/me`, { headers: { Cookie: `zero_session=${token}` } }),
    env
  );
  assert.equal((await me.json()).user.avatar_url, null);

  const big = await worker.fetch(
    new Request(`${origin}/api/onboarding`, {
      method: "POST",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        Cookie: `zero_session=${token}`,
      },
      body: JSON.stringify({ goal: "a".repeat(5000) }),
    }),
    env
  );
  assert.equal(big.status, 413);
});
