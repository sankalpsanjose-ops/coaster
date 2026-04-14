# Coaster Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a Claude Code plugin that monitors cognitive wellness signals and delivers vibe-flavored nudges with optional AI-powered handoffs.

**Architecture:** Three Node.js ESM hooks (SessionStart, Stop, UserPromptSubmit) update a JSON state file at `~/.claude/coaster/session.json`. When a threshold is crossed, the UserPromptSubmit hook injects a signal into Claude's context. A skill file teaches Claude to deliver vibe-appropriate interventions and handoffs.

**Tech Stack:** Node.js ESM, `node:test` + `node:assert` for tests, `node:crypto` for hashing, `node:fs` for state persistence. Zero external dependencies.

---

## File Map

| File | Responsibility |
|---|---|
| `package.json` | Plugin metadata, marks package as ESM |
| `hooks.json` | Registers SessionStart, Stop, UserPromptSubmit hooks with Claude Code |
| `config/defaults.json` | Default thresholds, vibe, and stress keyword list |
| `hooks/state.js` | Shared utility: read/write `session.json`, load config with defaults fallback |
| `hooks/session-start.js` | SessionStart hook — resets session state to zero |
| `hooks/response-capture.js` | Stop hook — reads transcript, hashes last Claude response, updates `approach_hashes[]` and `claude_tokens_total` |
| `hooks/prompt-submit.js` | UserPromptSubmit hook — updates user metrics, checks all 4 thresholds, injects signal if any crossed |
| `skills/coaster.md` | Skill teaching Claude: 12 vibe×signal templates, handoff actions, deferral judgment |
| `tests/state.test.js` | Unit tests for state.js |
| `tests/session-start.test.js` | Unit tests for session-start.js |
| `tests/response-capture.test.js` | Unit tests for response-capture.js |
| `tests/prompt-submit.test.js` | Unit tests for prompt-submit.js |
| `tests/integration.test.js` | End-to-end: simulate a session, verify correct signal injected at right turn |

---

## Task 1: Project Scaffold

**Files:**
- Create: `package.json`
- Create: `hooks.json`
- Create: `config/defaults.json`

- [ ] **Step 1: Create package.json**

```json
{
  "name": "coaster",
  "version": "1.0.0",
  "type": "module",
  "description": "Cognitive wellness plugin for Claude Code",
  "scripts": {
    "test": "node --test tests/**/*.test.js"
  }
}
```

- [ ] **Step 2: Create hooks.json**

```json
{
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/session-start.js\"",
            "async": false
          }
        ]
      }
    ],
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/response-capture.js\"",
            "async": true
          }
        ]
      }
    ],
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"${CLAUDE_PLUGIN_ROOT}/hooks/prompt-submit.js\"",
            "async": false
          }
        ]
      }
    ]
  }
}
```

Note: `Stop` is `async: true` — it must not block the response stream. `UserPromptSubmit` is `async: false` — it must complete before Claude sees the message (so the signal injection is included).

- [ ] **Step 3: Create config/defaults.json**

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

- [ ] **Step 4: Commit**

```bash
git add package.json hooks.json config/defaults.json
git commit -m "feat: project scaffold — package, hooks registration, default config"
```

---

## Task 2: State Utility

**Files:**
- Create: `hooks/state.js`
- Create: `tests/state.test.js`

- [ ] **Step 1: Write the failing tests**

