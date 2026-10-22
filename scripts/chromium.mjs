// Resolve a Chromium for Playwright without downloading: prefer Playwright's
// expected build, else the newest headless shell already in the local cache.
import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from '@playwright/test';

export function chromiumExecutable() {
  if (process.env.CHAOSMOS_CHROMIUM) return process.env.CHAOSMOS_CHROMIUM;
  try {
    const expected = chromium.executablePath();
    if (existsSync(expected)) return undefined;
  } catch {
    /* fall through */
  }
  const cache = path.join(os.homedir(), 'Library/Caches/ms-playwright');
  if (!existsSync(cache)) return undefined;
  const shells = readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse();
  for (const d of shells) {
    const p = path.join(cache, d, 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell');
    if (existsSync(p)) return p;
  }
  return undefined;
}
