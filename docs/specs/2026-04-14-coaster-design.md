# Coaster — Design Spec
**Date:** 2026-04-14
**Status:** Approved

---

## Overview

Coaster is a Claude Code plugin that monitors cognitive wellness signals during coding sessions and delivers personality-flavored nudges with optional AI-powered handoffs. It is installable via the Claude Code plugin system (e.g. a custom marketplace) and follows the same architecture as the superpowers plugin.

The core insight: most productivity tools punish you for being human. Coaster works *with* human limits — detecting when your brain needs a break and making it easy (and valuable) to take one, by offering to keep working while you're away.

---

## Architecture

### Plugin Layout

```
coaster/
├── package.json
├── hooks.json                  # registers SessionStart, UserPromptSubmit, Stop hooks
├── hooks/
│   ├── session-start.js        # resets session state on new session
│   ├── prompt-submit.js        # updates user-side metrics, injects signal if threshold crossed
│   └── response-capture.js     # runs on Stop, hashes Claude's response, updates approach_hashes[]
├── skills/
│   └── coaster.md              # teaches Claude how to deliver interventions + handoffs
└── config/
    └── defaults.json           # default thresholds + vibe setting
```

Runtime state is written to `~/.claude/coaster/session.json` and config lives at `~/.claude/coaster/config.json`.

### Data Flow Per Turn

```
Claude finishes responding
      ↓
Stop hook fires → response-capture.js
hashes first 80 chars of Claude's response → appends to approach_hashes[]
updates claude_tokens_total
      ↓
User types next message
      ↓
UserPromptSubmit hook fires → prompt-submit.js
updates: elapsed_time, turn_count, user_tokens_total, keyword_frequency[]
checks each signal against thresholds
      ↓
if any threshold crossed → injects [coaster: signal=value, vibe=<vibe>] into system prompt
otherwise → injects nothing (zero noise on clean turns)
      ↓
Claude receives message + optional coaster signal
      ↓
coaster.md skill: if coaster signal present → deliver nudge in vibe style + offer handoff
```

### State File Shape

`~/.claude/coaster/session.json`

```json
{
  "session_start": 1713100000,
  "last_activity": 1713103600,
  "turn_count": 42,
  "claude_tokens_total": 18400,
  "user_tokens_total": 3200,
  "keyword_freq": { "stuck": 4, "not working": 3, "why": 6 },
  "approach_hashes": ["a3f1", "a3f1", "b22c", "b22c", "b22c"],
  "vibe": "peer_coder"
}
```

---

## The Four Signals

### 1. Cognitive Overwork
**What it detects:** The user has been in an active session without a meaningful break.
**Script measures:** `now - session_start` in minutes.
**Default threshold:** 90 minutes.
**Why 90 min:** Research on focused work consistently shows cognitive performance degrades after ~90 minute blocks without rest.

### 2. Cognitive Debt
**What it detects:** Claude has been doing the heavy cognitive lifting while the user passively receives output — a pattern that builds learned helplessness and reduces skill retention.
**Script measures:** `claude_tokens_total / (claude_tokens_total + user_tokens_total)` ratio.
**Default threshold:** > 0.85 (Claude authored 85%+ of all content in the session).

### 3. Cognitive Loop
**What it detects:** The session has been cycling through the same approaches without meaningful progress — a sign the user is stuck and may benefit from a reset rather than another iteration.
**Script measures:** Hashes of the first 80 characters of each Claude response. If 3 or more of the last 5 hashes are identical, a loop is detected.
**Default threshold:** 3 matching hashes in the last 5 turns.

### 4. Stress Cues
**What it detects:** The user's language suggests frustration, anxiety, or overwhelm.
**Script measures:** Frequency of stress-marker keywords in user messages over the last 10 turns.
**Default threshold:** 3 or more hits in the last 10 turns.
**Default keyword list (extensible):** `stuck`, `not working`, `why`, `broken`, `frustrated`, `nothing works`, `i don't get it`, `ugh`, `wtf`, `again`, `still`, `impossible`, `hate this`.
**Note:** This signal is semantic — the script flags frequency, but Claude interprets tone and context before delivering the nudge. A user who types "why is this so elegant" should not trigger a stress intervention.