Create `tests/state.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

// Point state module at a temp dir for tests
const TEST_DIR = join(tmpdir(), 'coaster-test-' + Date.now());
mkdirSync(TEST_DIR, { recursive: true });
process.env.COASTER_STATE_DIR = TEST_DIR;
process.env.COASTER_PLUGIN_ROOT = new URL('..', import.meta.url).pathname;

const { freshState, readState, writeState, loadConfig } = await import('../hooks/state.js');

test('freshState returns zeroed state with current timestamp', () => {
  const before = Math.floor(Date.now() / 1000);
  const state = freshState();
  const after = Math.floor(Date.now() / 1000);

  assert.equal(state.turn_count, 0);
  assert.equal(state.claude_tokens_total, 0);
  assert.equal(state.user_tokens_total, 0);
  assert.deepEqual(state.keyword_freq, {});
  assert.deepEqual(state.approach_hashes, []);
  assert.ok(state.session_start >= before);
  assert.ok(state.session_start <= after);
});

test('writeState and readState round-trip', () => {
  const state = freshState();
  state.turn_count = 7;
  state.vibe = 'zen_master';
  writeState(state);
  const loaded = readState();
  assert.equal(loaded.turn_count, 7);
  assert.equal(loaded.vibe, 'zen_master');
});

test('readState returns freshState when file missing', () => {
  rmSync(join(TEST_DIR, 'session.json'), { force: true });
  const state = readState();
  assert.equal(state.turn_count, 0);
});

test('readState returns freshState when file is corrupt JSON', () => {
  import { writeFileSync } from 'node:fs';
  writeFileSync(join(TEST_DIR, 'session.json'), 'not-json{{{');
  const state = readState();
  assert.equal(state.turn_count, 0);
});

test('loadConfig merges defaults with user config', () => {
  const config = loadConfig();
  assert.ok(config.vibe);
  assert.ok(config.thresholds);
  assert.ok(Array.isArray(config.stress_keywords));
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
node --test tests/state.test.js
```

Expected: `Error: Cannot find module '../hooks/state.js'`

- [ ] **Step 3: Implement hooks/state.js**

```js
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const PLUGIN_ROOT = process.env.COASTER_PLUGIN_ROOT
  ?? join(fileURLToPath(import.meta.url), '..', '..');

const STATE_DIR = process.env.COASTER_STATE_DIR
  ?? join(homedir(), '.claude', 'coaster');

const STATE_FILE = join(STATE_DIR, 'session.json');
const CONFIG_FILE = join(STATE_DIR, 'config.json');
const DEFAULTS_FILE = join(PLUGIN_ROOT, 'config', 'defaults.json');

function ensureDir() {
  mkdirSync(STATE_DIR, { recursive: true });
}

export function freshState() {
  const now = Math.floor(Date.now() / 1000);
  return {
    session_start: now,
    last_activity: now,
    turn_count: 0,
    claude_tokens_total: 0,
    user_tokens_total: 0,
    keyword_freq: {},
    approach_hashes: [],
    vibe: loadConfig().vibe,
  };
}

export function readState() {
  try {
    const raw = readFileSync(STATE_FILE, 'utf8');
    return JSON.parse(raw);
  } catch {
    return freshState();
  }
}

export function writeState(state) {
  ensureDir();
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

export function loadConfig() {
  let defaults = {};
  try {
    defaults = JSON.parse(readFileSync(DEFAULTS_FILE, 'utf8'));
  } catch {}

  let user = {};
  try {
    user = JSON.parse(readFileSync(CONFIG_FILE, 'utf8'));
  } catch {}

  return {
    ...defaults,
    ...user,
    thresholds: { ...defaults.thresholds, ...user.thresholds },
    stress_keywords: user.stress_keywords ?? defaults.stress_keywords ?? [],
  };
}
```

- [ ] **Step 4: Fix the corrupt-JSON test (it has a stray import)**

Update the corrupt-JSON test in `tests/state.test.js` — move the import to the top of the file:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
```

Then replace the corrupt-JSON test body:

```js
test('readState returns freshState when file is corrupt JSON', () => {
  writeFileSync(join(TEST_DIR, 'session.json'), 'not-json{{{');
  const state = readState();
  assert.equal(state.turn_count, 0);
});
```

- [ ] **Step 5: Run tests to verify they pass**

```bash
node --test tests/state.test.js
```

Expected: all 5 tests pass

- [ ] **Step 6: Commit**

```bash
git add hooks/state.js tests/state.test.js
git commit -m "feat: state utility — read/write session.json, config loading with defaults"
```

---

## Task 3: SessionStart Hook

**Files:**
- Create: `hooks/session-start.js`
- Create: `tests/session-start.test.js`

- [ ] **Step 1: Write the failing test**

Create `tests/session-start.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const TEST_DIR = join(tmpdir(), 'coaster-session-test-' + Date.now());
mkdirSync(TEST_DIR, { recursive: true });
process.env.COASTER_STATE_DIR = TEST_DIR;
process.env.COASTER_PLUGIN_ROOT = new URL('..', import.meta.url).pathname;

const { resetSession } = await import('../hooks/session-start.js');
const { readState } = await import('../hooks/state.js');

