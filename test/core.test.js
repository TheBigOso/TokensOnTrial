'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path'), os = require('os');
const { Core } = require('../src/core'), md = require('../src/core/markdown'), { priceFor, stepCost } = require('../src/core/prices');
const { build, RULE } = require('./fixture');

const open = async () => {
  const f = build(), core = new Core({ dir: f.claude, historyDir: f.history });
  const info = await core.load();
  return { f, core, info, key: info.projects[0].key, view: core.project(info.projects[0].key, 0) };
};
const get = (v, kind, x) => v.trims.find(t => t.kind === kind && (!x || t.name === x || t.title === x || t.file === x));

test('counts each step once, even when lines and files repeat', async () => {
  const { info, view } = await open();
  assert.equal(info.projects.length, 1);
  assert.equal(info.projects[0].name, 'recipe-box');
  assert.equal(view.stats.tokens, 6 * (40010 + 300 + 41000 + 42000 + 43000 + 3 * 1010 + 3 * 300));
  assert.equal(view.stats.startupTokens, 40010);
});

test('cost matches a hand calculation and splits out startup', () => {
  const step = { model: 'claude-opus-5-6-20261101', input: 0, read: 100000, write5m: 0, write1h: 10000, output: 1000 };
  const c = stepCost(step, 60000);
  assert.ok(Math.abs(c.total - (100000 * 0.2 + 10000 * 8 + 1000 * 20) / 1e6) < 1e-12);
  assert.ok(Math.abs(c.startup - 60000 * 0.2 / 1e6) < 1e-12);
  assert.equal(priceFor('claude-sonnet-4-20250514').input, 3);
  assert.equal(priceFor('some-other-model'), null);
});

test('range leaves out older sessions', async () => {
  const { core, key } = await open();
  assert.equal(core.project(key, 3).stats.sessions, 2);
});

test('suggests unused skills and repeated lines, not used or hidden skills', async () => {
  const { view } = await open(), s = view.trims.filter(t => t.group === 'suggested');
  assert.deepEqual(s.filter(t => t.kind === 'skill').map(t => t.name).sort(), ['draw-diagram', 'import-recipes']);
  assert.deepEqual(s.filter(t => t.kind === 'repeat').map(t => [t.file, t.count]).sort(), [['CLAUDE.local.md', 1], ['CLAUDE.md', 1]]);
});

test('applies trims exactly, keeps line endings and code blocks, then undoes byte for byte', async () => {
  const { f, core, view, key } = await open(), file = path.join(f.root, 'CLAUDE.md'), before = fs.readFileSync(file);
  const settings = path.join(f.claude, 'settings.json'), was = fs.readFileSync(settings);
  const rec = core.apply([get(view, 'repeat', 'CLAUDE.md').id, get(view, 'section', 'Release history').id, get(view, 'skill', 'draw-diagram').id, get(view, 'skill', 'import-recipes').id], key);
  const now = fs.readFileSync(file, 'utf8');
  assert.equal(now.split(RULE).length - 1, 1);
  assert.ok(!now.includes('Release history') && now.includes('## Reminders\r\n') && !/[^\r]\n/.test(now));
  const json = JSON.parse(fs.readFileSync(settings, 'utf8'));
  assert.deepEqual(json, { model: 'opus', skillOverrides: { 'draw-diagram': 'user-invocable-only' } });
  const local = path.join(f.root, '.claude', 'settings.local.json');
  assert.ok(fs.existsSync(local));
  const names = core.project(key, 0).trims.map(t => t.name);
  assert.ok(!names.includes('draw-diagram') && !names.includes('import-recipes'));
  assert.deepEqual(core.history.undo(rec.id).blocked, []);
  assert.ok(fs.readFileSync(file).equals(before) && fs.readFileSync(settings).equals(was) && !fs.existsSync(local));
  assert.throws(() => core.history.undo(rec.id));
});

test('keeps the second copy when the section with the first copy is cut', async () => {
  const { f, core, view, key } = await open();
  core.apply([get(view, 'repeat', 'CLAUDE.md').id, get(view, 'section', 'Working rules').id], key);
  assert.ok(fs.readFileSync(path.join(f.root, 'CLAUDE.md'), 'utf8').includes('## Reminders\r\n\r\n- ' + RULE));
});

test('refuses when a file changed after it was read, and changes nothing', async () => {
  const { f, core, view, key } = await open(), file = path.join(f.root, 'CLAUDE.md');
  fs.appendFileSync(file, 'new line\n');
  const now = fs.readFileSync(file, 'utf8');
  assert.throws(() => core.apply([get(view, 'repeat', 'CLAUDE.md').id, get(view, 'skill', 'draw-diagram').id], key), /has changed/);
  assert.equal(fs.readFileSync(file, 'utf8'), now);
  assert.equal(core.history.list().length, 0);
});

test('undo keeps later edits: settings lose only the app’s entry, instructions are left alone', async () => {
  const { f, core, view, key } = await open(), file = path.join(f.root, 'CLAUDE.md'), settings = path.join(f.claude, 'settings.json');
  const rec = core.apply([get(view, 'section', 'Reminders').id, get(view, 'skill', 'draw-diagram').id], key);
  fs.appendFileSync(file, 'later edit\n');
  fs.writeFileSync(settings, JSON.stringify({ ...JSON.parse(fs.readFileSync(settings)), theme: 'dark' }));
  const r = core.history.undo(rec.id);
  assert.deepEqual(r.blocked, [fs.realpathSync(file)]);
  assert.ok(fs.readFileSync(file, 'utf8').endsWith('later edit\n'));
  assert.deepEqual(JSON.parse(fs.readFileSync(settings)), { model: 'opus', theme: 'dark' });
  assert.equal(core.history.list()[0].undone, null);
});

test('won’t touch a settings file it can’t parse', async () => {
  const { f, core, view, key } = await open(), settings = path.join(f.claude, 'settings.json');
  fs.writeFileSync(settings, '{ // note\n}');
  assert.throws(() => core.apply([get(view, 'skill', 'draw-diagram').id], key), /valid JSON/);
  assert.equal(fs.readFileSync(settings, 'utf8'), '{ // note\n}');
});

test('markdown: comments are free, nested items and intros are left alone', () => {
  assert.equal(md.loadedTokens('<!-- a long note for people\nmore -->\nabcd'), 1);
  const long = 'this is a long enough line to count as a repeated passage';
  assert.equal(md.blocks(`- ${long}\n  - child\n\n${long}:\n\n| ${long} |\n`).length, 0);
  assert.equal(md.blocks(`---\ndescription: ${long}\n---\n${long}\n`).length, 1);
});

test('a project reached through a link still shows short file names', async () => {
  const real = fs.mkdtempSync(path.join(os.tmpdir(), 'tot-real-')), link = real + '-link';
  fs.symlinkSync(real, link, 'junction');
  const f = build(link), core = new Core({ dir: f.claude, historyDir: f.history }), info = await core.load();
  const files = core.project(info.projects[0].key, 0).trims.filter(t => t.kind === 'repeat').map(t => t.file).sort();
  assert.deepEqual(files, ['CLAUDE.local.md', 'CLAUDE.md']);
});

test('an empty computer gives an empty list, not an error', async () => {
  const f = build(), core = new Core({ dir: path.join(f.base, 'nothing'), historyDir: f.history });
  const r = await core.load();
  assert.equal(r.found, false); assert.deepEqual(r.projects, []);
});
