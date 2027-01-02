# Changelog

All notable changes to Zero are recorded in this file.

## [Unreleased]

## [v0.1g] - 2027-01-02

### Added
- `zero doctor [<repo>]`: read-only check of `git`, `bwrap`, `etch`, optional `blood-browser`, `opencode`/`agy` (fails if neither found; never checks login/quota), `ZERO_UNSANDBOXED=1`, user config validity and `0600` mode via `std.sys.Fs.lstat` (secrets never printed), `data_dir`, and optional repo `.zero/factory.yaml` (never runs `verify:` commands; exits `0` without failures, `3` on any `fail:`).
- Smarter `zero init [<repo>]`: auto-detects verify commands from root markers (`package.blood`, `Cargo.toml`, `go.mod`, `package.json` `scripts.build`/`scripts.test`, `pyproject.toml`/`setup.py`/`pytest.ini`, else generic `FACTORY_TEMPLATE`), prints detected stack/commands, validates generated YAML via `parse_factory_yaml`, still refuses overwrite (exit `3`) and never auto-commits.
- Unit/integration tests for all detected stacks, marker priority, `package.json` script variants, generic fallback, and `doctor` failure/warning/secret/no-exec cases (`32/32` tests).
- Updated `--help`, `README.md`, `docs/ONBOARDING.md` (refreshed stale status and command list), and `docs/zero_ade_solutions.md`.

## [v0.1f] - 2027-01-02

### Added
- `zero inbox` (direct SQLite read) and `GET /api/inbox` (loopback/auth/Host checked): lists only `review_ready`, `failed`, and `blocked`, ordered `review_ready` -> `failed` -> `blocked`, oldest `updated_at_ms` first, tie-break by `id` (`nothing needs you` when empty).
- `zero rework [--detach] <id> --note "<text>"` and `POST /api/tasks/{id}/rework`: requeues `review_ready -> queued` only through `Store.rework_task` (`can_transition(.ReviewReady, .Queued)` stays `false`), validates non-empty notes `<= 4 KiB` (exit `3` / API `400`), deletes stale `receipt.json`, records `rework` event, reuses existing worktree/branch, and injects the latest note after `PROMPT_PRECEDENCE_NOTE` in planner and implementer prompts through the normal pipeline (wakes daemon worker on `200`; CLI routes through daemon when reachable).
- Tests covering inbox filtering/ordering/empty/API JSON, rework note validation/state restrictions/stale receipt removal/prompt placement/crash recovery survival/newer-note replacement, API 200/400/404/409, and CLI daemon/no-daemon E2E.
- Updated `--help`, `README.md`, and `docs/zero_ade_solutions.md`.

## [v0.1e] - 2027-01-02

### Added
- Browser evidence hardening: derive exact origin (`scheme://host[:port]`) and pass `--allow-origin <origin>` to both `blood-browser screenshot` and `extract` (blocking cross-origin `302` redirects); validate PNG magic bytes and `<= 10 MiB` cap for `ui.png`, and `<= 1 MiB` cap for `ui.json`.
- `bwrap` isolation flags: `--unshare-pid --unshare-ipc --unshare-uts --die-with-parent` (shared netns retained until v0.2).
- Crash-loop breaker in `Store.recover_interrupted`: after 3 consecutive `interrupted` events since the last `retried` event, transition to `failed` with `crash_loop`; `boot_recover` captures and signals recorded worker pgids *before* clearing `active_pid` in SQLite; `zero retry` resets the crash budget.
- Deterministic `<artifacts>/receipt.json` written after verify + browser evidence pass (canonical `git add -A` diff SHA-256 via temporary `GIT_INDEX_FILE`, `files_touched`, `tests_modified`, `factory_config_modified`, `providers_used`, verify log and `ui.*` hashes/sizes). `approve_task_unlocked` verifies receipt metadata and recomputed diff hash (refuses exit `3` / API `409` on mismatch, leaving `review_ready`); `approve` and `status <id>` warn (without blocking) when tests or `.zero/factory.yaml` were modified.
- Prompt precedence invariant added to planner, explorer, and implementer prompts.
- Updated `README.md` and `docs/zero_ade_solutions.md` with the honest gate trust boundary, PID-reuse limit, deferred v0.2 items, and primary-source provider-data caveats (docs checked 2027-01-02; not legal advice).

## [v0.1d] - 2027-01-02

### Added
- Optional `.zero/factory.yaml` `browser:` evidence block (`url`, optional `wait_for`, `screenshot` default `true`, optional `extract` JSON `{"field":"selector"}`). Rejects non-loopback hosts, non-`http`/`https` schemes, URL userinfo, unknown/duplicate keys, invalid `extract` JSON, and `screenshot: false` with no `extract` before creating a worktree (exit `3` / API `400`).
- Host-side `blood-browser` evidence capture after `verify` commands pass (60s timeout per command, outside `bwrap`, never writing `ui.*` into the worktree): `ui.png` (`screenshot -o`), `ui.json` (`extract --spec`, validated JSON), and deterministic `ui.md` summary with `intent`/`browser_result`/`browser_error` events.
- Capture failures (missing binary, non-zero exit, timeout, empty PNG, invalid JSON) feed back into the retry loop as gate failures and transition to `failed` once attempts are exhausted (preserving diff/retro/Etch save/`ntfy`).
- Moved `is_loopback_host` into `src/types.blood` for shared use across `api.blood` and `config.blood`.
- Unit and fake-`blood-browser` integration tests covering config validation, capture options, missing binary, empty PNG, invalid JSON, and non-zero exit (`26/26` tests), plus real `blood-browser 0.1.14` smoke verification.
- Updated `README.md` and `docs/zero_ade_solutions.md` (§4, §5b with verified `blood-browser 0.1.14` `serve --cdp --host/--port` flags and v0.1e deferral, §10).

