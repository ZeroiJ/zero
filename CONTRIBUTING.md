# Contributing to Zero

Thanks for helping build Zero. This project is small, opinionated, and deliberately scoped: a reliable local-first CLI loop comes before any daemon, UI, or extra automation.

## Read this first

1. [`docs/zero_ade_specification.md`](docs/zero_ade_specification.md) — mission, constraints, pillars, rules for agents.
2. [`docs/zero_ade_solutions.md`](docs/zero_ade_solutions.md) — agreed v0 contracts, state machine, adapter/sandbox rules, §13 spike results. **Where the two conflict, `docs/zero_ade_solutions.md` wins.**
3. [`docs/ONBOARDING.md`](docs/ONBOARDING.md) — mental model, repo map, first-day setup.
4. For Blood work: the pinned toolchain skill at `~/.blood/toolchains/v0.0.30/share/skill/SKILL.md` (plus `blood guide`, `blood guide std`, `blood guide list`).

## Development setup

Required:

- **Blood `0.0.30`** (pinned by `package.lock` — do not bump the toolchain casually)
- **git**
- **bubblewrap** (`bwrap`) for sandboxed worker tests/runs
- **Clang 16+** (see README for the Clang 23.1.5 O2 warning)

Live worker runs also need authenticated `opencode` and/or `agy`. Unit/integration tests use fake worker and Etch binaries and do not consume provider quota.

```sh
blood check
blood lint
blood test --show-output
blood build -o ./zero_core
```

Source files live under `src/` and tests under `tests/`; `package.blood` sets `src: "."` so Blood discovers both. The package name is `zero_core` (Blood package names cannot contain `-`). Official dependencies (`yaml`, `ansi`, `bsqlite`) are locked in `package.lock`; check `blood pkg search` and `blood map --sig 'std.*<kw>*'` before writing helpers or adding dependencies.

## How to contribute

- **Small, verifiable steps.** Keep commits focused and explain the *why* in the commit message.
- **Pull before starting**, and don't rewrite shared history on `main`.
- **Work on a branch or fork for larger changes** and open a PR, or push small commits to `main` if you are a maintainer following the gate below.
- **Do not commit** the built `./zero_core` binary (ignored), local state (`~/.local/share/zero`), secrets, or real logs containing credentials.
- **Never auto-edit a managed repo's `AGENTS.md` or `SKILL.md`**; lessons belong in Zero's per-repo state directory.
- **Don't silently expand scope.** If a task requires changing a contract, update `docs/zero_ade_solutions.md` first (and `docs/zero_ade_specification.md` too if the decision changes what the spec says), then code.

## Coding rules

- **Blood only** for orchestration/CLI code. Keep external dependencies minimal; prefer official packages and stdlib.
- **Fail loudly.** Never swallow subprocess exit codes, git errors, verification failures, or Etch failures.
- **Preserve CLI exit codes:** `0` review_ready/success, `1` failed, `2` blocked, `3` usage/config/environment error.
- **Sandbox invariants:** workers are untrusted and only run inside `bwrap`; verification commands are trusted and unsandboxed; never mount `~/.ssh`, `~/.gnupg`, `~/.etch`, or `~/.config/zero` into the worker.
- **Etch contract:** use deterministic `etch search` / `etch save --project <realpath(repo)>` from Zero; do not rely on worker-side hooks.
- **Browser:** use **Blood Browser** (`blood-browser`) for headless browser needs — do not bundle Chromium/Playwright.
- **No cloud telemetry, paid-only dependencies, or enterprise auth.**
- **Local-only services:** anything listening (when the daemon arrives) binds loopback only until explicitly designed otherwise.
- **Lint:** keep `blood lint` at zero warnings. `advice` hints are not blocking but avoid adding new ones casually.
- **Tests:** new non-trivial logic needs a test or assert-based self-check. Pure logic in unit tests; pipeline behavior in temp-dir/fake-provider integration tests. Follow the existing patterns in `tests/zero_tests.blood`.

## Change checklist

Before committing/pushing:

- [ ] `blood check` passes
- [ ] `blood lint` has no warnings
- [ ] `blood test --show-output` passes (`11` tests currently)
- [ ] `blood build -o ./zero_core` succeeds (Clang warning noted, not introduced by you)
- [ ] `CHANGELOG.md` and relevant docs updated when behavior, config, CLI flags, exit codes, or contracts change
- [ ] No secrets, host state, or generated artifacts staged
- [ ] If you touched adapters or sandbox mounts, say whether you ran a live provider smoke test (and which provider/model); if not, note it as untested

## Reporting bugs / asking for design changes

Include:

- Zero git commit, Blood version (`blood version`), OS/kernel
- Exact command and exit code
- Whether it happened with a fake worker or real provider
- Relevant event/artifact names from `~/.local/share/zero/tasks/<id>/` (redact tokens/prompts if sensitive)
- For sandbox issues: `bwrap --version`, relevant `ZERO_*` env overrides, and whether `ZERO_UNSANDBOXED=1` reproduces it

For design changes, open a discussion/issue (or ask the maintainer) before coding; decisions get recorded in `docs/zero_ade_solutions.md`. Old project decisions may also be in Etch memory on the maintainer's machine.
