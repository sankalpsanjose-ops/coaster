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

  for (const kw of config.stress_keywords) {
    if (prompt.toLowerCase().includes(kw)) {
      state.keyword_freq[kw] = (state.keyword_freq[kw] ?? 0) + 1;
    }
  }
}
