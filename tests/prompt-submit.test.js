import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const TEST_DIR = join(tmpdir(), 'coaster-ps-test-' + Date.now());
mkdirSync(TEST_DIR, { recursive: true });
process.env.COASTER_STATE_DIR = TEST_DIR;
process.env.COASTER_PLUGIN_ROOT = new URL('..', import.meta.url).pathname;

const { updateMetrics, countKeywordHits, detectSignals, buildInjection, isDismissal } = await import('../hooks/prompt-submit.js');
const { readState, writeState, freshState, loadConfig } = await import('../hooks/state.js');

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

test('updateMetrics accumulates keyword_hits_per_turn across calls', () => {
  const state = freshState();
  updateMetrics("i'm stuck", state);
  updateMetrics("still stuck again", state);
  assert.equal(state.keyword_hits_per_turn.length, 2);
  assert.ok(state.keyword_hits_per_turn.reduce((a, b) => a + b, 0) >= 2);
});

test('detectSignals.overwork fires when elapsed >= threshold', () => {
  const state = freshState();
  state.session_start = Math.floor(Date.now() / 1000) - 91 * 60;
  const config = loadConfig();
  const signals = detectSignals(state, config);
  assert.ok(signals.some(s => s.type === 'overwork'));
});

test('detectSignals.overwork does not fire under threshold', () => {
  const state = freshState();
  state.session_start = Math.floor(Date.now() / 1000) - 30 * 60;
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
  state.keyword_hits_per_turn = [2, 1, 1]; // 4 total hits across 3 turns
  const config = loadConfig();
  const signals = detectSignals(state, config);
  assert.ok(signals.some(s => s.type === 'stress'));
});

test('detectSignals.debt does not fire when ratio <= threshold', () => {
  const state = freshState();
  state.claude_tokens_total = 5000;
  state.user_tokens_total = 5000; // ratio = 0.5
  const config = loadConfig();
  const signals = detectSignals(state, config);
  assert.ok(!signals.some(s => s.type === 'debt'));
});

test('detectSignals.stress does not fire when keyword hits < threshold', () => {
  const state = freshState();
  state.keyword_hits_per_turn = [1]; // only 1 hit, threshold is 3
  const config = loadConfig();
  const signals = detectSignals(state, config);
  assert.ok(!signals.some(s => s.type === 'stress'));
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

test('detectSignals suppresses signal within cooldown window', () => {
  const state = freshState();
  state.turn_count = 7;
  state.keyword_hits_per_turn = [2, 1, 1]; // stress threshold crossed
  state.last_nudge_turn = { stress: 5 }; // nudged 2 turns ago, cooldown=5
  const config = loadConfig();
  const signals = detectSignals(state, config);
  assert.ok(!signals.some(s => s.type === 'stress'), 'stress should be suppressed within cooldown');
});

test('isDismissal detects no, just the nudge', () => {
  assert.ok(isDismissal('no, just the nudge'));
  assert.ok(isDismissal('No, Just the Nudge'));
  assert.ok(isDismissal('[no]'));
  assert.ok(isDismissal('no'));
  assert.ok(!isDismissal('yes'));
  assert.ok(!isDismissal('ugh this is broken'));
});

test('detectSignals applies dismissal cooldown after user says no', () => {
  const state = freshState();
  state.turn_count = 8;
  state.keyword_hits_per_turn = [2, 1, 1];
  state.last_nudge_turn = { stress: 6 };
  state.last_dismissal_turn = { stress: 7 }; // dismissed 1 turn ago
  const config = loadConfig();
  const signals = detectSignals(state, config);
  assert.ok(!signals.some(s => s.type === 'stress'), 'stress suppressed by dismissal cooldown');
});

test('detectSignals fires signal after cooldown expires', () => {
  const state = freshState();
  state.turn_count = 12;
  state.keyword_hits_per_turn = [2, 1, 1]; // stress threshold crossed
  state.last_nudge_turn = { stress: 5 }; // nudged 7 turns ago, cooldown=5
  const config = loadConfig();
  const signals = detectSignals(state, config);
  assert.ok(signals.some(s => s.type === 'stress'), 'stress should fire after cooldown expires');
});

test('detectSignals fires signal after dismissal cooldown expires', () => {
  const state = freshState();
  state.turn_count = 30;
  state.keyword_hits_per_turn = [2, 1, 1];
  state.last_nudge_turn = { stress: 6 };
  state.last_dismissal_turn = { stress: 7 }; // dismissed 23 turns ago, dismissal cooldown=20
  const config = loadConfig();
  const signals = detectSignals(state, config);
  assert.ok(signals.some(s => s.type === 'stress'), 'stress fires after dismissal cooldown expires');
});
