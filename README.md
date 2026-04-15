# Coaster

A Claude Code plugin that monitors cognitive wellness signals during coding sessions and delivers personality-flavored nudges with optional AI-powered handoffs.

**Core idea:** Most productivity tools punish you for being human. Coaster works *with* human limits — detecting when your brain needs a break and making it easy (and valuable) to take one.

---

## How It Works

Coaster runs entirely through Claude Code's hook system. There are no background processes, no external services, no UI. Three hooks maintain state across a session:

```
User types message
      ↓
UserPromptSubmit hook (prompt-submit.js)
  - Updates turn count, token estimates, keyword frequency
  - Checks all 4 signal thresholds
  - If any threshold crossed: injects nudge + instructions into Claude's context
      ↓
Claude sees: [coaster: stress=4_hits, vibe=peer_coder]
             COASTER: deliver this nudge before responding: "..."
      ↓
Claude delivers nudge, then answers the user's actual question
      ↓
Claude finishes responding
      ↓
Stop hook (response-capture.js)
  - Reads last Claude response from transcript
  - Hashes it (for loop detection)
  - Estimates Claude's token output (for debt detection)
      ↓
New session
      ↓
SessionStart hook (session-start.js)
  - Resets all state to zero
```

---

## The Four Signals

| Signal | What it detects | How measured | Default threshold |
|---|---|---|---|
| **Overwork** | Session too long without a break | `now - session_start` | 90 minutes |
| **Debt** | Claude doing too much of the thinking | `claude_tokens / total_tokens` | > 85% |
| **Loop** | Cycling through the same approaches | Hash of last 5 Claude responses | 3+ matching in last 5 |
| **Stress** | Frustrated language in user messages | Keyword hits in last 10 turns | ≥ 3 hits |

Multiple signals can fire together. All active signals are included in a single injection.

---

## Nudge Delivery

When a threshold is crossed, the hook injects this into Claude's context (example for stress + peer_coder vibe):

```
[coaster: stress=4_hits, vibe=peer_coder]
COASTER: A wellness threshold was crossed. BEFORE responding to the user, deliver the nudge below:
- stress: "Hey, I'm picking up some stress vibes in your messages..."
Then ask: "Want me to keep working while you step away? [yes] [no, just the nudge]"
- If [yes] for stress: write (1) "The actual problem" — calm reframe; (2) "Sequenced plan" — steps by dependency.
Skip this nudge only if the user said "keep going"/"don't stop"/"almost there" or sent a one-word reply.
```

The nudge text and handoff instructions are embedded inline — no skill lookup required.

---

## The Vibe System

Set in `~/.claude/coaster/config.json` under `"vibe"`. Controls tone across all signals.

| Vibe | Style | Example (stress) |
|---|---|---|
| `peer_coder` | Sarcastic but genuinely caring | "Hey, I'm picking up some stress vibes. Totally valid — this is hard. Short break?" |
| `drill_sergeant` | Blunt, direct, no fluff | "Your language is showing strain. Stop. The problem will still be here." |
| `zen_master` | Philosophical, warm | "The words you reach for carry weight. Rest is not retreat." |

---

## Handoff System

When the user responds `[yes]` to the offer, Claude produces a structured handoff before stepping away:

| Signal | Handoff format |
|---|---|
| **Stress** | (1) Calm reframe of the technical problem, (2) Sequenced plan with smallest-possible first step |
| **Overwork** | (1) Current state of the task, (2) Open threads, (3) Specific first move on return |
| **Loop** | (1) All approaches tried + why each failed, (2) The stuck assumption, (3) Two genuinely different angles |
| **Debt** | (1) Walkthrough of Claude's recent decisions, (2) Three questions the user should be able to answer |

---

## Cooldown System

To avoid being intrusive, signals have two cooldown tiers:

| Situation | Cooldown |
|---|---|
| Signal fired, user continued | 5 turns (`nudge_cooldown_turns`) |
| User explicitly dismissed ("no, just the nudge") | 20 turns (`nudge_dismissal_cooldown_turns`) |

Cooldowns are per-signal-type and tracked in `session.json`.

---

## Installation

This plugin is installed as a local Claude Code plugin:

```json
// ~/.claude/plugins/installed_plugins.json
{
  "coaster@local": [{
    "installPath": "/path/to/coaster",
    "version": "1.0.0"
  }]
}
```

