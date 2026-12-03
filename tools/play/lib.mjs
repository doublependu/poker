// Shared by the play scripts, viewports, perf and load-time checks: serve the production build as Cloudflare would (brotli on text),
// drive the installed Chrome, open the game at a device profile, and read what it shows through ?test=1 (window.__poker), which holds
// only what's on screen, never the deck. Ported from drone's tools/play/lib.mjs (itself from m-sydney).
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { constants, brotliCompressSync } from 'node:zlib';
import { chromium } from 'playwright-core';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

export const PROFILES = {
  desktop: { viewport: { width: 1920, height: 1080 } },
  laptop: { viewport: { width: 1280, height: 720 } },
  // A phone: the CPU slowed 4x (which flatters a real phone's GPU), 50 Mbps
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, touch: true, cpuThrottle: 4, mbps: 50, latency: 40 },
  'phone-landscape': { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, touch: true, cpuThrottle: 4, mbps: 50, latency: 40 },
  'small-phone': { viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, touch: true },
  // The Spec's slow case: "Fast 4G" (about 9 Mbps, 170 ms) and a 4x slower CPU
  'slow-phone': { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, touch: true, cpuThrottle: 4, mbps: 9, latency: 170 },
  tablet: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, touch: true },
  'tablet-landscape': { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, touch: true },
  'touch-laptop': { viewport: { width: 1280, height: 720 }, touch: true, mobile: false },
  ultrawide: { viewport: { width: 2560, height: 1080 } }
};

const CONTENT_TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2' };

/** Serves dist/ as Cloudflare would: brotli on text */
export function serveDist(port = 0, root = join(ROOT, 'dist')) {
  if (!existsSync(join(root, 'index.html'))) throw new Error('No build found: run "npm run build" first.');
  const compressed = new Map();
  const server = http.createServer((req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = join(root, path);
    if (!file.startsWith(root + sep) || !existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    const ext = extname(file);
    const headers = { 'content-type': CONTENT_TYPES[ext] || 'application/octet-stream', 'cache-control': 'no-store' };
    let body = readFileSync(file);
    if (['.html', '.js', '.css', '.json', '.svg'].includes(ext) && /\bbr\b/.test(req.headers['accept-encoding'] || '')) {
      if (!compressed.has(file)) compressed.set(file, brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }));
      body = compressed.get(file);
      headers['content-encoding'] = 'br';
    }
    headers['content-length'] = body.length;
    res.writeHead(200, headers).end(body);
  });
  return new Promise((done) => server.listen(port, '127.0.0.1', () => done({
    url: `http://127.0.0.1:${server.address().port}/`,
    close: () => new Promise((closed) => { server.close(closed); server.closeAllConnections(); })
  })));
}

export function launchBrowser({ headed = false, gpu = 'auto', args: extra = [] } = {}) {
  const args = ['--ignore-gpu-blocklist', '--enable-precise-memory-info', '--autoplay-policy=no-user-gesture-required', ...extra];
  // SwiftShader: drawing in software, a pessimistic stand-in for a weak GPU
  if (gpu === 'software') args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader');
  else args.push('--use-angle=vulkan', '--enable-features=Vulkan');
  return chromium.launch({ channel: 'chrome', headless: !headed, args });
}

const warmedUp = new WeakSet();
/** A fresh profile each time, so nothing is cached. Waits for the menu (the game is interactive then). */
export async function openGame(browser, url, { profile = 'laptop', query = '', timeout = 60000, stayThrottled = false, video = null, storage = null, settle = true } = {}) {
  const { viewport, deviceScaleFactor = 1, touch = false, mobile = touch, cpuThrottle, mbps, latency = 40 } = PROFILES[profile];
  const context = await browser.newContext({ viewport, deviceScaleFactor, hasTouch: touch, isMobile: mobile, ...(video ? { recordVideo: { dir: video, size: viewport } } : {}) });
  if (!warmedUp.has(browser)) {
    warmedUp.add(browser);
    const warm = await context.newPage();
    await warm.goto('data:text/html,<!doctype html><body style="background:%23000"><canvas></canvas>');
    await warm.waitForTimeout(600);
    await warm.close();
  }
  const page = await context.newPage();
  const errors = [], warnings = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
    else if (m.type() === 'warning') warnings.push(m.text());
  });
  // Terms accepted and sound off unless a scenario says otherwise
  const saved = { 'poker-save': JSON.stringify({ v: 1, bankroll: 10000, termsAccepted: true }), 'poker-settings': JSON.stringify({ sound: false }), ...(storage ?? {}) };
  await page.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { for (const [k, v] of Object.entries(s)) if (v !== null) localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, saved);
  const cdp = await context.newCDPSession(page);
  if (cpuThrottle) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuThrottle });
  if (mbps) {
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: mbps * 125000, uploadThroughput: mbps * 40000 });
  }
  const started = Date.now();
  await page.goto(`${url}?test=1${query ? `&${query}` : ''}`, { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__poker?.state && ['menu', 'failed'].includes(window.__poker.state().screen), null, { timeout, polling: 50 });
  const wallMs = Date.now() - started;
  if (cpuThrottle && !stayThrottled) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  if (settle) await page.waitForTimeout(300);
  return { context, page, cdp, errors, warnings, wallMs, profile, touch };
}

export const state = (game) => game.page.evaluate(() => window.__poker.state());

/** What the game shows, with the interface over it */
export async function screenshot(game, path) {
  mkdirSync(dirname(path), { recursive: true });
  const shot = await game.page.screenshot().catch(() => null);
  if (shot) writeFileSync(path, shot);
  return !!shot;
}

/** Waits until fn(state) is true, polling the hook */
export async function until(game, fn, { timeout = 30000, every = 100 } = {}) {
  const end = Date.now() + timeout;
  for (;;) {
    const s = await state(game);
    if (fn(s)) return s;
    if (Date.now() > end) throw new Error(`Timed out waiting; last state: ${JSON.stringify(s).slice(0, 600)}`);
    await game.page.waitForTimeout(every);
  }
}

/** A real click or tap on an element */
export async function press(game, selector) {
  const el = game.page.locator(selector).first();
  await el.waitFor({ state: 'visible', timeout: 10000 });
  if (game.touch) await el.tap();
  else await el.click();
}

/** Frames grabbed from the game's canvas into ffmpeg (the interface isn't in them) */
export async function startRecording(game, file) {
  mkdirSync(dirname(file), { recursive: true });
  const ffmpeg = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-use_wallclock_as_timestamps', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', '-i', '-',
    '-fps_mode', 'vfr', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-pix_fmt', 'yuv420p', file], { stdio: ['pipe', 'ignore', 'inherit'] });
  ffmpeg.stdin.on('error', () => {});
  let recording = true;
  const frames = (async () => {
    while (recording) {
      const url = await game.page.evaluate(() => window.__poker?.grab?.()).catch(() => null);
      if (url) ffmpeg.stdin.write(Buffer.from(url.split(',')[1], 'base64'));
      await new Promise((done) => setTimeout(done, 80));
    }
  })();
  return async () => {
    recording = false;
    await frames;
    ffmpeg.stdin.end();
    await new Promise((done) => ffmpeg.on('close', done));
  };
}

export function stamp() {
  return new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
}

export function writeJson(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 2));
}