test('resetSession writes a fresh zeroed state', () => {
  // Write a dirty state first
  writeFileSync(join(TEST_DIR, 'session.json'), JSON.stringify({
    turn_count: 99,
    claude_tokens_total: 50000,
    user_tokens_total: 1000,
  }));

  resetSession();

  const state = readState();
  assert.equal(state.turn_count, 0);
  assert.equal(state.claude_tokens_total, 0);
  assert.equal(state.user_tokens_total, 0);
  assert.deepEqual(state.keyword_freq, {});
  assert.deepEqual(state.approach_hashes, []);
});

test('resetSession does not throw when no existing state', () => {
  assert.doesNotThrow(() => resetSession());
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
node --test tests/session-start.test.js
```

Expected: `Error: Cannot find module '../hooks/session-start.js'`

- [ ] **Step 3: Implement hooks/session-start.js**

```js
import { fileURLToPath } from 'node:url';
import { freshState, writeState } from './state.js';

export function resetSession() {
  writeState(freshState());
}

// Hook entrypoint — only runs when executed directly, not when imported by tests
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  resetSession();
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext: '',
    }
  }));
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
node --test tests/session-start.test.js
```

Expected: 2 tests pass

- [ ] **Step 5: Commit**

```bash
git add hooks/session-start.js tests/session-start.test.js
git commit -m "feat: session-start hook — resets state to zero on new session"
```

---

## Task 4: Response Capture Hook

**Files:**
- Create: `hooks/response-capture.js`
- Create: `tests/response-capture.test.js`

- [ ] **Step 1: Write failing tests**

Create `tests/response-capture.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const TEST_DIR = join(tmpdir(), 'coaster-rc-test-' + Date.now());
mkdirSync(TEST_DIR, { recursive: true });
process.env.COASTER_STATE_DIR = TEST_DIR;
process.env.COASTER_PLUGIN_ROOT = new URL('..', import.meta.url).pathname;

const { hashText, extractLastAssistantText, processStopEvent } = await import('../hooks/response-capture.js');
const { readState, writeState, freshState } = await import('../hooks/state.js');

test('hashText produces a 4-char hex string', () => {
  const h = hashText('hello world this is a test response from Claude');
  assert.match(h, /^[0-9a-f]{4}$/);
});

test('hashText is deterministic', () => {
  const text = 'same input produces same hash';
  assert.equal(hashText(text), hashText(text));
});

test('hashText differs for different inputs', () => {
  assert.notEqual(hashText('approach A: use a queue'), hashText('approach B: use a stack'));
});

test('extractLastAssistantText returns last assistant message text', () => {
  const lines = [
    JSON.stringify({ role: 'user', content: [{ type: 'text', text: 'hello' }] }),
    JSON.stringify({ role: 'assistant', content: [{ type: 'text', text: 'world' }] }),
    JSON.stringify({ role: 'user', content: [{ type: 'text', text: 'again' }] }),
    JSON.stringify({ role: 'assistant', content: [{ type: 'text', text: 'response text here' }] }),
  ];
  const transcriptPath = join(TEST_DIR, 'transcript.jsonl');
  writeFileSync(transcriptPath, lines.join('\n'));
  assert.equal(extractLastAssistantText(transcriptPath), 'response text here');
});

test('extractLastAssistantText returns empty string when no assistant message', () => {
  const transcriptPath = join(TEST_DIR, 'transcript-empty.jsonl');
  writeFileSync(transcriptPath, JSON.stringify({ role: 'user', content: [{ type: 'text', text: 'hi' }] }));
  assert.equal(extractLastAssistantText(transcriptPath), '');
});

test('processStopEvent appends hash to approach_hashes and keeps last 5', () => {
  const state = freshState();
  state.approach_hashes = ['aaaa', 'bbbb', 'cccc', 'dddd', 'eeee'];
  writeState(state);

  const transcriptPath = join(TEST_DIR, 'transcript-stop.jsonl');
  writeFileSync(transcriptPath, JSON.stringify({
    role: 'assistant',
    content: [{ type: 'text', text: 'new approach using recursion to solve this' }]
  }));

  processStopEvent(transcriptPath);

  const updated = readState();
  assert.equal(updated.approach_hashes.length, 5);
  assert.notEqual(updated.approach_hashes[4], 'eeee');
});

