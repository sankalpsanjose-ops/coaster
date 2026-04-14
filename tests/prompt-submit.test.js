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

test('updateMetrics accumulates keyword_freq across calls', () => {
  const state = freshState();
  updateMetrics("i'm stuck", state);
  updateMetrics("still stuck again", state);
  assert.ok((state.keyword_freq['stuck'] ?? 0) >= 2);
});
