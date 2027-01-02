<p align="center">
  <img src="assets/brand/zero-mark-ruby-256.png" width="128" alt="Zero logo">
</p>

# Zero

**A local-first Agentic Development Environment (ADE) and software factory, written in [Blood](https://blood-lang.org/).**

Zero takes a task for a git repository, runs a headless coding agent inside a sandboxed worktree, enforces the repository's verification gate, retries with feedback, and stops for a human `approve` or `reject`. State lives locally in SQLite; project memory lives in [Etch](https://tryetch.site). No cloud telemetry, no paid-only dependencies, no Chromium.

> **Status:** `zero-core` v0, v0.1a (planner + read-only explorer), v0.1b (`zero daemon` + authenticated loopback HTTP API), v0.1c (`init`, `retry`, `promote`, `ntfy`), v0.1d (optional browser evidence block), v0.1e (single-worker trust-boundary hardening), v0.1f (`inbox` + `rework`), and v0.1g (`doctor` + smart `init`) are implemented and verified. Live `opencode` (`opencode/deepseek-v4.1-flash-free`) passed both the v0 smoke test and the v0.1a planner smoke test (`plan_ready`); `agy` requires `agy login` before it can act as a fallback.

## What v0 does

```text
zero run <repo> "<task>"
  1. Validate .zero/factory.yaml
  2. Pre-flight: search Etch for relevant project memories and inject them (6 KiB cap)
  3. Create an isolated git worktree + branch zero/<task-id>
  4. Planning (`planning`): ask the configured provider chain (read-only) for strict JSON subtasks; on invalid JSON, timeout, empty subtasks, unknown role, or zero implementers, log `plan_degraded` and downgrade to one implementer with the original prompt
  5. Run any read-only explorer subtasks sequentially (`--ro-bind` worktree + `zero-explorer`/`--mode plan`); inject combined reports (capped at 8 KiB) into implementer prompts
  6. Run implementer subtask(s) sequentially inside the same rw `bwrap` worktree with a read-only Blood Browser CLI
  7. Run the repo's verify commands once per attempt in the worktree
  8. On gate failure: feed back the last 8 KiB of output and retry in the same worktree
  9. On gate pass: write diff.patch + deterministic retro + Etch save, then wait at review_ready
  10. Human runs zero approve (merge --no-ff + cleanup) or zero reject [--cleanup]
```

If all providers are rate-limited/unavailable the task becomes `blocked`; infra failures fall back within the same attempt. If the process dies mid-task, boot recovery requeues interrupted work from the write-ahead `task_events` log.

## Scope

| Included in v0 (`zero-core`) | Deferred |
|---|---|
| `planning` state + strict JSON planner (downgrades on bad output) | v0.1e: managed Blood Browser/CDP/MCP service |
| Sequential read-only explorer (`--ro-bind` worktree) + sequential implementers (single gate) | v0.2: parallel implementers, Ollama adapter, egress-restricted sandbox |
| `zero daemon` + authenticated loopback HTTP API + CLI daemon routing | Later: mobile PWA, analytics/dashboard, multi-user |
| `zero init`, `zero retry [--detach]`, `zero promote`, optional `ntfy` push | |
| Optional `.zero/factory.yaml` `browser:` evidence (`ui.png`, `ui.json`, `ui.md`) | |
| `opencode` → `agy` fallback with backoff | |
| Verification gate + retry-with-feedback | |
| Etch pre-flight injection + deterministic post-flight save + lessons | |
| SQLite state, write-ahead events, crash recovery, single-instance lock | |
| Approve/reject/cleanup CLI, artifacts, bwrap sandbox, Blood Browser CLI | |

Design contracts live in [`docs/zero_ade_solutions.md`](docs/zero_ade_solutions.md) (v0 companion; wins on conflict) and [`docs/zero_ade_specification.md`](docs/zero_ade_specification.md) (base spec).

## Prerequisites

| Tool | Version / notes |
|---|---|
| **Blood** | `0.0.30` pinned (see `package.lock`) |
| **Clang** | 16+ (arm64: 18+). Clang `23.1.5` prints a known O2 loop-vectorization warning; upgrade to `23.1.8+` or set `BLOOD_CC` if builds misbehave |
| **git** | required |
| **bubblewrap** (`bwrap`) | tested on `0.13.1`; required unless `ZERO_UNSANDBOXED=1` for development |
| **Etch** | tested on `0.1.1`; required for pre-flight search and post-flight save |
| **Workers** | `opencode` (`v2.6.7`) and/or `agy` (`1.6.1`, needs login); at least one for live runs |
| **blood-browser** | `0.1.14`; optional worker tool, mounted read-only into the sandbox |
| **SQLite** | via official Blood `bsqlite` package; no system CLI required |

## Quickstart

```sh
git clone https://github.com/ZeroiJ/zero.git
cd zero

blood check
blood lint
blood test --show-output
blood build -o ~/.local/bin/zero
```

Initialize `.zero/factory.yaml` in a repo (auto-detects Blood, Rust, Go, Node.js, or Python with generic fallback; refuses to overwrite; never auto-commits), then check your environment read-only:

```sh
zero init [/path/to/repo]
zero doctor [/path/to/repo]
```

`zero doctor` never runs repo `verify:` commands, never writes state or SQLite, never prints secrets (`api.token`, `ntfy.topic`), and does not test provider logins (no quota consumed). It exits `0` when there are no `fail:` lines (warnings allowed) and `3` otherwise.

Run from a repository that has a `.zero/factory.yaml`:

```sh
zero run /path/to/repo "Add input validation to the config loader"
zero retry [--detach] <task-id>
zero rework [--detach] <task-id> --note "Keep errors concise"
zero inbox
zero promote AGENTS.md   # or SKILL.md (merges proposed lessons inside markers; never commits)
zero list
zero status <task-id>
zero diff <task-id>
zero logs <task-id>
zero approve <task-id>
# or
zero reject <task-id> [--cleanup]
```

### Configuration

Per-repo `.zero/factory.yaml` (required; missing or invalid exits `3`):

```yaml
version: 1
verify:
  - name: build
    run: "make build"
    timeout_sec: 300
  - name: test
    run: "make test"
    timeout_sec: 300
retry:
  max_attempts: 2
workers: [opencode, agy]
# Optional browser evidence (captured on host after verify passes, loopback only):
# browser:
#   url: "http://127.0.0.1:3000/"
#   wait_for: "main"                 # optional
#   screenshot: true                 # optional, default true -> artifacts/ui.png
#   extract: '{"title":"h1"}'        # optional JSON {"field":"selector"} -> artifacts/ui.json
```

When `browser:` is set, `url` must be `http://` or `https://` targeting loopback (`127.0.0.1`, `localhost`, or `[::1]`) without userinfo/credentials; `file://`, non-loopback hosts, unknown keys, and `screenshot: false` with no `extract` exit `3` (API `400`) before creating a worktree. After `verify` commands pass, Zero runs `blood-browser` on the trusted host (60s timeout per step, `--allow-origin <origin>` to block cross-origin redirects) writing `ui.png` (PNG signature checked, `<= 10 MiB`), `ui.json` (valid JSON, `<= 1 MiB`), and `ui.md` into the task artifacts dir (never the worktree). Any capture failure (missing binary, non-zero exit, timeout, redirect block, empty/oversized/bad PNG, invalid/oversized JSON) feeds into retry-with-feedback as a gate failure and transitions to `failed` if attempts are exhausted.

Optional user config `~/.config/zero/config.yaml` (mode `0600`; required `api.token` for `zero daemon`):

```sh
mkdir -p ~/.config/zero
openssl rand -hex 32
chmod 600 ~/.config/zero/config.yaml
```

```yaml
data_dir: /home/<user>/.local/share/zero
workers: [opencode, agy]
worker_timeout_sec: 900
task_timeout_sec: 1800
models:
  opencode: ""
  agy: ""
api:
  port: 7777
  token: "<paste openssl rand -hex 32 output>"
ntfy:                                # optional push notifications (secret random topic)
  url: https://ntfy.sh
  topic: "<random [A-Za-z0-9_-]+ topic>"
```

When `ntfy` is configured, Zero sends a best-effort `POST <url>/<topic>` (timeout `<= 5s`) with body `zero: task <short-id> <status> (<repo-name>)` only when a task reaches `review_ready` or `failed`, never including prompts, diffs, logs, or error details. Delivery outcomes are recorded as `ntfy_sent` / `ntfy_error` (with the topic redacted).

Environment overrides (development/tests): `ZERO_CONFIG`, `ZERO_DATA_DIR`, `ZERO_API_PORT`, `ZERO_API_TOKEN`, `ZERO_ETCH_BIN`, `ZERO_ETCH_DB`, `ZERO_OPENCODE_BIN`, `ZERO_AGY_BIN`, `ZERO_FAKE_WORKER_BIN`, `ZERO_BLOOD_BROWSER_BIN`, `ZERO_UNSANDBOXED=1` (loudly disables `bwrap`).

## Daemon & HTTP API (v0.1b)

Start the foreground daemon (requires `api.token` or `ZERO_API_TOKEN`; exits `3` if missing):

```sh
zero daemon
```

When `zero daemon` is reachable on `http://127.0.0.1:<port>`, `zero run`, `zero run --detach`, `zero retry`, `zero rework`, `zero approve`, `zero reject`, and `zero cancel` automatically route through the API. When no daemon is running, synchronous local CLI behavior stays unchanged. `inbox`, `list`, `status`, `diff`, and `logs` read SQLite (WAL) / artifacts directly.

The daemon binds **only `127.0.0.1`**, rejects non-loopback `Host` headers (`403`), caps request bodies at `64 KiB` (`413`), returns JSON only, and requires `Authorization: Bearer <token>` on every `/api/*` route (`401`, constant-time comparison).

```sh
TOKEN="<your token>"
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:7777/api/health
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:7777/api/inbox
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:7777/api/tasks
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"repo":"/path/to/repo","prompt":"Fix the failing test"}' \
  http://127.0.0.1:7777/api/tasks
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:7777/api/tasks/<id>
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:7777/api/tasks/<id>/diff
curl -H "Authorization: Bearer $TOKEN" http://127.0.0.1:7777/api/tasks/<id>/logs
curl -X POST -H "Authorization: Bearer $TOKEN" http://127.0.0.1:7777/api/tasks/<id>/approve
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"cleanup":false}' http://127.0.0.1:7777/api/tasks/<id>/reject
curl -X POST -H "Authorization: Bearer $TOKEN" http://127.0.0.1:7777/api/tasks/<id>/cancel
curl -X POST -H "Authorization: Bearer $TOKEN" http://127.0.0.1:7777/api/tasks/<id>/retry
curl -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"note":"Add missing edge-case test"}' http://127.0.0.1:7777/api/tasks/<id>/rework
```

Expose over Tailscale (when installed; tailnet-only TLS):

```sh
tailscale serve --bg http://127.0.0.1:7777
```

### Exit codes

| Code | Meaning |
|---|---|
| `0` | `review_ready` / success |
| `1` | `failed` (attempts exhausted, Etch post-flight failure, git/worktree failure, cancelled) |
| `2` | `blocked` (all providers rate-limited/unavailable) |
| `3` | usage, config, or environment error |

### State & artifacts

- SQLite DB + lock: `~/.local/share/zero/zero.db`, `~/.local/share/zero/daemon.lock`
- Task artifacts: `~/.local/share/zero/tasks/<task-id>/` — `prompt.md`, `attempt-<n>-<provider>.jsonl|log`, `verify-<n>-<name>.log`, `diff.patch`, `receipt.json`, `retro.md` (plus `ui.png`, `ui.json`, `ui.md` when `browser:` is configured)
- Worktrees: `~/.local/share/zero/worktrees/<repo-name>-<hash8>/<task-id>` on branch `zero/<task-id>`
- Lessons & proposals: `~/.local/share/zero/repos/<hash8>/lessons.md` and `proposed/AGENTS.md` (Zero never edits a managed repo's `AGENTS.md`/`SKILL.md` automatically; run `zero promote AGENTS.md` or `zero promote SKILL.md` to merge inside `<!-- zero:lessons:start -->` ... `<!-- zero:lessons:end -->`)

`zero approve <id>` refuses if the checkout is dirty, on a different branch, the base branch moved since `base_commit`, or `receipt.json` is missing/mismatched against the canonical worktree diff (prevents post-gate edits/untracked files from being merged); it warns (without blocking) if `tests_modified` or `factory_config_modified` is true. `zero reject <id>` removes the worktree and keeps the branch unless `--cleanup` is passed.

## How it works

- **Language:** all orchestration code is Blood (`zero_core` package; official deps `yaml`, `ansi`, `bsqlite`, `http`, `tls.awslc`).
- **Workers are untrusted:** launched inside `bwrap` with `--unshare-pid --unshare-ipc --unshare-uts --die-with-parent`, a minimal mount set, `--clearenv`, and no `~/.ssh`, `~/.gnupg`, `~/.etch`, or `~/.config/zero`. Verification commands are trusted/repo-owner authored and run unsandboxed in the worker-mutated worktree — so Zero protects the host from worker processes, **not** from a worker modifying build/test scripts in the worktree (use trusted repos only until blind/strict verify lands in v0.2).
- **Provider data note (docs checked 2027-01-02; not legal advice):** OpenCode free models may log/retain data depending on the model provider (check the current model card before sending sensitive code). `agy` permits unmodified headless CLI use under its user auth, but forbids token extraction, proxying, or seat sharing.
- **Etch:** worker-side hooks are disabled in the sandbox; Zero runs deterministic `etch search` / `etch save --project <realpath(repo)>` itself and stores lessons outside the repo.
- **Blood Browser:** the CLI is mounted read-only into the worker sandbox, and optional `browser:` blocks capture host-side evidence (`ui.png`, `ui.json`, `ui.md`) after verify commands pass. A daemon-managed CDP/MCP service is deferred to v0.1e.
- **Single instance & per-repo locking:** one active task per repo in v0; a second daemon instance exits `3`.

See [`docs/zero_ade_solutions.md`](docs/zero_ade_solutions.md) for the full state machine, retry loop, adapter contracts, and §13 spike findings.

## Documentation

- [docs/ONBOARDING.md](docs/ONBOARDING.md) — start here: mental model, repo map, setup, first tasks
- [CONTRIBUTING.md](CONTRIBUTING.md) — workflow, coding rules, tests, PR checklist
- [docs/zero_ade_specification.md](docs/zero_ade_specification.md) — mission, constraints, pillars, rules
- [docs/zero_ade_solutions.md](docs/zero_ade_solutions.md) — v0 contracts and spike results
- [assets/brand/README.md](assets/brand/README.md) — official mark, palette, usage rules
- [ui/analytics/README.md](ui/analytics/README.md) — design-only analytics dashboard prototype (sample data, not wired)

## Repository layout

```text
src/                 Blood package source (CLI, config, store, adapters, pipeline)
tests/               Unit + integration tests (`blood test`)
docs/                Spec, v0 contracts, onboarding
assets/brand/        Official logo files and brand usage rules
ui/analytics/        Design-only analytics dashboard prototype (sample data, not wired)
ops/                 Reference systemd user unit and logind drop-in (not auto-installed)
package.blood        Blood package manifest (entry point, deps, src root)
package.lock         Locked official dependency versions
```

## Ops Reference (v0.1 Daemon Preparation)

Reference unit and lid-closed drop-in live in [`ops/zero-daemon.service`](ops/zero-daemon.service) and [`ops/logind-zero.conf`](ops/logind-zero.conf) (not installed automatically).

```ini
# ~/.config/systemd/user/zero-daemon.service
[Unit]
Description=Zero daemon
[Service]
ExecStart=%h/.local/bin/zero daemon
Restart=always
RestartSec=5
[Install]
WantedBy=default.target
```

Enable lingering so the user manager stays alive after logout:

```sh
loginctl enable-linger "$USER"
```

Lid-closed survival (`/etc/systemd/logind.conf.d/zero.conf`, requires sudo):

```ini
[Login]
HandleLidSwitch=ignore
HandleLidSwitchExternalPower=ignore
HandleLidSwitchDocked=ignore
```

Reload `systemd-logind` (`sudo systemctl restart systemd-logind`) after editing.

## Known v0 limits

- Live `opencode` runs are smoke-tested manually (not part of `blood test`, which uses fakes); `agy` is unauthenticated on a fresh host until `agy login` is run (its auth failure is classified as `auth` and blocks the provider for 1 hour without consuming an attempt).
- `zero cancel` records `cancel_requested`, signals the active worker process group (`-pid`), and `run_proc_tracked` polls SQLite every ~250 ms to abort resistant children; a worker that ignores `SIGTERM` inside a short window waits up to ~250 ms for `abort()`.
- The sandbox still shares the host network namespace in v0.1e (`--unshare-net` / egress proxy, per-task provider-state isolation, managed `blood-browser serve` inside worker `bwrap`, and blind verifier are deferred to v0.2).
- Boot recovery kills the recorded `active_pid` pgid before clearing the DB row and stops requeuing after 3 consecutive interruptions (`crash_loop`), but does not yet check `/proc/<pid>/stat` start time for PID reuse.
- No daemon-managed Blood Browser/CDP/MCP service, parallel implementers, Ollama adapter, egress restriction, or analytics dashboard yet.

## License

No license file has been added yet; treat the repository as private/all-rights-reserved until one is chosen.

*Built with [Blood](https://blood-lang.org/).*