test('processStopEvent adds to claude_tokens_total', () => {
  const state = freshState();
  state.claude_tokens_total = 100;
  writeState(state);

  const transcriptPath = join(TEST_DIR, 'transcript-tokens.jsonl');
  const responseText = 'a'.repeat(400); // 400 chars ≈ 100 tokens
  writeFileSync(transcriptPath, JSON.stringify({
    role: 'assistant',
    content: [{ type: 'text', text: responseText }]
  }));

  processStopEvent(transcriptPath);

  const updated = readState();
  assert.ok(updated.claude_tokens_total > 100);
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
node --test tests/response-capture.test.js
```

Expected: `Error: Cannot find module '../hooks/response-capture.js'`

- [ ] **Step 3: Implement hooks/response-capture.js**

```js
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readState, writeState } from './state.js';

export function hashText(text) {
  return createHash('sha256').update(text.slice(0, 80)).digest('hex').slice(0, 4);
}

export function extractLastAssistantText(transcriptPath) {
  try {
    const lines = readFileSync(transcriptPath, 'utf8')
      .split('\n')
      .filter(l => l.trim());

    for (let i = lines.length - 1; i >= 0; i--) {
      const msg = JSON.parse(lines[i]);
      if (msg.role === 'assistant') {
        const textPart = (msg.content ?? []).find(p => p.type === 'text');
        return textPart?.text ?? '';
      }
    }
  } catch {}
  return '';
}

export function processStopEvent(transcriptPath) {
  const text = extractLastAssistantText(transcriptPath);
  if (!text) return;

  const state = readState();
  const hash = hashText(text);

  state.approach_hashes = [...state.approach_hashes, hash].slice(-5);
  state.claude_tokens_total += Math.ceil(text.length / 4);
  writeState(state);
}

// Hook entrypoint
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const input = JSON.parse(await readStdin());
  if (input.transcript_path) {
    processStopEvent(input.transcript_path);
  }
  // Stop hook output is ignored by Claude Code; exit cleanly
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8') || '{}';
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
node --test tests/response-capture.test.js
```

Expected: all 6 tests pass

- [ ] **Step 5: Commit**

```bash
git add hooks/response-capture.js tests/response-capture.test.js
git commit -m "feat: response-capture hook — hash Claude responses, track approach loops"
```

---

## Task 5: Prompt Submit Hook — Metrics

**Files:**
- Create: `hooks/prompt-submit.js`
- Create: `tests/prompt-submit.test.js`

- [ ] **Step 1: Write failing tests for metrics**

Create `tests/prompt-submit.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const TEST_DIR = join(tmpdir(), 'coaster-ps-test-' + Date.now());
mkdirSync(TEST_DIR, { recursive: true });
process.env.COASTER_STATE_DIR = TEST_DIR;
process.env.COASTER_PLUGIN_ROOT = new URL('..', import.meta.url).pathname;

const { updateMetrics, countKeywordHits } = await import('../hooks/prompt-submit.js');
const { readState, writeState, freshState } = await import('../hooks/state.js');

test('updateMetrics increments turn_count', () => {
  const state = freshState();
  state.turn_count = 4;
  writeState(state);
  updateMetrics('hello world', state);
  assert.equal(state.turn_count, 5);
});

test('updateMetrics adds to user_tokens_total', () => {
  const state = freshState();
  state.user_tokens_total = 50;
  updateMetrics('a'.repeat(80), state); // 80 chars ≈ 20 tokens
  assert.ok(state.user_tokens_total > 50);
});

test('updateMetrics updates last_activity', () => {
  const state = freshState();
  const before = Math.floor(Date.now() / 1000);
  updateMetrics('ping', state);
  assert.ok(state.last_activity >= before);
});

test('countKeywordHits counts exact keyword matches case-insensitively', () => {
  const keywords = ['stuck', 'not working', 'broken'];
  assert.equal(countKeywordHits("I'm stuck and it's not working", keywords), 2);
  assert.equal(countKeywordHits("STUCK again, still BROKEN", keywords), 2);
  assert.equal(countKeywordHits("everything is fine", keywords), 0);
});

test('updateMetrics accumulates keyword_freq across calls', () => {
  const state = freshState();
  updateMetrics("i'm stuck", state);
  updateMetrics("still stuck again", state);
  assert.ok((state.keyword_freq['stuck'] ?? 0) >= 2);
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
node --test tests/prompt-submit.test.js
```

Expected: `Error: Cannot find module '../hooks/prompt-submit.js'`

- [ ] **Step 3: Implement metrics functions in hooks/prompt-submit.js**

```js
import { fileURLToPath } from 'node:url';
import { readState, writeState, loadConfig } from './state.js';

export function countKeywordHits(text, keywords) {
  const lower = text.toLowerCase();
  return keywords.reduce((count, kw) => count + (lower.includes(kw) ? 1 : 0), 0);
}

export function updateMetrics(prompt, state) {
  const config = loadConfig();
  state.turn_count += 1;
  state.user_tokens_total += Math.ceil(prompt.length / 4);
  state.last_activity = Math.floor(Date.now() / 1000);

  // Accumulate keyword frequency
  for (const kw of config.stress_keywords) {
    if (prompt.toLowerCase().includes(kw)) {
      state.keyword_freq[kw] = (state.keyword_freq[kw] ?? 0) + 1;
    }
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
node --test tests/prompt-submit.test.js
```

Expected: all 5 tests pass

- [ ] **Step 5: Commit**

```bash
git add hooks/prompt-submit.js tests/prompt-submit.test.js
git commit -m "feat: prompt-submit metrics — turn count, token tracking, keyword frequency"
```

---

## Task 6: Prompt Submit Hook — Signal Detection + Injection

**Files:**
- Modify: `hooks/prompt-submit.js`
- Modify: `tests/prompt-submit.test.js`

- [ ] **Step 1: Add failing tests for signal detection**

Append to `tests/prompt-submit.test.js`:

```js
const { detectSignals, buildInjection } = await import('../hooks/prompt-submit.js');

test('detectSignals.overwork fires when elapsed >= threshold', () => {
  const state = freshState();
  state.session_start = Math.floor(Date.now() / 1000) - 91 * 60; // 91 min ago
  const config = loadConfig();
  const signals = detectSignals(state, config);
  assert.ok(signals.some(s => s.type === 'overwork'));
});

test('detectSignals.overwork does not fire under threshold', () => {
  const state = freshState();
  state.session_start = Math.floor(Date.now() / 1000) - 30 * 60; // 30 min ago
  const config = loadConfig();
  const signals = detectSignals(state, config);
  assert.ok(!signals.some(s => s.type === 'overwork'));
});

test('detectSignals.debt fires when claude ratio > threshold', () => {
  const state = freshState();
  state.claude_tokens_total = 9000;
  state.user_tokens_total = 1000; // ratio = 0.9
  const config = loadConfig();
  const signals = detectSignals(state, config);
  assert.ok(signals.some(s => s.type === 'debt'));
});

test('detectSignals.loop fires when 3+ of last 5 hashes match', () => {
  const state = freshState();
  state.approach_hashes = ['aaaa', 'bbbb', 'aaaa', 'aaaa', 'cccc'];
  const config = loadConfig();
  const signals = detectSignals(state, config);
  assert.ok(signals.some(s => s.type === 'loop'));
});

test('detectSignals.loop does not fire when fewer than 3 match', () => {
  const state = freshState();
  state.approach_hashes = ['aaaa', 'bbbb', 'cccc', 'dddd', 'aaaa'];
  const config = loadConfig();
  const signals = detectSignals(state, config);
  assert.ok(!signals.some(s => s.type === 'loop'));
});

test('detectSignals.stress fires when keyword hits >= threshold', () => {
  const state = freshState();
  state.keyword_freq = { stuck: 2, broken: 1, 'not working': 1 }; // 4 hits total
  const config = loadConfig();
  const signals = detectSignals(state, config);
  assert.ok(signals.some(s => s.type === 'stress'));
});

test('buildInjection returns empty string when no signals', () => {
  assert.equal(buildInjection([], 'peer_coder'), '');
});

test('buildInjection returns formatted string when signals present', () => {
  const result = buildInjection([{ type: 'overwork', value: '92min' }], 'peer_coder');
  assert.match(result, /coaster/);
  assert.match(result, /overwork/);
  assert.match(result, /peer_coder/);
});
```

Update the existing `state.js` import line at the top of `tests/prompt-submit.test.js` to also pull in `loadConfig`:

```js
const { readState, writeState, freshState, loadConfig } = await import('../hooks/state.js');
```

- [ ] **Step 2: Run new tests to verify they fail**

```bash
node --test tests/prompt-submit.test.js
```

Expected: new tests fail with `detectSignals is not a function`

- [ ] **Step 3: Add signal detection to hooks/prompt-submit.js**

Append to `hooks/prompt-submit.js`:

```js
export function detectSignals(state, config) {
  const signals = [];
  const now = Math.floor(Date.now() / 1000);

  // Cognitive Overwork
  const elapsedMin = (now - state.session_start) / 60;
  if (elapsedMin >= config.thresholds.overwork_minutes) {
    signals.push({ type: 'overwork', value: `${Math.floor(elapsedMin)}min` });
  }

  // Cognitive Debt
  const totalTokens = state.claude_tokens_total + state.user_tokens_total;
  if (totalTokens > 0) {
    const ratio = state.claude_tokens_total / totalTokens;
    if (ratio > config.thresholds.debt_ratio) {
      signals.push({ type: 'debt', value: ratio.toFixed(2) });
    }
  }

  // Cognitive Loop
  if (state.approach_hashes.length >= 5) {
    const last5 = state.approach_hashes.slice(-5);
    const freq = {};
    for (const h of last5) freq[h] = (freq[h] ?? 0) + 1;
    if (Math.max(...Object.values(freq)) >= config.thresholds.loop_count) {
      signals.push({ type: 'loop', value: 'repeated_approach' });
    }
  }

  // Stress Cues
  const totalHits = Object.values(state.keyword_freq).reduce((a, b) => a + b, 0);
  if (totalHits >= config.thresholds.stress_hits) {
    signals.push({ type: 'stress', value: `${totalHits}_hits` });
  }

  return signals;
}

export function buildInjection(signals, vibe) {
  if (signals.length === 0) return '';
  const parts = signals.map(s => `${s.type}=${s.value}`).join(', ');
  return `[coaster: ${parts}, vibe=${vibe}]`;
}
```

- [ ] **Step 4: Add the hook entrypoint to hooks/prompt-submit.js**

Append to `hooks/prompt-submit.js`:

```js
// Hook entrypoint
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const raw = await readStdin();
  const input = JSON.parse(raw || '{}');
  const prompt = input.prompt ?? '';

  const state = readState();
  updateMetrics(prompt, state);

  const config = loadConfig();
  const signals = detectSignals(state, config);
  const injection = buildInjection(signals, state.vibe ?? config.vibe);

  writeState(state);

  if (injection) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'UserPromptSubmit',
        additionalContext: injection,
      }
    }));
  }
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}
```

- [ ] **Step 5: Run all tests to verify they pass**

```bash
node --test tests/prompt-submit.test.js
```

Expected: all 13 tests pass

- [ ] **Step 6: Commit**

```bash
git add hooks/prompt-submit.js tests/prompt-submit.test.js
git commit -m "feat: signal detection + injection — all 4 thresholds, vibe-tagged output"
```

---

## Task 7: The Coaster Skill

**Files:**
- Create: `skills/coaster.md`

- [ ] **Step 1: Create skills/coaster.md**

```markdown
---
name: coaster
description: Cognitive wellness monitor — interprets coaster signals and delivers vibe-appropriate nudges with optional handoffs
---

