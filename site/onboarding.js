"use strict";

const panelLoading = document.getElementById("panel-loading");
const panelSignedOut = document.getElementById("panel-signed-out");
const panelForm = document.getElementById("panel-form");
const panelDone = document.getElementById("panel-done");

const authError = document.getElementById("auth-error");
const form = document.getElementById("onboarding-form");
const inputRole = document.getElementById("input-role");
const inputGoal = document.getElementById("input-goal");
const inputSource = document.getElementById("input-source");
const goalCount = document.getElementById("goal-count");
const btnFinish = document.getElementById("btn-finish");
const btnSave = document.getElementById("btn-save");
const btnEdit = document.getElementById("btn-edit");
const btnSignOut = document.getElementById("btn-sign-out");
const btnSignOutDone = document.getElementById("btn-sign-out-done");
const formNotice = document.getElementById("form-notice");
const doneNotice = document.getElementById("done-notice");
const doneSummary = document.getElementById("done-summary");
const doneTimestamp = document.getElementById("done-timestamp");

const ERROR_MESSAGES = {
  access_denied: "GitHub sign-in was cancelled. Try again when ready.",
  oauth_failed: "GitHub sign-in failed. Try again or check Worker logs.",
  invalid_state: "Your sign-in session expired or did not match. Start sign-in again.",
  not_configured: "GitHub OAuth is not configured on this deployment yet.",
};

let currentUser = null;
let currentOnboarding = null;

function showPanel(target) {
  for (const el of [panelLoading, panelSignedOut, panelForm, panelDone]) {
    if (el) el.hidden = el !== target;
  }
}

function setNotice(el, message, kind) {
  if (!el) return;
  if (!message) {
    el.hidden = true;
    el.textContent = "";
    el.className = "notice";
    return;
  }
  el.textContent = message;
  el.className = kind ? `notice notice-${kind}` : "notice";
  el.hidden = false;
}

function safeAvatarUrl(url) {
  if (typeof url !== "string") return "";
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" && parsed.hostname === "avatars.githubusercontent.com") {
      return parsed.toString();
    }
  } catch {
    return "";
  }
  return "";
}

function renderIdentity(prefix, user) {
  const loginEl = document.getElementById(`${prefix}-login`);
  const avatarEl = document.getElementById(`${prefix}-avatar`);
  if (loginEl) loginEl.textContent = user && user.login ? `@${user.login}` : "Signed in";
  if (avatarEl) {
    const src = user ? safeAvatarUrl(user.avatar_url) : "";
    if (src) {
      avatarEl.src = src;
      avatarEl.alt = user.login ? `${user.login}'s GitHub avatar` : "";
      avatarEl.hidden = false;
    } else {
      avatarEl.removeAttribute("src");
      avatarEl.hidden = true;
    }
  }
}

function updateGoalCount() {
  if (goalCount && inputGoal) {
    goalCount.textContent = String(inputGoal.value.length);
  }
}

function populateForm(onboarding) {
  if (inputRole) inputRole.value = onboarding && onboarding.role ? onboarding.role : "";
  if (inputGoal) inputGoal.value = onboarding && onboarding.goal ? onboarding.goal : "";
  if (inputSource) inputSource.value = onboarding && onboarding.source ? onboarding.source : "";
  updateGoalCount();
}

function renderSummary(onboarding) {
  if (!doneSummary) return;
  doneSummary.textContent = "";

  const entries = [
    ["Role", onboarding && onboarding.role ? onboarding.role : "Not provided"],
    ["Looking for", onboarding && onboarding.goal ? onboarding.goal : "Not provided"],
    ["Source", onboarding && onboarding.source ? onboarding.source : "Not provided"],
  ];

  for (const [label, value] of entries) {
    const row = document.createElement("div");
    const dt = document.createElement("dt");
    const dd = document.createElement("dd");
    dt.textContent = label;
    dd.textContent = value;
    row.appendChild(dt);
    row.appendChild(dd);
    doneSummary.appendChild(row);
  }

  if (doneTimestamp) {
    if (onboarding && onboarding.completed_at) {
      const date = new Date(onboarding.completed_at);
      doneTimestamp.textContent = Number.isNaN(date.getTime())
        ? "Onboarding complete"
        : `Completed ${date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}`;
    } else {
      doneTimestamp.textContent = "Onboarding complete";
    }
  }
}

