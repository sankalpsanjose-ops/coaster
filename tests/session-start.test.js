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
  assert.deepEqual(state.keyword_hits_per_turn, []);
  assert.deepEqual(state.approach_hashes, []);
});

test('resetSession does not throw when no existing state', () => {
  assert.doesNotThrow(() => resetSession());
});
