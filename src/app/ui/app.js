'use strict';
const $ = i => document.getElementById(i), n = x => Math.round(x).toLocaleString('en-US');
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
const money = x => '$' + x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const big = x => x >= 1e9 ? (x / 1e9).toFixed(1) + ' billion' : x >= 1e6 ? (x / 1e6).toFixed(1) + ' million' : n(x);
const many = (x, one, more) => n(x) + ' ' + (x === 1 ? one : more || one + 's');
let view = null, picked = new Set(), hide;

function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(hide); hide = setTimeout(() => { $('toast').hidden = true; }, 7000); }
const run = async (button, fn) => {
  if (button) button.disabled = true;
  try { return await fn(); } catch (e) { toast(e.message); } finally { if (button) button.disabled = false; }
};

function describe(t) {
  if (t.kind === 'skill') return [`Hide the skill “${t.name}” from Claude`, `Not used in the ${many(t.sessions, 'session')} ${t.scope === 'personal' ? 'on this computer' : 'in this project'}. You can still run it by typing /${t.name}.${t.scope === 'personal' ? ' This applies to all your projects.' : ''}`];
  if (t.kind === 'repeat') return [`Cut ${many(t.count, 'repeated passage')} from ${t.file}`, t.where.length === 1 && t.where[0] === t.file ? 'The same words stay in another part of the file.' : `The same words stay in ${t.where.join(' and ')}.`];
  return [t.title, `A section of ${t.file}${t.scope === 'personal' ? ', which applies to all your projects' : ''}`];
}

function item(t) {
  const box = el('input'), [title, note] = describe(t);
  box.type = 'checkbox'; box.checked = picked.has(t.id);
  box.onchange = () => { box.checked ? picked.add(t.id) : picked.delete(t.id); total(); };
  return el('label', 'item', box, el('b', '', title), el('span', 'size', 'about ' + n(t.tokens) + ' tokens'), el('small', '', note));
}

function total() {
  const t = view.trims.filter(x => picked.has(x.id)), sum = t.reduce((a, x) => a + x.tokens, 0), start = view.stats.startupTokens;
  $('bar').hidden = !t.length;
  const share = start ? 100 * sum / start : 0;
  $('total').textContent = `${t.length} picked: about ${n(sum)} fewer tokens at the start of each session` + (start ? `, or ${share < 0.1 ? 'under 0.1' : share.toFixed(1)}%` : '');
}

function draw() {
  const s = view.stats, pct = s.share === null ? null : Math.round(100 * s.share);
  $('headline').textContent = !s.tokens ? 'No sessions in these dates' : pct === null ? 'These sessions used a model the app has no price for' : `About ${pct}% of the cost came before any work started`;
  $('split').hidden = pct === null;
  if (pct !== null) { $('before').style.flex = Math.max(pct, 1) + ' 1 0'; $('after').style.flex = Math.max(100 - pct, 1) + ' 1 0'; $('kb').textContent = `Loaded before work: ${pct}%`; $('ka').textContent = `Used while working: ${100 - pct}%`; }
  $('facts').textContent = !s.tokens ? 'Pick a longer time to see more.' : `${many(s.sessions, 'session')}, ${big(s.tokens)} tokens, ${money(s.cost)} at list prices.` + (s.startupTokens ? ` Each session starts with about ${n(s.startupTokens)} tokens.` : '') + (s.unpriced ? ` ${big(s.unpriced)} tokens are left out of the cost, because the app has no price for that model.` : '');
  const sug = view.trims.filter(t => t.group === 'suggested'), own = view.trims.filter(t => t.group === 'yours');
  $('suggested').replaceChildren(...sug.map(item)); $('own').replaceChildren(...own.map(item));
  $('trimnote').textContent = view.missing ? 'This project’s folder isn’t on this computer any more, so there’s nothing to trim.' : sug.length ? 'Tick what you don’t need. Nothing changes until you’ve seen the exact edit.' : own.length ? 'No unused skills or repeated instructions found. You can still cut something yourself.' : 'Nothing to trim here.';
  $('yours').hidden = !own.length; $('loads').hidden = !view.loads.length;
  $('sizes').replaceChildren(el('p', 'soft', 'Claude Code also loads its own instructions, tools, helper agents and plugins, which this app doesn’t list yet.'), ...view.loads.map(l => el('div', 'line', el('span', '', l.name + (l.count ? ` (${l.count})` : '')), el('span', '', 'about ' + n(l.tokens) + ' tokens'))));
  total();
}