function showSignedOut() {
  showPanel(panelSignedOut);
  const params = new URLSearchParams(window.location.search);
  const code = params.get("error");
  if (code && authError) {
    const msg = Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, code)
      ? ERROR_MESSAGES[code]
      : ERROR_MESSAGES.oauth_failed;
    setNotice(authError, msg, "error");
  }
}

async function loadSession() {
  try {
    const res = await fetch("/api/me", {
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    if (res.status === 401) {
      showSignedOut();
      return;
    }
    if (!res.ok) {
      showSignedOut();
      setNotice(authError, `Could not load your session (HTTP ${res.status}).`, "error");
      return;
    }
    const data = await res.json();
    currentUser = data.user || null;
    currentOnboarding = data.onboarding || null;
    renderIdentity("user", currentUser);
    renderIdentity("done", currentUser);
    populateForm(currentOnboarding);

    if (currentOnboarding && currentOnboarding.completed_at) {
      renderSummary(currentOnboarding);
      showPanel(panelDone);
    } else {
      showPanel(panelForm);
    }
  } catch {
    showSignedOut();
    setNotice(authError, "Network error while checking your session. Reload to retry.", "error");
  }
}

async function saveOnboarding(complete) {
  setNotice(formNotice, "", "");
  if (btnFinish) btnFinish.disabled = true;
  if (btnSave) btnSave.disabled = true;

  const payload = {
    role: inputRole ? inputRole.value.trim() : "",
    goal: inputGoal ? inputGoal.value.trim() : "",
    source: inputSource ? inputSource.value.trim() : "",
    complete: Boolean(complete),
  };

  try {
    const res = await fetch("/api/onboarding", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (res.status === 401) {
      showSignedOut();
      setNotice(authError, "Your session expired. Sign in again to save.", "error");
      return;
    }

    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setNotice(formNotice, body.error || `Save failed (HTTP ${res.status}).`, "error");
      return;
    }

    currentOnboarding = body.onboarding || currentOnboarding;
    if (complete) {
      renderSummary(currentOnboarding);
      setNotice(doneNotice, "", "");
      showPanel(panelDone);
    } else {
      setNotice(formNotice, "Progress saved.", "ok");
    }
  } catch {
    setNotice(formNotice, "Network error while saving. Try again.", "error");
  } finally {
    if (btnFinish) btnFinish.disabled = false;
    if (btnSave) btnSave.disabled = false;
  }
}

async function signOut(targetNotice) {
  try {
    const res = await fetch("/auth/logout", {
      method: "POST",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      setNotice(targetNotice, `Sign-out failed (HTTP ${res.status}).`, "error");
      return;
    }
    window.location.assign("/");
  } catch {
    setNotice(targetNotice, "Network error while signing out. Try again.", "error");
  }
}

if (inputGoal) inputGoal.addEventListener("input", updateGoalCount);
if (form) {
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    saveOnboarding(true);
  });
}
if (btnSave) btnSave.addEventListener("click", () => saveOnboarding(false));
if (btnEdit) {
  btnEdit.addEventListener("click", () => {
    populateForm(currentOnboarding);
    setNotice(formNotice, "", "");
    showPanel(panelForm);
  });
}
if (btnSignOut) btnSignOut.addEventListener("click", () => signOut(formNotice));
if (btnSignOutDone) btnSignOutDone.addEventListener("click", () => signOut(doneNotice));

loadSession();
