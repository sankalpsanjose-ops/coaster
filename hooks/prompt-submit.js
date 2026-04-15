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

export function isDismissal(prompt) {
  const lower = prompt.toLowerCase().trim();
  return lower.includes('no, just the nudge') || lower === '[no]' || lower === 'no';
}

export function detectSignals(state, config) {
  const signals = [];
  const now = Math.floor(Date.now() / 1000);
  const cooldown = config.thresholds.nudge_cooldown_turns ?? 5;
  const dismissalCooldown = config.thresholds.nudge_dismissal_cooldown_turns ?? 20;
  const lastNudge = state.last_nudge_turn ?? {};
  const lastDismissal = state.last_dismissal_turn ?? {};

  function onCooldown(type) {
    const sinceDismissal = lastDismissal[type] != null
      ? state.turn_count - lastDismissal[type]
      : Infinity;
    const sinceNudge = lastNudge[type] != null
      ? state.turn_count - lastNudge[type]
      : Infinity;
    if (sinceDismissal < dismissalCooldown) return true;
    if (sinceNudge < cooldown) return true;
    return false;
  }

  // Cognitive Overwork
  const elapsedMin = (now - state.session_start) / 60;
  if (elapsedMin >= config.thresholds.overwork_minutes && !onCooldown('overwork')) {
    signals.push({ type: 'overwork', value: `${Math.floor(elapsedMin)}min` });
  }

  // Cognitive Debt
  const totalTokens = state.claude_tokens_total + state.user_tokens_total;
  if (totalTokens > 0) {
    const ratio = state.claude_tokens_total / totalTokens;
    if (ratio > config.thresholds.debt_ratio && !onCooldown('debt')) {
      signals.push({ type: 'debt', value: ratio.toFixed(2) });
    }
  }

  // Cognitive Loop
  if (state.approach_hashes.length >= 5) {
    const last5 = state.approach_hashes.slice(-5);
    const freq = {};
    for (const h of last5) freq[h] = (freq[h] ?? 0) + 1;
    if (Math.max(...Object.values(freq)) >= config.thresholds.loop_count && !onCooldown('loop')) {
      signals.push({ type: 'loop', value: 'repeated_approach' });
    }
  }

  // Stress Cues (last 10 turns)
  const recentHits = state.keyword_hits_per_turn.reduce((a, b) => a + b, 0);
  if (recentHits >= config.thresholds.stress_hits && !onCooldown('stress')) {
    signals.push({ type: 'stress', value: `${recentHits}_hits` });
  }

  return signals;
}

const NUDGES = {
  stress: {
    peer_coder: "Hey, I'm picking up some stress vibes in your messages. Totally valid — this is hard. But you're at the point where you're fighting the problem instead of solving it. Short break, I'll make a calm plan for when you're back.",
    drill_sergeant: "Your language is showing strain. That means you're past productive frustration and into counterproductive tunnel vision. Stop. The problem will still be here. A clear head solves it faster.",
    zen_master: "The words you reach for carry weight — frustration, resistance, struggle. These are signals, not failures. Rest is not retreat. Return when the water is still.",
  },
  overwork: {
    peer_coder: (val) => `Hey. ${val}. You're not a compiler. Seriously — go get water, touch grass, stare at a wall. Your brain needs it. I can hold the fort.`,
    drill_sergeant: (val) => `You've been grinding for ${val}. That's past the point of diminishing returns. Step away — 10 minutes now saves an hour of bad decisions later.`,
    zen_master: (val) => `The mind that works without rest begins to work against itself. You have been here ${val}. Perhaps what you seek waits in the silence between sessions.`,
  },
  loop: {
    peer_coder: "Okay so... we've tried basically the same thing like 5 times now. I love the commitment but this isn't it. Walk away for 10, come back, I'll have a completely different angle ready.",
    drill_sergeant: "We've been circling the same approach for 5 turns. That's a dead end. Walking away and returning with fresh eyes breaks loops faster than one more iteration.",
    zen_master: "The path walked many times in the same direction leads only deeper into familiar ground. We have returned to this place before. Perhaps the answer lies in a direction not yet walked.",
  },
  debt: {
    peer_coder: "Real talk: I've been doing like 90% of the heavy lifting here. Not a judgement — but your brain is basically on autopilot right now. A break and a fresh start will actually help you learn this stuff.",
    drill_sergeant: "You've been in passive mode — I've been doing most of the thinking this session. Time to re-engage your own brain. Step away, come back fresh, and drive.",
    zen_master: "A river fed only by one source eventually loses its character. This session has been carried largely by me. A pause — and a return with your own hands on the work — restores the balance.",
  },
};