The `UserPromptSubmit` and `Stop` hooks must be registered in `~/.claude/settings.json` directly (Claude Code's plugin hook system only reliably fires `SessionStart` for local plugins):

```json
{
  "hooks": {
    "UserPromptSubmit": [{
      "hooks": [{ "type": "command", "command": "node \"/path/to/coaster/hooks/prompt-submit.js\"", "async": false }]
    }],
    "Stop": [{
      "hooks": [{ "type": "command", "command": "node \"/path/to/coaster/hooks/response-capture.js\"", "async": true }]
    }]
  }
}
```

---

## Disabling Coaster

To turn off all nudges without uninstalling, set `"enabled": false` in `~/.claude/coaster/config.json`:

```json
{ "enabled": false }
```

All three hooks check this flag at startup and exit cleanly with no output. Claude Code is unaffected. Set back to `true` (or remove the field) to re-enable.

Every hook is also wrapped in a top-level try/catch — any unexpected error exits silently rather than blocking Claude Code.

---

## Configuration

User config lives at `~/.claude/coaster/config.json`. All fields optional — missing values fall back to `config/defaults.json`.

```json
{
  "vibe": "peer_coder",
  "thresholds": {
    "overwork_minutes": 90,
    "debt_ratio": 0.85,
    "loop_count": 3,
    "stress_hits": 3,
    "nudge_cooldown_turns": 5,
    "nudge_dismissal_cooldown_turns": 20
  },
  "stress_keywords": [
    "stuck", "not working", "why", "broken", "frustrated",
    "nothing works", "i don't get it", "ugh", "wtf", "again",
    "still", "impossible", "hate this"
  ]
}
```

---

## State File

`~/.claude/coaster/session.json` — reset on each new session.

```json
{
  "session_start": 1713100000,
  "last_activity": 1713103600,
  "turn_count": 12,
  "claude_tokens_total": 4800,
  "user_tokens_total": 600,
  "keyword_hits_per_turn": [2, 1, 0, 1, 0, 0, 0, 0, 0, 0],
  "approach_hashes": ["a3f1", "a3f1", "b22c", "b22c", "b22c"],
  "last_nudge_turn": { "stress": 8 },
  "last_dismissal_turn": { "stress": 9 },
  "vibe": "peer_coder"
}
```

---

## Debugging

**Signal not firing?**

1. Check `~/.claude/coaster/session.json` — `turn_count` should increment each message. If it's 0, the `UserPromptSubmit` hook isn't running. Verify it's in `~/.claude/settings.json`.

2. Run the hook manually to test signal detection:
   ```bash
   echo '{"prompt":"ugh this is broken and stuck and not working"}' | node hooks/prompt-submit.js
   ```

3. Check `~/.claude/coaster/stop-debug.json` — this is written every time the Stop hook fires. If the file doesn't exist, the Stop hook isn't running.

**Debt/loop signal never fires?**

Both depend on `response-capture.js` (Stop hook) running and reading Claude's transcript. Check:
- `stop-debug.json` contains `transcript_path`
- `session.json` shows `claude_tokens_total > 0` and `approach_hashes` non-empty after a few turns

**Nudge delivered but Skill tool fails?**

The nudge delivery doesn't use the Skill tool — instructions are embedded inline in the hook output. If a previous session tried to invoke `Skill("coaster")` and failed, that's a stale code path. The current implementation is self-contained in `buildInjection()`.

---

## Project Layout

```
coaster/
├── .claude-plugin/
│   └── plugin.json          # plugin manifest for Claude Code
├── hooks/
│   ├── session-start.js     # SessionStart: resets state
│   ├── prompt-submit.js     # UserPromptSubmit: detects signals, builds injection
│   ├── response-capture.js  # Stop: hashes responses, tracks Claude tokens
│   └── state.js             # shared state read/write, config loading
├── skills/
│   └── coaster/
│       └── SKILL.md         # nudge templates (reference; delivery is now inline)
├── config/
│   └── defaults.json        # default thresholds, vibe, keyword list
├── tests/
│   ├── prompt-submit.test.js
│   ├── response-capture.test.js
│   └── integration.test.js
├── docs/
│   ├── specs/2026-04-14-coaster-design.md
│   └── plans/2026-04-14-coaster-implementation.md
├── hooks.json               # plugin hook registration (SessionStart only)
├── CHANGELOG.md
└── README.md
```

---

## Tests

```bash
npm test
```

40 tests covering: signal detection (all 4 signals, above and below threshold), cooldown (normal and dismissal), nudge injection format, JSONL transcript parsing, token tracking, and full session simulations.

---

## Known Limitations

- **Debt signal** requires the Stop hook to accumulate `claude_tokens_total`. Token estimates are character-based (`chars / 4`), not exact.
- **Loop detection** requires 5+ Claude responses in a session before it can fire.
- **Stress keywords** are frequency-based, not semantic. "Why is this so elegant?" would count as a hit on `why`. Claude's deferral judgment handles edge cases.
- **SessionStart hook** from the plugin's `hooks.json` may not fire reliably for local plugins. The state reset is a safety measure — stale state from a previous session would only cause false positives if the previous session was very long.
