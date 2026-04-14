import { fileURLToPath } from 'node:url';
import { freshState, writeState } from './state.js';

export function resetSession() {
  writeState(freshState());
}

// Hook entrypoint — only runs when executed directly, not when imported by tests
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  resetSession();
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'SessionStart',
      additionalContext: '',
    }
  }));
}
