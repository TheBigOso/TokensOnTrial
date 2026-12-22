'use strict';
const path = require('path'), os = require('os'), fs = require('fs');
const { stepCost } = require('./prices');
const { findTrims, plan } = require('./trims');
const { History, readFile } = require('./history');
const { loadedTokens } = require('./markdown');
const adapters = [require('./adapters/claude-code')];
const DAY = 864e5;
const same = p => process.platform === 'win32' ? p.toLowerCase() : p;

class Core {
  constructor({ adapter = 'claude-code', dir, historyDir } = {}) {
    this.adapter = adapters.find(a => a.id === adapter);
    this.dir = dir || this.adapter.defaultDir();
    this.history = new History(historyDir || path.join(os.homedir(), '.tokens-on-trial', 'history'));
    this.trims = new Map();
  }

  async load() {
    const { sessions, unreadable } = await this.adapter.readSessions(this.dir);
    const projects = new Map();
    for (const s of sessions) {
      const root = s.cwd ? this.adapter.projectRoot(s.cwd) : null, key = root ? same(root) : '';
      if (!projects.has(key)) projects.set(key, { key, root, name: root ? path.basename(root) || root : 'Unknown folder', sessions: [], last: 0 });
      const p = projects.get(key); p.sessions.push(s);
      for (const x of s.steps) if (x.at > p.last) p.last = x.at;
    }
    this.sessions = sessions; this.unreadable = unreadable;
    this.projects = [...projects.values()].sort((a, b) => b.last - a.last);
    return { found: fs.existsSync(path.join(this.dir, 'projects')), dir: this.dir, unreadable, tool: this.adapter.name,
      projects: this.projects.map(p => ({ key: p.key, name: p.name, root: p.root, last: p.last, sessions: p.sessions.filter(s => !s.helper && s.steps.length).length })) };
  }

  stats(p, days, now = Date.now()) {
    const from = days ? now - days * DAY : 0;
    const r = { sessions: 0, helpers: 0, tokens: 0, cost: 0, startupCost: 0, unpriced: 0, startupTokens: 0, first: 0 };
    let opened = 0;
    for (const s of p.sessions) {
      const steps = s.steps.filter(x => x.at >= from);
      if (!steps.length) continue;
      s.helper ? r.helpers++ : r.sessions++;
      if (s.fresh && steps[0] === s.steps[0] && !s.helper) { opened++; r.startupTokens += s.startup; }
      for (const x of steps) {
        if (!r.first || x.at < r.first) r.first = x.at;
        const context = x.input + x.read + x.write5m + x.write1h, c = stepCost(x, s.startup);
        r.tokens += context + x.output;
        if (!c) { r.unpriced += context + x.output; continue; }
        r.cost += c.total; r.startupCost += c.startup;
      }
    }
    r.startupTokens = opened ? Math.round(r.startupTokens / opened) : 0;
    r.share = r.cost ? r.startupCost / r.cost : null;
    return r;
  }

  project(key, days, now) {
    const p = this.projects.find(x => x.key === key);
    if (!p) throw new Error('That project is no longer in the logs. Refresh to update the list.');
    const stats = this.stats(p, days, now);
    this.trims = new Map();
    if (!p.root || !fs.existsSync(p.root)) return { stats, trims: [], loads: [], missing: true };
    const setup = this.adapter.readSetup(this.dir, p.root);
    const usage = s => {
      const pool = s.scope === 'personal' ? this.sessions : p.sessions, main = pool.filter(x => !x.helper && x.steps.length).length;
      return { sessions: main, times: pool.reduce((n, x) => n + x.skills.filter(k => s.names.includes(k)).length, 0) };
    };
    const trims = findTrims(setup, usage);
    this.trims = new Map(trims.map(t => [t.id, t]));
    // File paths are resolved through links, so the folder they sit in has to be too.
    const root = [p.root, fs.realpathSync(p.root)].map(r => r.endsWith(path.sep) ? r : r + path.sep);
    const show = f => { const r = root.find(x => f.startsWith(x)); return r ? f.slice(r.length) : f.replace(os.homedir(), '~'); };
    return { stats, missing: false,
      loads: [...setup.files.map(f => ({ name: show(f.path), tokens: loadedTokens(f.text) })), { name: 'Skill list', tokens: setup.skills.reduce((n, s) => n + s.tokens, 0), count: setup.skills.length }].filter(x => x.tokens).sort((a, b) => b.tokens - a.tokens),
      trims: trims.map(({ id, kind, group, scope, tokens, name, about, title, count, sessions, path: f, where }) => ({ id, kind, group, scope, tokens, name, about, title, count, sessions, file: f && show(f), where: where && where.map(show) })) };
  }

  picked(ids) {
    const t = ids.map(i => this.trims.get(i));
    if (!t.length || t.some(x => !x)) throw new Error('Those picks are out of date. Refresh, then pick again.');
    return t;
  }

  preview(ids) { return plan(this.picked(ids), readFile).map(c => ({ path: c.path, isNew: c.before === null, hunks: c.hunks })); }

  apply(ids, project) {
    const t = this.picked(ids);
    return this.history.apply(plan(t, readFile), { tool: this.adapter.id, project, tokens: t.reduce((n, x) => n + x.tokens, 0),
      titles: t.map(x => x.kind === 'skill' ? `Skill ${x.name} hidden from Claude` : x.kind === 'section' ? `“${x.title}” cut from ${path.basename(x.path)}` : `${x.count} repeated ${x.count === 1 ? 'passage' : 'passages'} cut from ${path.basename(x.path)}`) });
  }
}

module.exports = { Core, adapters };
