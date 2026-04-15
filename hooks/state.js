import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const PLUGIN_ROOT = process.env.COASTER_PLUGIN_ROOT
  ?? join(fileURLToPath(import.meta.url), '..', '..');

const STATE_DIR = process.env.COASTER_STATE_DIR
  ?? join(homedir(), '.claude', 'coaster');

const STATE_FILE = join(STATE_DIR, 'session.json');
const CONFIG_FILE = join(STATE_DIR, 'config.json');
const DEFAULTS_FILE = join(PLUGIN_ROOT, 'config', 'defaults.json');

function ensureDir() {
  mkdirSync(STATE_DIR, { recursive: true });
}

export function freshState() {
  const now = Math.floor(Date.now() / 1000);
  return {
    session_start: now,
    last_activity: now,
    turn_count: 0,
    claude_tokens_total: 0,
    user_tokens_total: 0,
    keyword_hits_per_turn: [],
    approach_hashes: [],
    last_nudge_turn: {},
    last_dismissal_turn: {},
    vibe: loadConfig().vibe,
  };
}

export function readState() {
  try {
    const raw = readFileSync(STATE_FILE, 'utf8');
    return JSON.parse(raw);
  } catch {
    return freshState();
  }
}

export function writeState(state) {
  ensureDir();
  writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

export function loadConfig() {
  let defaults = {};
  try {
    defaults = JSON.parse(readFileSync(DEFAULTS_FILE, 'utf8'));
  } catch {}

  let user = {};
  try {
    user = JSON.parse(readFileSync(CONFIG_FILE, 'utf8'));
  } catch {}

  return {
    ...defaults,
    ...user,
    thresholds: { ...defaults.thresholds, ...user.thresholds },
    stress_keywords: user.stress_keywords ?? defaults.stress_keywords ?? [],
  };
}
