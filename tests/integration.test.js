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

  const transcriptPath = join(TEST_DIR, 'loop-transcript.jsonl');
  const sameResponse = 'Let me try using a recursive approach to solve this problem here';

  for (let i = 0; i < 5; i++) {
    writeFileSync(transcriptPath, JSON.stringify({
      type: 'assistant',
      message: { role: 'assistant', content: [{ type: 'text', text: sameResponse }] }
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