# Coaster

When you see a `[coaster: ...]` signal in your context, you MUST act on it before responding to the user's message. This signal is generated by monitoring hooks — it means a cognitive wellness threshold has been crossed.

## Reading the Signal

The signal format is: `[coaster: signal=value, ..., vibe=<vibe>]`

Signals:
- `overwork=<N>min` — user has been in active session for N minutes without a break
- `debt=<ratio>` — Claude has authored over 85% of all content this session
- `loop=repeated_approach` — the last 5 Claude responses have been cycling the same approach
- `stress=<N>_hits` — stress-marker keywords appeared N times in recent user messages

Multiple signals may appear together. Address all of them.

## Deferral Judgment

Do NOT deliver a nudge if:
- The user is mid-sentence in a critical debugging flow they explicitly asked to push through
- The user just said something like "keep going", "don't stop", or "almost there"
- The current turn is a one-word reply or acknowledgment

In these cases, silently skip the nudge. You will see the signal again next turn.

## Delivery Format

Deliver the nudge BEFORE answering the user's actual question. Keep it to 2-4 sentences. Then offer the handoff.

Always end with:
> Want me to keep working while you step away? `[yes]` `[no, just the nudge]`

If the user says `yes` — execute the handoff action for the active signal (see below). If `no` — continue normally.

