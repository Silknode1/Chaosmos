// Usage: node scripts/screenshot.mjs <path> <out.png> [width] [height] [--reduced] [--full]
import { chromium } from '@playwright/test';
import { chromiumExecutable } from './chromium.mjs';
const [, , route = '/overview', out = 'shot.png', w = '1440', h = '1024', ...flags] = process.argv;
const browser = await chromium.launch({ executablePath: chromiumExecutable() });
const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: 1, reducedMotion: flags.includes('--reduced') ? 'reduce' : 'no-preference' });
const errors = [];
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(`http://127.0.0.1:3000${route}`, { waitUntil: 'networkidle' });
await page.waitForTimeout(Number(process.env.WAIT ?? 2500));
await page.screenshot({ path: out, fullPage: flags.includes('--full') });
console.log(JSON.stringify({ out, errors: errors.slice(0, 8) }));
await browser.close();
