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

  const hitsThisTurn = config.stress_keywords.reduce(
    (count, kw) => count + (prompt.toLowerCase().includes(kw) ? 1 : 0),
    0
  );
  state.keyword_hits_per_turn = [...state.keyword_hits_per_turn, hitsThisTurn].slice(-10);
}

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

  // Stress Cues (last 10 turns)
  const recentHits = state.keyword_hits_per_turn.reduce((a, b) => a + b, 0);
  if (recentHits >= config.thresholds.stress_hits) {
    signals.push({ type: 'stress', value: `${recentHits}_hits` });
  }

  return signals;
}

export function buildInjection(signals, vibe) {
  if (signals.length === 0) return '';
  const parts = signals.map(s => `${s.type}=${s.value}`).join(', ');
  return `[coaster: ${parts}, vibe=${vibe}]`;
}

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
