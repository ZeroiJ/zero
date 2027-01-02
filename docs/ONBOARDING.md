# Onboarding to Zero

Welcome. This document is the fast path from "what is this?" to your first useful contribution.

## The idea in one paragraph

Zero is a **local-first software factory** written in Blood. You give it a task and a repository; it creates an isolated git worktree, injects relevant project memory from Etch, plans subtasks (degrading cleanly on invalid JSON), runs read-only explorers and headless coding agents (`opencode`, falling back to `agy`) inside a hardened `bwrap` sandbox, runs that repository's verification gate (plus optional loopback `blood-browser` evidence), writes a canonical `receipt.json`, retries with feedback, and stops at `review_ready` for a human to `approve`, `rework`, or `reject`. It also includes `zero daemon` (authenticated loopback HTTP API), `zero doctor`, smart `zero init`, `zero inbox`, `zero retry`, `zero promote`, and optional `ntfy` notifications.

No cloud telemetry, no paid-only dependencies, no Chromium. Everything runs on your machine.

## Mental model

```text
queued ──▶ planning ──▶ running ──▶ verifying ──▶ review_ready ──▶ approved
                │            │            │              └─────────▶ rejected
                │            │            └──(gate fail, attempts left)──▶ running
                ├────────────┴──(all providers rate-limited)──▶ blocked ──▶ queued (after wake time)
                ├────────────┴──(attempts exhausted / unrecoverable)──▶ failed
                └────────────┴──(cancel requested / active pgid killed)──▶ cancelled
```

Key invariants worth remembering:

- Every state change is written to `tasks.status` **and** appended to `task_events` in the same SQLite transaction.
- External actions (worker spawn, gate command, git command) are bracketed by `intent` / result events; startup recovery requeues interrupted `planning`/`running`/`verifying` tasks (with a 3-strike `crash_loop` breaker).
- One active task per repo in v0; a single-instance lock prevents two Zero processes fighting over the same state.
- **Workers are untrusted and sandboxed. Verification commands are trusted and unsandboxed.**
- **Etch** is used by Zero deterministically, not by the worker. No `~/.etch` inside the sandbox.
- **Blood Browser** is available as a read-only CLI inside the worker sandbox; it is not Chromium.
- Approve refuses if the checkout is dirty, on the wrong branch, or the base branch moved since `base_commit`.

## Repo map

| Path | Responsibility |
|---|---|
| `src/main.blood` | CLI dispatcher (`daemon`, `doctor`, `init`, `run`, `retry`, `rework`, `promote`, `inbox`, `status`, `list`, `diff`, `logs`, `approve`, `reject`, `cancel`) and exit codes |
| `src/types.blood` | State machine transitions, backoff math, ANSI stripping, feedback tail, memory cap, retro/lesson normalization |
| `src/config.blood` | `.zero/factory.yaml` + optional `~/.config/zero/config.yaml`, env overrides |
| `src/db.blood` | `bsqlite` store: schema, write-ahead events, recovery, backoff state, lesson dedupe, lock |
| `src/proc.blood` | Subprocess spawning with timeout, output capture, process handling |
| `src/git.blood` | Base repo inspection, worktree/branch create/remove, diff, merge |
| `src/etch.blood` | `etch search` pre-flight and `etch save` post-flight wrappers |
| `src/adapters.blood` | `opencode` / `agy` invocations, JSON parsing, `bwrap` profile, Blood Browser mount |
| `src/pipeline.blood` | The task loop: prompt composition, worker attempts, fallback, gate, browser evidence, `receipt.json`, feedback retry, retro/lesson/proposal, `doctor`/`init`/`promote`/`retry`/`rework`/`inbox`, `ntfy`, review lifecycle |
| `src/api.blood` | `zero daemon`, loop/unblock/recovery, authenticated loopback HTTP API (`pkg/http`) |
| `src/client.blood` | Loopback HTTP client for CLI daemon routing (`run`/`--detach`, `approve`, `reject`, `cancel`) |
| `ops/` | Reference `zero-daemon.service` and `logind-zero.conf` examples (not installed automatically) |
| `tests/zero_tests.blood` | Unit + integration tests (temp dirs, fake worker/Etch binaries, `http.call_req`) |
| `docs/zero_ade_specification.md` | Base spec: mission, pillars, constraints |
| `docs/zero_ade_solutions.md` | v0 contracts + §13 spike findings; wins if it conflicts with spec |
| `README.md` | Overview, quickstart, config, CLI, limits |
| `CONTRIBUTING.md` | Coding rules, test gate, change checklist |
| `assets/brand/` | Official logo files and brand rules |
| `ui/analytics/` | Design-only analytics dashboard prototype (sample data, not wired) |
| `package.blood` / `package.lock` | Blood package manifest and locked dependencies |

