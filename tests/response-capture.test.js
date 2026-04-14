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
