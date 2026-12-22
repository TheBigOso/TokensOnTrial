'use strict';
// Everything that is specific to Claude Code: where it keeps its logs, which
// files it loads at the start of a session, and how a skill is switched off.
// Another tool gets its own file here with the same four exports.
const fs = require('fs'), path = require('path'), os = require('os'), readline = require('readline');
const md = require('../markdown');

const id = 'claude-code', name = 'Claude Code';
const defaultDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const list = d => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
const real = f => { try { return fs.realpathSync(f); } catch { return f; } };
const isDir = f => { try { return fs.statSync(f).isDirectory(); } catch { return false; } };

function logFiles(dir, out = []) {
  for (const e of list(dir)) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) logFiles(f, out);
    else if (e.name.endsWith('.jsonl')) out.push(f);
  }
  return out;
}

const cache = new Map();
async function readLog(file) {
  const st = fs.statSync(file), tag = st.mtimeMs + ':' + st.size, hit = cache.get(file);
  if (hit && hit.tag === tag) return hit.log;
  const log = { file, helper: /[\\/]subagents[\\/]/.test(file), cwd: null, steps: [], skills: [] };
  const steps = new Map();
  const lines = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
  for await (const line of lines) {
    if (log.cwd && !line.includes('"usage"') && !line.includes('<command-name>')) continue;
    let r; try { r = JSON.parse(line); } catch { continue; }
    if (!r || typeof r !== 'object') continue;
    if (!log.cwd && typeof r.cwd === 'string') log.cwd = r.cwd;
    const m = r.message;
    if (r.type === 'user' && m) {
      const text = typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.map(c => c && c.type === 'text' ? c.text : '').join('') : '';
      for (const c of text.matchAll(/<command-name>\/?([^<\s]+)<\/command-name>/g)) log.skills.push(c[1]);
    }
    if (r.type !== 'assistant' || !m || !m.usage || m.model === '<synthetic>') continue;
    for (const c of Array.isArray(m.content) ? m.content : [])
      if (c && c.type === 'tool_use' && c.name === 'Skill' && c.input) log.skills.push(String(c.input.skill || c.input.command || '').replace(/^\//, ''));
    // One reply is written as several lines that share an id; the last is complete.
    const u = m.usage, w = u.cache_creation_input_tokens || 0;
    const w5 = Math.min(w, (u.cache_creation && u.cache_creation.ephemeral_5m_input_tokens) || (u.cache_creation ? 0 : w));
    steps.set(m.id || r.uuid, { id: m.id || r.uuid, at: Date.parse(r.timestamp) || 0, model: m.model || '', input: u.input_tokens || 0,
      read: u.cache_read_input_tokens || 0, write5m: w5, write1h: w - w5, output: u.output_tokens || 0, fast: u.speed === 'fast' });
  }
  log.steps = [...steps.values()];
  cache.set(file, { tag, log });
  return log;
}

async function readSessions(dir) {
  const out = [], seen = new Set();
  const files = logFiles(path.join(dir, 'projects')).map(f => ({ f, t: fs.statSync(f).birthtimeMs })).sort((a, b) => a.t - b.t);
  let unreadable = 0;
  for (const { f } of files) {
    let log; try { log = await readLog(f); } catch { unreadable++; continue; }
    // A resumed or forked session repeats earlier steps in a new file.
    const steps = log.steps.filter(s => !seen.has(s.id) && seen.add(s.id));
    if (!log.steps.length) continue;
    const s0 = log.steps[0];
    out.push({ ...log, steps, startup: s0.input + s0.read + s0.write5m + s0.write1h, fresh: steps[0] === s0 });
  }
  return { sessions: out, unreadable };
}

// The folder whose files Claude Code loads: the repository root, or the folder itself.
function projectRoot(cwd) {
  for (let d = cwd; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) return d;
    if (path.dirname(d) === d) return cwd;
  }
}

const settingsFiles = (dir, root) => [path.join(dir, 'settings.json'), path.join(root, '.claude', 'settings.json'), path.join(root, '.claude', 'settings.local.json')];

function overrides(dir, root) {
  const out = {};
  for (const f of settingsFiles(dir, root)) {
    try { Object.assign(out, JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')).skillOverrides); } catch { /* missing or not plain JSON */ }
  }
  return out;
}

function imports(file, text, seen, out, depth = 0) {
  if (depth > 3) return;
  const lines = md.splitLines(text), kinds = md.annotate(lines);
  const plain = lines.filter((_, i) => kinds[i] === 'text').join('').replace(/`[^`\n]*`/g, '');
  for (const m of plain.matchAll(/(?:^|\s)@([^\s@]+)/g)) {
    const ref = m[1].replace(/[.,;:)]+$/, '');
    const target = real(ref.startsWith('~/') ? path.join(os.homedir(), ref.slice(2)) : path.resolve(path.dirname(file), ref));
    let ok = false; try { ok = fs.statSync(target).isFile() && fs.statSync(target).size < 2e6; } catch { /* not a file reference */ }
    if (!ok || seen.has(target)) continue;
    seen.add(target);
    const t = read(target);
    out.push({ path: target, text: t, scope: 'import', editable: false });
    imports(target, t, seen, out, depth + 1);
  }
}

function rules(dir) {
  const out = [];
  for (const e of list(dir)) {
    const f = path.join(dir, e.name);
    if (isDir(f)) out.push(...rules(f));
    else if (e.name.endsWith('.md') && !('paths' in md.frontmatter(read(f) || '').data)) out.push(f);
  }
  return out;
}

// Files that load at the start of every session, in the order they are searched
// for repeats: shared project files first, so a private copy is the one dropped.
function instructionFiles(dir, root) {
  const out = [], seen = new Set();
  const add = (f, scope) => {
    const p = real(f);
    if (seen.has(p)) return;
    const text = read(p);
    if (text === null) return;
    seen.add(p); out.push({ path: p, text, scope, editable: true });
  };
  const own = [path.join(root, 'CLAUDE.md'), path.join(root, '.claude', 'CLAUDE.md')];
  own.forEach(f => add(f, 'project'));
  if (!own.concat(path.join(root, 'CLAUDE.local.md')).some(f => fs.existsSync(f))) add(path.join(root, 'AGENTS.md'), 'project');
  rules(path.join(root, '.claude', 'rules')).forEach(f => add(f, 'project'));
  add(path.join(root, 'CLAUDE.local.md'), 'project');
  add(path.join(dir, 'CLAUDE.md'), 'personal');
  rules(path.join(dir, 'rules')).forEach(f => add(f, 'personal'));
  for (const f of [...out]) imports(f.path, f.text, seen, out);
  return out;
}

const HIDDEN = new Set(['off', 'user-invocable-only']);
function skills(dir, root) {
  const set = overrides(dir, root), out = [], seen = new Set();
  for (const [scope, base] of [['personal', path.join(dir, 'skills')], ['project', path.join(root, '.claude', 'skills')]])
    for (const e of list(base)) {
      if (e.name.startsWith('.') || e.name.toLowerCase() === 'synced') continue;
      const file = path.join(base, e.name, 'SKILL.md'), text = read(file);
      if (text === null) continue;
      const { data, body } = md.frontmatter(text), names = [...new Set([data.name || e.name, e.name])];
      if (seen.has(names[0])) continue;
      seen.add(names[0]);
      const state = names.map(n => set[n]).find(Boolean) || 'on';
      if (HIDDEN.has(state) || /^true$/i.test(data['disable-model-invocation'] || '') || data.paths) continue;
      const about = [data.description || (body.split(/\r?\n/).find(l => l.trim()) || '').trim(), data.when_to_use].filter(Boolean).join(' ').slice(0, 1536);
      out.push({ names, name: names[0], scope, file, about, tokens: md.estimateTokens(names[0] + ': ' + (state === 'name-only' ? '' : about)),
        // Claude can no longer pick the skill, but typing /name still runs it.
        off: { path: scope === 'personal' ? path.join(dir, 'settings.json') : path.join(root, '.claude', 'settings.local.json'), key: 'skillOverrides', value: 'user-invocable-only' } });
    }
  return out;
}

const readSetup = (dir, root) => ({ files: instructionFiles(dir, root), skills: skills(dir, root) });

module.exports = { id, name, defaultDir, readSessions, projectRoot, readSetup };
