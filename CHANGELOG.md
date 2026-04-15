# Changelog

## [Unreleased]

### Added
- `enabled` flag in config: set `"enabled": false` in `~/.claude/coaster/config.json` to disable all nudges without uninstalling. All hooks check this at startup and exit cleanly.
- All three hook entrypoints wrapped in try/catch — any unexpected error exits silently, never blocking Claude Code.
- Dismissal-aware cooldown: when the user responds "no, just the nudge", the signal is suppressed for 20 turns (configurable via `nudge_dismissal_cooldown_turns`) instead of the default 5-turn cooldown
- `isDismissal()` export in `prompt-submit.js` for detecting nudge dismissal responses
- `last_dismissal_turn` field in session state to track per-signal dismissal timestamps
- Debug logging in `response-capture.js`: writes Stop hook payload to `~/.claude/coaster/stop-debug.json` to diagnose debt/loop signal issues
- `.claude-plugin/plugin.json` — plugin manifest for Claude Code plugin system
- `skills/coaster/SKILL.md` — skill file restructured to match plugin system's expected directory layout (`skills/{name}/SKILL.md`)

### Changed
- `buildInjection()` now embeds full nudge text and handoff instructions inline in the hook output, eliminating dependency on the Skill tool for nudge delivery
- `session-start.js` `additionalContext` now includes full coaster instructions as a fallback (in addition to inline injection)
- `UserPromptSubmit` and `Stop` hooks moved to `~/.claude/settings.json` (absolute paths) — plugin hook system only reliably fires `SessionStart` for local plugins

### Fixed
- `extractLastAssistantText` was reading wrong JSONL fields (`msg.role`/`msg.content` at top level) — the real format nests content under `entry.type === 'assistant'` and `entry.message.content`. Debt and loop signals were silently broken as a result; `claude_tokens_total` and `approach_hashes` never updated.
- Stress signal was level-triggered: fired on every turn once threshold was crossed. Now edge-triggered with a 5-turn cooldown (`nudge_cooldown_turns`)
- Cooldown is now per-signal-type, not global

---

## [1.0.0] — 2026-04-14

### Added
- Project scaffold: `package.json`, `hooks.json`, `config/defaults.json`
- `state.js` — read/write `~/.claude/coaster/session.json`, config loading with defaults fallback
- `session-start.js` — resets session state to zero on `SessionStart` hook
- `response-capture.js` — hashes Claude responses (first 80 chars), tracks `approach_hashes[]` for loop detection, accumulates `claude_tokens_total`
- `prompt-submit.js` — per-turn metrics (turn count, token estimation, keyword frequency), all 4 signal detectors, vibe-tagged injection
- `skills/coaster.md` — 12 vibe×signal nudge templates, 4 handoff action formats, deferral rules
- Signal detection for all four signals:
  - **Overwork**: elapsed session time ≥ 90 min
  - **Debt**: Claude tokens / total tokens > 0.85
  - **Loop**: 3+ matching hashes in last 5 Claude responses
  - **Stress**: keyword hits ≥ 3 across last 10 turns (sliding window)
- Stress signal fixed to use 10-turn sliding window instead of session accumulation
- Full test suite: 39 tests covering all signals, state management, injection format, cooldown, and dismissal logic
- Integration tests: full session simulations for all 4 signals
- No-fire coverage: tests confirming signals don't fire below threshold
