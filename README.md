# Zero (`zero-core` v0)

Local-first Agentic Development Environment (ADE) and software factory written in Blood.

Zero wraps headless CLI coding agents (`opencode`, `agy`) inside a bubblewrap (`bwrap`) sandbox with:
- Isolated Git worktrees outside managed repos (`~/.local/share/zero/worktrees/<repo>-<hash8>/<task-id>`)
- Deterministic SQLite state machine with write-ahead `task_events` (`~/.local/share/zero/zero.db`)
- Pre-flight Etch memory injection and deterministic post-flight `etch save` + deduplicated `lessons.md`
- Verification gate execution and retry-with-feedback (tail 8 KiB, ANSI-stripped)
- Provider rate-limit fallback and exponential backoff (`opencode` → `agy`)
- Read-only Blood Browser CLI mounted inside the worker sandbox

See [zero_ade_specification.md](zero_ade_specification.md) and [zero_ade_solutions.md](zero_ade_solutions.md) for architecture contracts and §13 spike findings.

## Prerequisites

- **Blood `0.0.30`** (pinned; check `blood guide upgrading` before bumping)
- **Clang 16+** (arm64: 18+). Note: Clang `23.1.5` triggers an O2 loop-vectorization miscompile warning from Blood. Install Clang `23.1.8+` or set `BLOOD_CC` to a working Clang binary if builds misbehave.
- **`bubblewrap` (`bwrap`)** (tested on `0.13.1`) — required unless `ZERO_UNSANDBOXED=1` is set for development
- **`git`**
- **`etch`** (`0.1.1`) — required for pre-flight memory search and post-flight save
- **Workers:** `opencode` (`v2.6.7`) and/or `agy` (`1.6.1`)
- **Headless browser (optional tool in sandbox):** `blood-browser` (`0.1.14`, no Chromium)

## Build & Install

```sh
blood check
blood lint
blood test
blood build -o ~/.local/bin/zero
```

(The repository ignores `/zero_core` if you build locally with `blood build -o ./zero_core`.)

## Configuration

### Per-repo `.zero/factory.yaml` (required)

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
```

If `.zero/factory.yaml` is missing or invalid, `zero run` refuses before creating a worktree and exits `3`.

### Optional `~/.config/zero/config.yaml` (mode `0600`)

```yaml
data_dir: /home/<user>/.local/share/zero
workers: [opencode, agy]
worker_timeout_sec: 900
task_timeout_sec: 1800
models:
  opencode: ""
  agy: ""
```

Environment overrides for development/tests: `ZERO_CONFIG`, `ZERO_DATA_DIR`, `ZERO_ETCH_BIN`, `ZERO_ETCH_DB`, `ZERO_OPENCODE_BIN`, `ZERO_AGY_BIN`, `ZERO_FAKE_WORKER_BIN`, `ZERO_BLOOD_BROWSER_BIN`, `ZERO_UNSANDBOXED=1` (loudly disables `bwrap`).

## CLI Usage

```sh
zero run <repo> "<task prompt>"
zero status [<id>]
zero list
zero diff <id>
zero logs <id>
zero approve <id>
zero reject <id> [--cleanup]
zero cancel <id>
```

### Exit codes

- `0` — `review_ready` / success
- `1` — `failed` (attempts exhausted, Etch post-flight failure, git/worktree failure, cancelled)
- `2` — `blocked` (all providers rate-limited/unavailable)
- `3` — usage, config, or environment error (missing `.zero/factory.yaml`, missing `bwrap`, Etch pre-flight failure, invalid state for approve/reject, etc.)

### Artifacts & State

- SQLite DB & lock: `~/.local/share/zero/zero.db`, `~/.local/share/zero/daemon.lock`
- Per-task artifacts: `~/.local/share/zero/tasks/<task-id>/` (`prompt.md`, `attempt-<n>-<provider>.jsonl|log`, `verify-<n>-<name>.log`, `diff.patch`, `retro.md`)
- Worktrees: `~/.local/share/zero/worktrees/<repo-name>-<hash8>/<task-id>` on branch `zero/<task-id>`
- Deduplicated lessons: `~/.local/share/zero/repos/<hash8>/lessons.md` (Zero never edits a managed repo's `AGENTS.md`/`SKILL.md`)

`zero approve <id>` refuses if the checkout is dirty, on a different branch, or if the base branch moved since `base_commit`. Otherwise it commits worktree edits onto `zero/<id>`, merges with `git merge --no-ff`, removes the worktree, and deletes the merged branch.

`zero reject <id>` removes the worktree and keeps branch `zero/<id>` unless `--cleanup` is passed.

## Ops Reference (v0.1 Daemon Preparation)

The persistent `zero daemon` subcommand is planned for v0.1. For reference:

### User systemd unit (`~/.config/systemd/user/zero-daemon.service`)

```ini
[Unit]
Description=Zero daemon
[Service]
ExecStart=%h/.local/bin/zero daemon
Restart=always
RestartSec=5
[Install]
WantedBy=default.target
```

Enable lingering once so the user manager stays alive after logout:

```sh
loginctl enable-linger "$USER"
```

### Lid-closed survival (`/etc/systemd/logind.conf.d/zero.conf`, requires sudo)

```ini
[Login]
HandleLidSwitch=ignore
HandleLidSwitchExternalPower=ignore
HandleLidSwitchDocked=ignore
```

Reload `systemd-logind` (`sudo systemctl restart systemd-logind`) after editing.

## Out of Scope in v0

Planner JSON fan-out, parallel implementers, `zero daemon` / HTTP API / Tailscale serve, `ntfy` push, mobile/PWA UI, Ollama adapter, egress-restricted sandbox, browser evidence config block / CDP service, and lesson promotion UI.