export function buildInjection(signals, vibe) {
  if (signals.length === 0) return '';
  const tag = signals.map(s => `${s.type}=${s.value}`).join(', ');

  const nudgeLines = signals.map(s => {
    const template = NUDGES[s.type]?.[vibe] ?? NUDGES[s.type]?.peer_coder ?? '';
    const text = typeof template === 'function' ? template(s.value) : template;
    return text ? `- ${s.type}: "${text}"` : '';
  }).filter(Boolean).join('\n');

  const handoffMap = {
    stress: '(1) "The actual problem" — calm 1-para reframe of the technical challenge; (2) "Sequenced plan" — numbered steps by dependency, first step under 10 min.',
    overwork: '(1) "Where we are" — current state, what\'s working, what\'s open; (2) "Open threads" — bullet list of unresolved questions; (3) "First move on return" — one specific action, achievable in 5 min.',
    loop: '(1) "Approaches tried" — numbered list with one-line note on why each failed; (2) "The stuck pattern" — the underlying assumption causing the loop; (3) "Two fresh angles" — genuinely different approaches not yet tried.',
    debt: '(1) "What was built" — walk through key decisions Claude made, what was chosen/rejected and why; (2) "What to understand before continuing" — 3 questions the user should be able to answer.',
  };
  const handoffLines = signals.map(s => handoffMap[s.type] ? `- If [yes] for ${s.type}: write ${handoffMap[s.type]}` : '').filter(Boolean).join('\n');

  return `[coaster: ${tag}, vibe=${vibe}]
COASTER: A wellness threshold was crossed. BEFORE responding to the user, deliver the nudge below (do not invoke a skill — act on this directly):
${nudgeLines}
Then ask: "Want me to keep working while you step away? [yes] [no, just the nudge]"
${handoffLines}
Skip this nudge only if the user said "keep going"/"don't stop"/"almost there" or sent a one-word reply.`;
}

// Hook entrypoint
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
  if (loadConfig().enabled === false) process.exit(0);
  const raw = await readStdin();
  const input = JSON.parse(raw || '{}');
  const prompt = input.prompt ?? '';

  const state = readState();
  updateMetrics(prompt, state);

  // Detect dismissal: if this turn immediately follows a nudge and user said no
  const lastNudgeTurn = state.last_nudge_turn ?? {};
  const prevTurn = state.turn_count - 1; // turn_count already incremented by updateMetrics
  const nudgedLastTurn = Object.entries(lastNudgeTurn).filter(([, t]) => t === prevTurn).map(([type]) => type);
  if (nudgedLastTurn.length > 0 && isDismissal(prompt)) {
    state.last_dismissal_turn = state.last_dismissal_turn ?? {};
    for (const type of nudgedLastTurn) {
      state.last_dismissal_turn[type] = state.turn_count;
    }
  }

  const config = loadConfig();
  const signals = detectSignals(state, config);
  const injection = buildInjection(signals, state.vibe ?? config.vibe);

  if (signals.length > 0) {
    state.last_nudge_turn = state.last_nudge_turn ?? {};
    for (const s of signals) {
      state.last_nudge_turn[s.type] = state.turn_count;
    }
  }

  writeState(state);

  if (injection) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'UserPromptSubmit',
        additionalContext: injection,
      }
    }));
  }
  } catch { /* never block Claude Code */ }
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}
