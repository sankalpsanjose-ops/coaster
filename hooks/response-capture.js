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