## [v0.1c] - 2027-01-02 (`c30b433`..`d1fb74e`)

### Added
- `zero init [<repo>]`: resolves git root (default `.`), writes `.zero/factory.yaml` from `FACTORY_TEMPLATE`, refuses overwrite (exit `3`), never auto-commits.
- `zero retry [--detach] <id>` and `POST /api/tasks/{id}/retry`: requeues `failed -> queued` only through `Store.retry_failed_task` (preserving repo/prompt/base commit/branch/worktree/max attempts, resetting attempt to `0`, logging `retried`; API returns `404` missing / `409` non-failed / `200` on retry). Routes through daemon when reachable; runs synchronously otherwise.
- Deterministic lesson proposals (`~/.local/share/zero/repos/<hash8>/proposed/AGENTS.md`) excluding lessons already present in the repo's `AGENTS.md`, plus `zero promote <AGENTS.md|SKILL.md>` to merge inside `<!-- zero:lessons:start -->` ... `<!-- zero:lessons:end -->` without auto-committing, regenerating/clearing the proposal afterward.
- Optional `ntfy` push notifications (`ntfy: { url, topic }` in `~/.config/zero/config.yaml`, `topic` redacted in `std.Redacted<str>`, validated `[A-Za-z0-9_-]+`, `http://`/`https://` URL, `<= 5s` timeout). Best-effort `POST <url>/<topic>` with body `zero: task <short-id> <status> (<repo-name>)` on `review_ready` and `failed` only (including retried tasks); records `ntfy_sent` / `ntfy_error` with topic scrubbed.
- `tls.awslc` dependency (`allow_ffi: true`) + `http.DnsLookup` for HTTPS `ntfy` alongside loopback HTTP.
- Unit and integration tests for `init`, `retry`, proposals/`promote`, `ntfy` config/redaction, and `ntfy` trigger matrix/scrubbing (`24/24` passing), plus docs updates (`--help`, `README.md`, `docs/ONBOARDING.md`, `docs/zero_ade_solutions.md`).

### Fixed
- `resolve_repo_root` now fails with exit `3` (`env_err`, HTTP `400`) instead of exit `1` on non-git paths.

## [v0.1b] - 2027-01-01 (`4db703b`..`c888f9e`)

### Added
- `zero daemon` foreground process with `daemon.lock`, SQLite boot recovery, single-task-at-a-time execution loop honoring per-repo locking, `blocked_until_ms` auto-requeue without busy-spin, and `SIGINT`/`SIGTERM` shutdown.
- Authenticated loopback-only HTTP API (`127.0.0.1:<port>`, non-loopback `Host` -> `403`, constant-time `Authorization: Bearer <token>` -> `401`, `64 KiB` body cap -> `413`, JSON-only responses): `GET /api/health`, `GET /api/tasks`, `GET /api/tasks/{id}`, `GET /api/tasks/{id}/diff`, `GET /api/tasks/{id}/logs`, `POST /api/tasks`, `POST /api/tasks/{id}/approve`, `POST /api/tasks/{id}/reject`, `POST /api/tasks/{id}/cancel`.
- Optional `api: { port, token }` config plus `ZERO_API_PORT` / `ZERO_API_TOKEN` overrides (`zero daemon` exits `3` with setup instructions if token missing; never auto-generates or logs token).
- CLI daemon routing for `run [--detach]`, `approve`, `reject`, and `cancel` (fails loudly with exit `3` on `401`/`403`; falls back to synchronous local execution only when no daemon is listening).
- `ops/zero-daemon.service` and `ops/logind-zero.conf` reference files (not auto-installed), `http`/`tls` deps, `WorkerEnv` snapshot, SQLite `blocked_until_ms` migration, tests (`19/19`), and docs updates.

## [v0.1a] - 2027-01-01 (`101da1e`..`9fb42f2`)

### Added
- `planning` state between `queued` and `running` (including boot recovery and per-repo active checks).
- Strict JSON planner (`parse_plan_json`) that degrades to a single implementer with `plan_degraded` on invalid JSON, trailing content, empty subtasks, unknown role, bad `files`, blank prompt, or zero implementers.
- Read-only sequential explorer subtasks enforced via `--ro-bind` worktree in `bwrap`, with bounded report injection (`8 KiB` cap).
- Sequential implementer subtasks sharing the same worktree/branch with a single verification gate after the last.

## [v0] - 2027-01-01 (`4e7c806`..`f8c3ed7`)

### Added
- Initial `zero_core` Blood `0.0.30` package (`yaml`, `ansi`, `bsqlite`), base spec (`docs/zero_ade_specification.md`), v0 contracts and resolved §13 spikes (`docs/zero_ade_solutions.md`).
- SQLite state store (`WAL`), write-ahead `task_events`, exclusive `flock`, crash recovery, provider router/backoff (`opencode` -> `agy`), `bwrap` worker sandbox with read-only `blood-browser` CLI mount.
- Verification gate runner, retry-with-feedback loop (`8 KiB` ANSI-stripped tail), Etch pre-flight search and deterministic post-flight save (`--project <realpath(repo)>`), deterministic retro and `lessons.md` dedupe.
- CLI (`run`, `status`, `list`, `diff`, `logs`, `approve`, `reject`, `cancel`), live `cancel` process-group kill (`-active_pid`), unit/integration tests, `README.md`, `CONTRIBUTING.md`, `docs/ONBOARDING.md`.
- Repository organization (`src/`, `tests/`, `docs/`), official brand assets (`assets/brand/`), and design-only analytics UI prototype (`ui/analytics/`).
