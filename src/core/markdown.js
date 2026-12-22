'use strict';
const splitLines = text => text.split(/(?<=\n)/);
const estimateTokens = text => Math.round(text.length / 4);

// Marks the lines that sit inside fenced code, and the ones inside block-level
// HTML comments, which Claude Code strips before sending the file. A settings
// block at the top of the file counts as code, so it's never offered as a trim.
function annotate(lines) {
  let fence = null, comment = false;
  const top = /^\uFEFF?---\s*$/.test(lines[0] || '') ? lines.findIndex((l, i) => i && l.trim() === '---') : -1;
  return lines.map((raw, i) => {
    if (i <= top) return 'code';
    const t = raw.trim();
    if (comment) { if (t.includes('-->')) comment = false; return 'comment'; }
    if (fence) { if (new RegExp('^' + fence[0] + '{' + fence.length + ',}$').test(t)) fence = null; return 'code'; }
    const f = /^(`{3,}|~{3,})/.exec(t);
    if (f) { fence = f[1]; return 'code'; }
    if (t.startsWith('<!--')) { if (!t.includes('-->')) comment = true; else if (!t.endsWith('-->')) return 'text'; return 'comment'; }
    return 'text';
  });
}

const headingOf = (line, kind) => {
  const m = kind === 'text' && /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line.replace(/^\uFEFF/, ''));
  return m ? { level: m[1].length, title: m[2] } : null;
};

const loadedText = (lines, kinds, start = 0, end = lines.length) => {
  let out = '';
  for (let i = start; i < end; i++) if (kinds[i] !== 'comment') out += lines[i];
  return out;
};

// Sections at the shallowest heading level that appears more than once, each
// with everything nested under it. start and end are line indexes, end excluded.
function sections(text) {
  const lines = splitLines(text), kinds = annotate(lines), heads = [];
  lines.forEach((l, i) => { const h = headingOf(l, kinds[i]); if (h) heads.push({ ...h, start: i }); });
  let level = 0;
  for (let n = 1; n <= 6 && !level; n++) if (heads.filter(h => h.level === n).length > 1) level = n;
  if (!level) return [];
  return heads.filter(h => h.level === level).map(h => {
    const next = heads.find(o => o.start > h.start && o.level <= level);
    const end = next ? next.start : lines.length;
    return { title: h.title, start: h.start, end, tokens: estimateTokens(loadedText(lines, kinds, h.start, end)) };
  });
}

const BULLET = /^(\s*)([-*+]|\d+[.)])\s+/;
const normalize = s => s.replace(BULLET, '').replace(/\s+/g, ' ').trim().toLowerCase();

// Paragraphs and list items that can be removed whole. A list item with items
// nested under it, a table row and a line that introduces a list are left out.
function blocks(text) {
  const lines = splitLines(text), kinds = annotate(lines), out = [];
  let heading = '', i = 0;
  const indent = s => /^\s*/.exec(s)[0].replace(/\t/g, '    ').length;
  while (i < lines.length) {
    const h = headingOf(lines[i], kinds[i]);
    if (h) { heading = h.title; i++; continue; }
    if (kinds[i] !== 'text' || !lines[i].trim()) { i++; continue; }
    const start = i, item = BULLET.test(lines[i]);
    i++;
    while (i < lines.length && kinds[i] === 'text' && lines[i].trim() && !headingOf(lines[i], 'text') && !BULLET.test(lines[i])) i++;
    const body = lines.slice(start, i).join('');
    let j = i; while (j < lines.length && !lines[j].trim()) j++;
    const deeper = j < lines.length && indent(lines[j]) > indent(lines[start]);
    if (deeper || /^\s*\|/.test(body) || /:\s*$/.test(body)) continue;
    const key = normalize(body);
    if (key.length >= 40) out.push({ key, start, end: i, heading, item });
  }
  return out;
}

const loadedTokens = text => { const l = splitLines(text); return estimateTokens(loadedText(l, annotate(l))); };

// The few frontmatter fields needed here, including folded and literal blocks.
function frontmatter(text) {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/.exec(text), data = {};
  if (!m) return { data, body: text };
  let key = null;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (kv) { key = kv[1]; data[key] = /^[|>][+-]?$/.test(kv[2]) ? '' : kv[2]; }
    else if (key && /^\s+\S/.test(line)) data[key] += (data[key] ? ' ' : '') + line.trim();
  }
  for (const k in data) data[k] = data[k].trim().replace(/^(['"])([\s\S]*)\1$/, '$2');
  return { data, body: text.slice(m[0].length) };
}

module.exports = { splitLines, estimateTokens, loadedTokens, sections, blocks, frontmatter, annotate };
