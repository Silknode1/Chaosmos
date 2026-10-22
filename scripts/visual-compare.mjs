// Compose the reference screenshot and a current capture side by side for visual QA.
// Usage: node scripts/visual-compare.mjs <current.png> <out.png>
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { chromiumExecutable } from './chromium.mjs';

const [, , current = 'docs/screenshots/overview-1440.png', out = 'docs/screenshots/compare-reference-vs-overview.png'] = process.argv;
const b64 = (p) => `data:image/png;base64,${readFileSync(path.resolve(p)).toString('base64')}`;
const html = `<!doctype html><html><body style="margin:0;background:#05070f;font:600 15px system-ui;color:#c9d2e3;display:flex;gap:24px;padding:24px">
<figure style="margin:0;flex:1"><figcaption style="margin-bottom:10px">Reference — references/aetherops-ui-reference.png</figcaption><img src="${b64('references/aetherops-ui-reference.png')}" style="width:100%;border-radius:10px"></figure>
<figure style="margin:0;flex:1"><figcaption style="margin-bottom:10px">Chaosmos — ${path.basename(current)} (1440×1024)</figcaption><img src="${b64(current)}" style="width:100%;border-radius:10px"></figure>
</body></html>`;
const browser = await chromium.launch({ executablePath: chromiumExecutable() });
const page = await browser.newPage({ viewport: { width: 2100, height: 900 } });
await page.setContent(html, { waitUntil: 'load' });
await page.screenshot({ path: out, fullPage: true });
await browser.close();
console.log(out);
