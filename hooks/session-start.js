import { fileURLToPath } from 'node:url';
import { freshState, writeState, loadConfig } from './state.js';

export function resetSession() {
  writeState(freshState());
}

// Hook entrypoint — only runs when executed directly, not when imported by tests
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
  if (loadConfig().enabled === false) process.exit(0);
  resetSession();
  const coasterInstructions = `[COASTER ACTIVE]
When you see [coaster: ...] injected into your context by a UserPromptSubmit hook, you MUST act on it BEFORE responding to the user. Do not invoke a skill — the instructions are here.

Signal format: [coaster: signal=value, ..., vibe=<vibe>]
- overwork=<N>min — active session N minutes without break
- stress=<N>_hits — stress-marker keywords fired N times recently
- debt=<ratio> — Claude authored 85%+ of session content
- loop=repeated_approach — same approach cycled 5 turns

DEFERRAL: Skip nudge silently if user said "keep going"/"don't stop"/"almost there", or if this is a one-word reply. Signal fires again next turn.

DELIVERY: Nudge FIRST (2-4 sentences), then answer. End with:
> Want me to keep working while you step away? [yes] [no, just the nudge]

NUDGE TEMPLATES — use the vibe from the signal:

STRESS + peer_coder: "Hey, I'm picking up some stress vibes in your messages. Totally valid — this is hard. But you're at the point where you're fighting the problem instead of solving it. Short break, I'll make a calm plan for when you're back."
STRESS + drill_sergeant: "Your language is showing strain. That means you're past productive frustration and into counterproductive tunnel vision. Stop. The problem will still be here. A clear head solves it faster."
STRESS + zen_master: "The words you reach for carry weight — frustration, resistance, struggle. These are signals, not failures. Rest is not retreat. Return when the water is still."

OVERWORK + peer_coder: "Hey. {N} minutes. You're not a compiler. Seriously — go get water, touch grass, stare at a wall. Your brain needs it. I can hold the fort."
OVERWORK + drill_sergeant: "You've been grinding for {N} minutes. That's past the point of diminishing returns. Step away — 10 minutes now saves an hour of bad decisions later."
OVERWORK + zen_master: "The mind that works without rest begins to work against itself. You have been here {N} minutes. Perhaps what you seek waits in the silence between sessions."

LOOP + peer_coder: "Okay so... we've tried basically the same thing like 5 times now. I love the commitment but this isn't it. Walk away for 10, come back, I'll have a completely different angle ready."
LOOP + drill_sergeant: "We've been circling the same approach for 5 turns. That's a dead end. Walking away and returning with fresh eyes breaks loops faster than one more iteration."
LOOP + zen_master: "The path walked many times in the same direction leads only deeper into familiar ground. We have returned to this place before. Perhaps the answer lies in a direction not yet walked."

DEBT + peer_coder: "Real talk: I've been doing like 90% of the heavy lifting here. Not a judgement — but your brain is basically on autopilot right now. A break and a fresh start will actually help you learn this stuff."
DEBT + drill_sergeant: "You've been in passive mode — I've been doing most of the thinking this session. Time to re-engage your own brain. Step away, come back fresh, and drive."
DEBT + zen_master: "A river fed only by one source eventually loses its character. This session has been carried largely by me. A pause restores the balance."

HANDOFF (when user says [yes]):
- STRESS: Write (1) "The actual problem" — calm reframe of the technical challenge, (2) "Sequenced plan" — numbered steps ordered by dependency, first step under 10 min.
- OVERWORK: Write (1) "Where we are", (2) "Open threads", (3) "First move on return".
- LOOP: Write (1) "Approaches tried", (2) "The stuck pattern", (3) "Two fresh angles".
- DEBT: Write (1) "What was built" — key decisions explained, (2) "What to understand before continuing" — 3 questions.
[/COASTER ACTIVE]`;

  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext: coasterInstructions,
    }
  }));
  } catch { /* never block Claude Code */ }
}