async function past() {
  const list = await tot.history();
  $('past').hidden = !list.length;
  $('history').replaceChildren(...list.map(r => {
    const left = el('div', '', el('div', '', r.titles.join('. ')), el('small', 'soft', new Date(r.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) + (r.undone ? ', undone' : `, about ${n(r.tokens)} tokens saved per session`)));
    const row = el('div', 'line', left);
    if (!r.undone) {
      const b = el('button', 'quiet', 'Undo');
      b.onclick = () => run(b, async () => {
        const u = await tot.undo(r.id);
        if (u.blocked.length) { toast(`${u.blocked.join(' and ')} changed after this trim, so the app left it alone. The folder with your original copy is open.`); await tot.openCopies(r.id); } else toast('Undone. Your original files are back.');
        await refresh();
      });
      row.append(el('span', '', b));
    }
    return row;
  }));
}

async function show() {
  view = await tot.project($('project').value, $('days').value);
  picked = new Set([...picked].filter(i => view.trims.some(t => t.id === i)));
  draw();
}

async function refresh() {
  const was = $('project').value, info = await tot.load(), ok = info.projects.length > 0;
  $('main').hidden = !ok; $('blank').hidden = ok; $('project').disabled = $('days').disabled = !ok;
  if (!ok) {
    $('bar').hidden = true;
    $('blankhead').textContent = info.found ? 'No Claude Code sessions yet' : 'Claude Code’s folder isn’t here';
    $('blanktext').textContent = info.found ? 'Run Claude Code on this computer, then press Refresh.' : `The app looked in ${info.dir}. If Claude Code keeps its files somewhere else, choose that folder.`;
    return;
  }
  const names = info.projects.map(p => p.name);
  $('project').replaceChildren(...info.projects.map(p => { const o = el('option', '', names.filter(x => x === p.name).length > 1 ? p.root : p.name); o.value = p.key; o.title = p.root || ''; return o; }));
  if (info.projects.some(p => p.key === was)) $('project').value = was;
  await show(); await past();
}

$('project').onchange = () => { picked.clear(); run(null, show); };
$('days').onchange = () => run(null, show);
$('refresh').onclick = () => run($('refresh'), refresh);
$('choose').onclick = () => run($('choose'), async () => { if (await tot.chooseFolder()) await refresh(); });
$('cancel').onclick = () => $('dialog').close();
$('review').onclick = () => run($('review'), async () => {
  const files = await tot.preview([...picked]);
  if (!files.length) { toast('Those trims overlap, so there’s nothing left to change.'); return; }
  $('dnote').textContent = `This edits ${many(files.length, 'file')}. The app keeps a copy of each one, so you can undo it.`;
  $('diff').replaceChildren(...files.flatMap(f => [el('h3', '', f.path + (f.isNew ? ' (new file)' : '')), ...f.hunks.map(h => {
    const box = el('div', 'hunk');
    if (h.line) box.append(el('div', 'where', 'From line ' + n(h.line)));
    box.append(...h.rows.map(r => el('div', r.t === '-' ? 'cut' : r.t === '+' ? 'add' : '', r.s)));
    return box;
  })]));
  $('dialog').showModal(); $('diff').scrollTop = 0;
});
$('apply').onclick = () => run($('apply'), async () => {
  try { await tot.apply([...picked], $('project').value); picked.clear(); toast('Done. New sessions will use the trimmed files.'); }
  finally { $('dialog').close(); await refresh(); }
});
run(null, refresh);