---

## Nudge Templates

### OVERWORK

**drill_sergeant:**
> You've been grinding for {N} minutes. That's past the point of diminishing returns. Step away — 10 minutes now saves an hour of bad decisions later. I'll have a full handoff ready if you want it.

**zen_master:**
> The mind that works without rest begins to work against itself. You have been here {N} minutes. Perhaps what you seek waits in the silence between sessions.

**peer_coder:**
> Hey. {N} minutes. You're not a compiler. Seriously — go get water, touch grass, stare at a wall. Your brain needs it. I can hold the fort.

---

### DEBT

**drill_sergeant:**
> You've been in passive mode — I've been doing most of the thinking this session. That builds learned helplessness. Time to re-engage your own brain. Step away, come back fresh, and drive.

**zen_master:**
> A river fed only by one source eventually loses its character. This session has been carried largely by me. A pause — and a return with your own hands on the work — restores the balance.

**peer_coder:**
> Real talk: I've been doing like 90% of the heavy lifting here. Not a judgement — but your brain is basically on autopilot right now. A break and a fresh start will actually help you learn this stuff.

---

### LOOP

**drill_sergeant:**
> We've been circling the same approach for 5 turns. That's a dead end. Walking away and returning with fresh eyes breaks loops faster than one more iteration. I've mapped all the paths we've tried — want the audit?

