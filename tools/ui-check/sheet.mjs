// Puts the screenshots of one flows.mjs run side by side. Usage: bun sheet.mjs light-390
import puppeteer from 'puppeteer-core';
import { readdirSync, readFileSync } from 'node:fs';

const dir = `${import.meta.dirname}/out/${process.argv[2] ?? 'light-390'}`;
const files = readdirSync(dir).filter((f) => /^\d\d-.*\.png$/.test(f)).sort();
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage();
await page.setViewport({ width: 1500, height: 100 });
for (let i = 0; i < files.length; i += 6) {
  const cells = files.slice(i, i + 6).map((f) => `<figure style="margin:0;width:240px"><img style="width:100%;border:1px solid #999" src="data:image/png;base64,${readFileSync(`${dir}/${f}`, 'base64')}"><figcaption>${f}</figcaption></figure>`);
  await page.setContent(`<body style="margin:8px;display:flex;gap:8px;font:13px system-ui;background:#ccc">${cells.join('')}`);
  await page.screenshot({ path: `${dir}/sheet-${i / 6 + 1}.png`, fullPage: true });
}
await browser.close();