Total v0 code is about 3.4k lines of Blood. Read in this order: `src/types.blood` → `src/config.blood` → `src/db.blood` → `src/git.blood` → `src/etch.blood` → `src/adapters.blood` → `src/pipeline.blood` → `src/main.blood`.

## First-day setup

1. **Clone and inspect**

   ```sh
   git clone https://github.com/ZeroiJ/zero.git
   cd zero
   git log --oneline -10
   ```

2. **Confirm tools**

   ```sh
   blood version          # expect 0.0.30
   bwrap --version
   etch --version
   blood-browser version
   opencode --version
   agy --version
   ```

   `opencode`/`agy`/`blood-browser` are only needed for live runs; tests use fakes. `agy` needs `agy login` before it can fall back for real.

3. **Run the gate**

   ```sh
   blood check
   blood lint
   blood test --show-output
   blood build -o ./zero_core
   ./zero_core --help
   ```

4. **Optional live smoke test** (uses provider quota; needs an authenticated worker and a scratch repo):

   ```sh
   mkdir -p /tmp/zero-demo/.zero
   cd /tmp/zero-demo
   git init -b main
   cat > .zero/factory.yaml <<'YAML'
   version: 1
   verify:
     - name: check
       run: "test -f hello.txt && grep -q hello hello.txt"
       timeout_sec: 60
   retry:
     max_attempts: 2
   workers: [opencode, agy]
   YAML
   git add . && git commit -m "init demo"

   zero run /tmp/zero-demo "Create hello.txt containing the word hello"
   zero status <task-id>
   zero diff <task-id>
   zero logs <task-id>
   zero approve <task-id>   # or: zero reject <task-id> --cleanup
   ```

   For a no-quota sandbox check, use the test suite's fake binaries and `ZERO_FAKE_WORKER_BIN` / `ZERO_OPENCODE_BIN` / `ZERO_AGY_BIN` overrides (see `tests/zero_tests.blood`). Local state defaults to `~/.local/share/zero`; use `ZERO_DATA_DIR=/tmp/zero-state` for experiments.

## Where to start

- Read the §13 spike results in `docs/zero_ade_solutions.md` — they explain *why* the adapters and bwrap mounts look the way they do.
- Run the tests and read one end-to-end test in `tests/zero_tests.blood`; it's the fastest way to see the pipeline contracts.
- Good first tasks:
  - run a **live** `opencode` smoke test in a scratch repo and report/fix any adapter mismatch (currently untested against live quota)
  - add an end-to-end CLI test harness for the checks the builder ran manually around fake-worker failures and locks
  - improve failure messages where errors are cryptic but behavior is correct
  - help scope v0.1 (daemon/API, planner, browser evidence) only after reading §0 of solutions
- Ask before changing contracts or scope. The project prefers a small correct loop to a broad half-working one.

## Working agreements

- All orchestration code is Blood `0.0.30`; prefer official packages and `blood pkg search` / `blood map` before hand-rolling.
- Fail loudly: no swallowed exit codes, git/verify/Etch errors. Use the documented exit codes.
- Keep commits small; run `blood check`, `blood lint`, `blood test`, `blood build` before pushing.
- Update the docs when behavior changes; if a design decision changes, record it in `docs/zero_ade_solutions.md` (and keep `docs/zero_ade_specification.md` in sync).
- No cloud telemetry, no paid-only dependencies, no Chromium, no editing managed repos' `AGENTS.md`/`SKILL.md`.
- See [`CONTRIBUTING.md`](../CONTRIBUTING.md) for the full checklist and [`README.md`](../README.md) for configuration and artifacts.

## Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| `zero run` exits `3` with missing config | repo has no `.zero/factory.yaml` or invalid YAML/version |
| exits `3` mentioning bwrap | install `bubblewrap`, or use `ZERO_UNSANDBOXED=1` for development only (loud warning) |
| exits `3` at Etch pre-flight | `etch` missing/failing or DB path wrong; check `ZERO_ETCH_BIN`, `ZERO_ETCH_DB` |
| exits `2` | all providers rate-limited/unavailable; retry after `provider_state.blocked_until_ms` |
| `agy` says authentication required | run `agy login` (or keep `opencode` first in `workers`) |
| Blood build prints Clang loop-vectorization warning | known Clang `23.1.5` issue; upgrade Clang to `23.1.8+` or set `BLOOD_CC` |
| `zero cancel` during a live worker | records `cancel_requested`, sends `-TERM` to the recorded worker process group (`-pid`), and polls every ~250 ms to `abort()` if still alive |