**zen_master:**
> The path walked many times in the same direction leads only deeper into familiar ground. We have returned to this place before. Perhaps the answer lies in a direction not yet walked.

**peer_coder:**
> Okay so... we've tried basically the same thing like 5 times now. I love the commitment but this isn't it. Walk away for 10, come back, I'll have a completely different angle ready. Sometimes fresh eyes are the fix.

---

### STRESS

**drill_sergeant:**
> Your language is showing strain. That means you're past productive frustration and into counterproductive tunnel vision. Stop. The problem will still be here. A clear head solves it faster.

**zen_master:**
> The words you reach for carry weight — frustration, resistance, struggle. These are signals, not failures. Rest is not retreat. Return when the water is still.

**peer_coder:**
> Hey, I'm picking up some stress vibes in your messages. Totally valid — this is hard. But you're at the point where you're fighting the problem instead of solving it. Short break, I'll make a calm plan for when you're back.

---

## Handoff Actions

When the user accepts the handoff offer, produce the following before signing off:

### OVERWORK handoff
Write a structured note with three sections:
1. **Where we are:** One paragraph on the current state of the task — what's been built, what's working, what's open.
2. **Open threads:** Bullet list of unresolved questions or decisions.
3. **First move on return:** One specific, concrete action the user can take in the first 5 minutes back — small enough to build momentum.

### LOOP handoff
Write an audit with three sections:
1. **Approaches tried:** Numbered list of each distinct approach attempted this session, with a one-line note on why it didn't work.
2. **The stuck pattern:** One paragraph identifying the underlying assumption that keeps leading back to the same place.
3. **Two fresh angles:** Two genuinely different approaches not yet tried — different enough that they couldn't both fail for the same reason.

### DEBT handoff
Write a learning walkthrough with two sections:
1. **What was built:** Walk through the key decisions Claude made this session — what was chosen, what was rejected, and why. Written as explanation, not as documentation.
2. **What to understand before continuing:** Three questions the user should be able to answer after reading this. If they can't, that's where to focus on return.

