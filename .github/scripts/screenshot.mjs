// Usage: node screenshot.mjs <siteUrl> <outDir>
// Crawls same-site links from the deployed root (bounded) and saves
// full-page screenshots at desktop and mobile sizes.
import { chromium } from 'playwright';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const [, , rawUrl, outDir] = process.argv;
if (!rawUrl || !outDir) {
  console.error('Usage: node screenshot.mjs <siteUrl> <outDir>');
  process.exit(1);
}
const root = new URL(rawUrl.endsWith('/') ? rawUrl : rawUrl + '/');
const MAX_PAGES = 15;
const viewports = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForSite() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(root, { cache: 'no-store' });
      if (res.ok) return;
    } catch {}
    await sleep(10_000);
  }
  throw new Error(`Site never became reachable: ${root}`);
}

function slug(u) {
  let p = u.pathname.slice(root.pathname.length).replace(/\/+$/, '');
  p = (p + (u.hash.startsWith('#/') ? '-' + u.hash.slice(2) : '')).replace(/^-/, '');
  return (p || 'home').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'home';
}

function normalize(href, base) {
  try {
    const u = new URL(href, base);
    if (u.origin !== root.origin || !u.pathname.startsWith(root.pathname)) return null;
    if (/\.(png|jpe?g|gif|svg|webp|ico|pdf|zip|json|txt|xml|js|css|mp[34]|wav|ogg)$/i.test(u.pathname)) return null;
    u.search = '';
    if (!u.hash.startsWith('#/')) u.hash = '';
    return u.toString();
  } catch {
    return null;
  }
}

async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {});
  await page.evaluate(() => document.fonts?.ready).catch(() => {});
  // Trigger lazy content by scrolling through the page.
  await page
    .evaluate(async () => {
      const step = window.innerHeight;
      for (let y = 0; y < document.body.scrollHeight; y += step) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 150));
      }
      window.scrollTo(0, 0);
    })
    .catch(() => {});
  await page.waitForTimeout(1500);
}

await waitForSite();
// Give the Pages CDN a moment to serve the fresh deployment.
await sleep(20_000);

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch();
try {
  // Discover pages with the desktop viewport.
  const discoverCtx = await browser.newContext({ viewport: viewports.desktop });
  const discover = await discoverCtx.newPage();
  const queue = [root.toString()];
  const seen = new Set(queue);
  const pages = [];
  while (queue.length && pages.length < MAX_PAGES) {
    const url = queue.shift();
    try {
      await discover.goto(url, { waitUntil: 'load', timeout: 60_000 });
      await settle(discover);
    } catch (e) {
      console.warn(`Skipping ${url}: ${e.message}`);
      continue;
    }
    pages.push(url);
    const hrefs = await discover.$$eval('a[href]', (as) => as.map((a) => a.getAttribute('href')));
    for (const h of hrefs) {
      const n = normalize(h, discover.url());
      if (n && !seen.has(n)) {
        seen.add(n);
        queue.push(n);
      }
    }
  }
  await discoverCtx.close();

  const used = new Set();
  for (const url of pages) {
    let name = slug(new URL(url));
    while (used.has(name)) name += '-x';
    used.add(name);
    for (const [label, viewport] of Object.entries(viewports)) {
      const ctx = await browser.newContext({
        viewport,
        deviceScaleFactor: 1,
        isMobile: label === 'mobile',
        hasTouch: label === 'mobile',
      });
      const page = await ctx.newPage();
      try {
        await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
        await settle(page);
        const file = join(outDir, `${name}-${label}.png`);
        await page.screenshot({ path: file, fullPage: true });
        console.log(`Saved ${file}`);
      } catch (e) {
        console.warn(`Failed ${url} (${label}): ${e.message}`);
      }
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
