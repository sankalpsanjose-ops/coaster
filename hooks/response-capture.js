import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readState, writeState, loadConfig } from './state.js';

export function hashText(text) {
  return createHash('sha256').update(text.slice(0, 80)).digest('hex').slice(0, 4);
}

export function extractLastAssistantText(transcriptPath) {
  try {
    const lines = readFileSync(transcriptPath, 'utf8')
      .split('\n')
      .filter(l => l.trim());

    for (let i = lines.length - 1; i >= 0; i--) {
      const entry = JSON.parse(lines[i]);
      if (entry.type !== 'assistant') continue;
      const content = entry.message?.content ?? [];
      const textPart = content.find(p => p.type === 'text');
      if (textPart?.text) return textPart.text;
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
  try {
    if (loadConfig().enabled === false) process.exit(0);
    const raw = await readStdin();
    const input = JSON.parse(raw || '{}');
    if (input.transcript_path) {
      processStopEvent(input.transcript_path);
    }
    // Stop hook output is ignored by Claude Code; exit cleanly
  } catch { /* never block Claude Code */ }
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8') || '{}';
}
