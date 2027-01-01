# Zero — Agentic Development Environment (ADE) & Local Software Factory

> **Target Language:** Blood  
> **Host OS:** Linux (Omarchy / systemd --user, lid-closed headless operation)  
> **Memory Layer:** Etch (`tryetch.site`) — local-only, deterministic session/decision capture (4 ms hook, no daemon)  
> **Workers:** Headless CLI agents (`opencode run`, `agy`, local Ollama fallback)  
> **Headless Browser:** Blood Browser (Context.dev, written in Blood — single ~26 MB binary; CLI, HTTP service, CDP, WebDriver, MCP; no Chromium)

---

## 1. Mission & Core Constraints

**Zero** is a local-first, mobile-controlled control plane and software factory designed to run reliably on **free-tier AI plans and local models**.

1. **Zero Trust in Free-Model Judgment:** Free/small models cannot be relied upon to remember to search memory, spawn sub-agents, or verify their own work. Zero's Blood daemon enforces all three deterministically *around* the worker processes.
2. **Lid-Closed Survival:** Runs as a persistent `systemd --user` daemon (`HandleLidSwitch=ignore` in `logind.conf`). All worker state lives on disk so sessions survive restarts and disconnects.
3. **Mobile-First Control Plane:** Exposes a local HTTP/WebSocket API bound to the **Tailscale** interface for control from a mobile PWA/Android client, plus push alerts (e.g., `ntfy`) only when a verification gate fails or a diff is ready for approval.
4. **No Cloud Factory Bloat:** Skip hosted sandboxes, enterprise SSO, and Slack/Jira triage bots. Keep only the high-leverage core: declarative rules, isolated Git worktrees, strict verification gates, and post-flight retrospectives.

---

## 2. System Architecture

```text
Mobile Client (PWA / Android over Tailscale)
        │  WebSocket / REST
        ▼
┌─────────────────────────────────────────────────────┐
│                 zero-daemon (Blood)                 │
│  • Task Queue & State Machine (SQLite)              │
│  • Free-Plan Rate-Limit Router & Fallback           │
│  • Pre-Flight Memory Injector (Etch CLI / MCP)      │
│  • Worktree Manager (git worktree add/remove)       │
│  • Verification Gate (build / test / lint)          │
│  • Post-Flight Retro & Decision Logger (Etch)       │
└─────────────────────────────────────────────────────┘
        │  spawns bounded headless workers in worktrees
        ▼
  opencode run  |  agy  |  local Ollama
```

---

## 3. The 3 Core Pillars

### A. Memory System (Etch Integration)
- **Use Etch (`npx etch-memory init` / `etch doctor`)** as the initial session and decision memory layer.
- Do **not** rely on free worker models to call Etch's 3 MCP tools on their own.
- **Pre-Flight (Blood Daemon):** Before launching any worker, query Etch for relevant project decisions, past failed-then-passed commands, and user corrections, and *hard-inject* that context into the worker prompt.
- **Post-Flight (Blood Daemon):** Fire `etch hook` on prompts, tool calls, and session ends so outcomes, command fixes, and decision history are recorded deterministically with zero extra LLM calls.
- **State Separation:** Etch handles *session & decision memory*. Zero's own SQLite DB handles *task queues, active worktrees, and worker status*.

### B. Deterministic Sub-Agent Fan-Out (Forcing Free Models)
Workers are dispatched through a strict **3-stage pipeline** enforced in Blood:
1. **Plan / Route Stage:** A router prompt requires a strict JSON output defining bounded subtasks:
   ```json
   {
     "subtasks": [
       { "role": "explorer", "files": ["src/db.blood"], "prompt": "..." },
       { "role": "implementer", "files": ["src/daemon.blood"], "prompt": "..." }
     ]
   }
   ```
2. **Isolated Execution Stage:** Zero parses the JSON and spawns each subtask inside its own **`git worktree`** with scoped permissions (e.g., read-only for `explorer`, edit for `implementer`). Prefer attaching to a warm `opencode serve` instance via `opencode run --attach <url>` to avoid cold-boot latency.
3. **Rate-Limit Fallback:** Wrap worker invocations in a fallback chain across free endpoints (e.g., `agy` / `opencode` free models → secondary free API keys → local Ollama) when HTTP 429 or timeout errors occur.

### C. Software Factory Feedback Loop (Per-Project Self-Improvement)
- Every managed repository stores its factory config and rules in `.zero/` (e.g., `factory.yaml`, project `AGENTS.md`, or `SKILL.md`).
- **Verification Gate:** Every subtask must pass the repo's configured build/test/lint command inside its worktree before its diff is queued for review.
- **UI Evidence & Browser:** **Blood Browser** (`blood-browser`, installed locally) is Zero's default headless browser — available to workers as a CLI/MCP tool and, when configured, capturing UI evidence (screenshot / HTML / Markdown) into the review for web-facing repos. No Chromium dependency; verify commands may still use their own tooling.
- **Retrospective Loop:** On pass (or repeated failure), a lightweight extractor reads the `git diff` + test output, records the lesson via Etch, and proposes updates to that project's `AGENTS.md` / `SKILL.md` so the factory improves per project over time.

---

## 4. MVP / Day-1 Milestone (`zero-core`)

Do **not** build the mobile UI, custom knowledge graph, or dashboard yet. Ship one reliable terminal loop first:

1. Accept a `<repo_path>` and `<task_prompt>`.
2. Query Etch for matching project memories and prepend them to the prompt.
3. Create an isolated `git worktree` for the task.
4. Spawn `opencode run` (with fallback) inside that worktree.
5. Run the repo's test/build command inside the worktree.
6. Log the outcome and trigger `etch hook` with the result and diff summary.
7. Clean up or keep the worktree based on pass/fail status.

---

## 5. Rules for Agents Working on This Repo
- **Language:** Write all daemon, CLI, and core orchestration code in **Blood**. Keep external dependencies minimal.
- **Fail Loudly:** Never swallow subprocess exit codes, `git worktree` errors, or `etch` hook failures.
- **Small, Verifiable Steps:** Make atomic changes per subtask and always run the local build/test gate before reporting completion.
- **No Unapproved Scope:** Do not add cloud telemetry, paid-API-only dependencies, or enterprise auth features.
- **Browser:** Use **Blood Browser** (`blood-browser`) as the default headless browser instead of bundling Chromium/Playwright browsers.