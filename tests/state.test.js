import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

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
  assert.deepEqual(state.keyword_hits_per_turn, []);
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
