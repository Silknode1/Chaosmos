// Usage: node scripts/check-overflow.mjs [/route] — lists elements wider than a 390px phone viewport.
import { chromium } from '@playwright/test';
import { chromiumExecutable } from './chromium.mjs';
const b = await chromium.launch({ executablePath: chromiumExecutable() });
const p = await b.newPage({ viewport: { width: 390, height: 844 } });
await p.goto(`http://127.0.0.1:3000${process.argv[2] ?? '/overview'}`, { waitUntil: 'networkidle' });
await p.waitForTimeout(2000);
const r = await p.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('body *')) {
    const b = el.getBoundingClientRect();
    if (b.right > 392 && b.width < 2000) out.push(`${el.tagName}.${(el.className?.baseVal ?? el.className ?? '').toString().slice(0, 70)} w=${Math.round(b.width)} r=${Math.round(b.right)}`);
  }
  return { sw: document.documentElement.scrollWidth, out: out.slice(0, 15) };
});
console.log(JSON.stringify(r, null, 1));
await b.close();