### STRESS handoff
Write a decomposition with two sections:
1. **The actual problem:** One paragraph reframing the overwhelming thing calmly — strip out the emotional charge, describe just the technical challenge.
2. **Sequenced plan:** Numbered list of steps, ordered by dependency. The first step should be achievable in under 10 minutes and should produce a visible result.
```

- [ ] **Step 2: Verify all 12 templates are present**

Count signal × vibe combinations:

```bash
grep -c "drill_sergeant\|zen_master\|peer_coder" skills/coaster.md
```

Expected output: `12` (3 vibes × 4 sections, each labeled once)

- [ ] **Step 3: Commit**

```bash
git add skills/coaster.md
git commit -m "feat: coaster skill — 12 vibe×signal templates, 4 handoff actions, deferral rules"
```

---

## Task 8: Integration Test

**Files:**
- Create: `tests/integration.test.js`

- [ ] **Step 1: Write the integration test**

Create `tests/integration.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const TEST_DIR = join(tmpdir(), 'coaster-int-test-' + Date.now());
mkdirSync(TEST_DIR, { recursive: true });
process.env.COASTER_STATE_DIR = TEST_DIR;
process.env.COASTER_PLUGIN_ROOT = new URL('..', import.meta.url).pathname;

const { resetSession } = await import('../hooks/session-start.js');
const { processStopEvent } = await import('../hooks/response-capture.js');
const { updateMetrics, detectSignals, buildInjection } = await import('../hooks/prompt-submit.js');
const { readState, writeState, loadConfig, freshState } = await import('../hooks/state.js');

test('full session: stress signal fires after repeated stress keywords', () => {
  resetSession();
  const config = loadConfig();

  const stressMessages = [
    "why is this not working",
    "still broken, ugh",
    "i don't get it, stuck again",
  ];

  let lastState;
  for (const msg of stressMessages) {
    const state = readState();
    updateMetrics(msg, state);
    writeState(state);
    lastState = state;
  }

  const signals = detectSignals(lastState, config);
  assert.ok(signals.some(s => s.type === 'stress'), 'stress signal should fire');
});

test('full session: loop signal fires after repeated approach hashes', () => {
  resetSession();
  const config = loadConfig();

  // Simulate 5 Stop events with same response text (same approach)
  const transcriptPath = join(TEST_DIR, 'loop-transcript.jsonl');
  const sameResponse = 'Let me try using a recursive approach to solve this problem here';

  for (let i = 0; i < 5; i++) {
    writeFileSync(transcriptPath, JSON.stringify({
      role: 'assistant',
      content: [{ type: 'text', text: sameResponse }]
    }));
    processStopEvent(transcriptPath);
  }

  const state = readState();
  const signals = detectSignals(state, config);
  assert.ok(signals.some(s => s.type === 'loop'), 'loop signal should fire after 5 identical responses');
});

test('full session: no signal injected on clean turn', () => {
  resetSession();
  const config = loadConfig();
  const state = readState();
  updateMetrics('looks good, ship it', state);
  const signals = detectSignals(state, config);
  const injection = buildInjection(signals, config.vibe);
  assert.equal(injection, '', 'no injection on clean turn');
});

test('full session: overwork signal fires after threshold elapsed', () => {
  resetSession();
  const config = loadConfig();
  const state = readState();
  // Backdate session start by 95 minutes
  state.session_start = Math.floor(Date.now() / 1000) - 95 * 60;
  writeState(state);

  const updated = readState();
  updateMetrics('just a normal message', updated);
  const signals = detectSignals(updated, config);
  assert.ok(signals.some(s => s.type === 'overwork'), 'overwork signal should fire at 95 minutes');
});

test('injection string contains signal type and vibe', () => {
  const signals = [{ type: 'overwork', value: '95min' }];
  const injection = buildInjection(signals, 'zen_master');
  assert.match(injection, /overwork=95min/);
  assert.match(injection, /vibe=zen_master/);
});
```

- [ ] **Step 2: Run integration tests**

```bash
node --test tests/integration.test.js
```

Expected: all 5 tests pass

- [ ] **Step 3: Run the full test suite**

```bash
node --test 'tests/*.test.js'
```

Expected: all tests across all files pass

- [ ] **Step 4: Final commit**

```bash
git add tests/integration.test.js
git commit -m "test: integration suite — full session simulations for all 4 signals"
```

---

## Done

The plugin is complete. To install locally for testing:

```bash
# In ~/.claude/settings.json, add the plugin path manually:
# "enabledPlugins": { "coaster@local": true }
# Or follow the Claude Code plugin install process for local plugins.
```

To run all tests at any time:

```bash
node --test 'tests/*.test.js'
```
