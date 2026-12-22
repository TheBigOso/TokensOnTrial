'use strict';
// Drives the real app against a throwaway project: read, review, apply, undo.
// Usage: node test/app-check.js [path to a built app] [folder for screenshots]
const { _electron } = require('playwright-core'), path = require('path'), fs = require('fs'), assert = require('assert');
const { build } = require('./fixture');
// Chromium writes every connection it tries to this log.
const netLog = f => path.join(f.base, 'net.json');
(async () => {
  const [exe, shots] = process.argv.slice(2), f = build(), args = [`--log-net-log=${netLog(f)}`, ...(process.getuid && process.getuid() === 0 ? ['--no-sandbox', '--disable-gpu'] : [])];
  const app = await _electron.launch({ ...(exe ? { executablePath: exe, args } : { args: [path.join(__dirname, '..'), ...args] }),
    env: { ...process.env, CLAUDE_CONFIG_DIR: f.claude, TOT_HISTORY: f.history, TOT_USER_DATA: path.join(f.base, 'data') } });
  const page = await app.firstWindow(), errors = [], shot = async n => shots && page.screenshot({ path: path.join(shots, n + '.png') });
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  await page.waitForSelector('#suggested .item');
  await shot('1-main');
  const file = path.join(f.root, 'CLAUDE.md'), before = fs.readFileSync(file);
  for (const b of await page.$$('#suggested input')) await b.check();
  await page.click('#yours summary');
  await page.check('#own .item:has-text("Release history") input');
  await shot('2-picked');
  await page.click('#review'); await page.waitForSelector('#dialog[open]'); await shot('3-review');
  await page.click('#apply'); await page.waitForSelector('#history button');
  assert.ok(!fs.readFileSync(file, 'utf8').includes('Release history'));
  await page.locator('#past').scrollIntoViewIfNeeded(); await shot('4-applied');
  await page.click('#history button'); await page.waitForSelector('text=undone');
  assert.ok(fs.readFileSync(file).equals(before));
  assert.deepEqual(errors, []);
  await page.waitForTimeout(8000);
  await app.close();
  const net = fs.readFileSync(netLog(f), 'utf8'), hosts = [...new Set([...net.matchAll(/"url":"(https?:\/\/[^"]+)"/g)].map(m => m[1]))].filter(u => !/^http:\/\/(127\.0\.0\.1|localhost)/.test(u));
  assert.deepEqual(hosts, [], 'the app tried to use the network: ' + hosts.join(' '));
  console.log('App check passed: read, review, apply and undo all work, and nothing went over the network.');
})().catch(e => { console.error(e); process.exit(1); });