---

## The Vibe System

Configured in `~/.claude/coaster/config.json` under `"vibe"`. Three options:

### `drill_sergeant`
Direct, blunt, no fluff. Gets to the point immediately.
> "You've been at this for 97 minutes. Step away. Breaks aren't optional — they're how you ship. I'll have a full handoff ready when you're back."

### `zen_master`
Philosophical, warm, unhurried.
> "The mind that never rests grows rigid. You have been here 97 minutes — perhaps the answer you seek waits in the quiet outside this room."

### `peer_coder`
Sarcastic but genuinely caring. Like a good senior dev on your team.
> "Bro. 97 minutes. You're not a compiler. Go touch grass, get water, whatever. I'll hold the fort — just say the word."

Each signal × each vibe = 12 message templates defined in `coaster.md`. Templates are markdown prose, not shell scripts, making them easy to extend or override.

---

## The Handoff System

Every intervention ends with an optional offer:

> `[yes, keep working]  [no, just the nudge]`

If the user accepts, Claude executes the handoff action for that signal. The handoff is delivered as a structured response before the user returns.

| Signal | Handoff Action |
|---|---|
| Cognitive Overwork | Structured handoff note: current state of the task, open threads, clear and specific first move on return |
| Cognitive Loop | Audit of all attempted approaches this session, identification of the stuck pattern, 2 genuinely different angles not yet tried |
| Cognitive Debt | Explained walkthrough of Claude's recent work — what was built, why each decision was made, what to understand before continuing |
| Stress Cues | Decomposition of the overwhelming problem into a calm sequenced plan, with the smallest possible first step highlighted |

The handoff is not a summary dump — it is actionable. The user should be able to return, read it in 60 seconds, and know exactly what to do next.

---

## Configuration

### Install

```bash
claude plugin install coaster
```

### Default Config

Created at `~/.claude/coaster/config.json` on first run:

```json
{
  "vibe": "peer_coder",
  "thresholds": {
    "overwork_minutes": 90,
    "debt_ratio": 0.85,
    "loop_count": 3,
    "stress_hits": 3
  },
  "stress_keywords": [
    "stuck", "not working", "why", "broken", "frustrated",
    "nothing works", "i don't get it", "ugh", "wtf", "again",
    "still", "impossible", "hate this"
  ]
}
```

All values are user-configurable. The plugin works out of the box with defaults.

### SessionStart Reset

On each new session (`SessionStart` hook), `session.json` is reset to zero. Signals are per-session, not cumulative across days. This prevents stale data from prior sessions triggering false positives.

---

## Error Handling

- If `session.json` is missing or corrupt, `prompt-submit.js` creates a fresh one rather than erroring.
- If `config.json` is missing, defaults from `defaults.json` are used silently.
- If a signal threshold is crossed but Claude determines from context that the nudge would be inappropriate (e.g., the user is in the middle of a critical debugging flow they explicitly asked to push through), Claude may defer the nudge to the next turn. This is a judgment call defined in `coaster.md`.

---

## Testing

- **Unit tests** for `prompt-submit.js`: threshold logic, state file read/write, signal injection format.
- **Unit tests** for `session-start.js`: state reset correctness.
- **Integration test**: simulate a full session with known state, verify correct signal is injected at the right turn.
- **Skill smoke test**: verify `coaster.md` produces a vibe-appropriate response for each of the 12 signal × vibe combinations.

---

## Non-Goals (v1)

- No cross-session trend tracking (e.g., "you've been burning out every Tuesday")
- No external notifications (push, email, Slack)
- No biometric integration
- No team/shared dashboards
- No automatic break timer or enforced pauses
