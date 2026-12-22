'use strict';
// Applies planned changes and puts them back. Every change keeps an exact copy
// of the original file, written before the file itself is touched.
const fs = require('fs'), path = require('path');
const { sha } = require('./trims');

const readFile = f => {
  let buf; try { buf = fs.readFileSync(f); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  const text = buf.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(buf)) throw new Error(path.basename(f) + ' isn’t saved as UTF-8 text, so the app won’t edit it.');
  return text;
};

function writeFile(f, text) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  let mode; try { mode = fs.statSync(f).mode; } catch { /* new file */ }
  const tmp = f + '.tot-' + process.pid + '.tmp';
  try {
    fs.writeFileSync(tmp, text, mode === undefined ? {} : { mode });
    fs.renameSync(tmp, f);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* never created */ }
    // Windows refuses the rename while another program has the file open.
    if (!['EPERM', 'EACCES', 'EBUSY'].includes(e.code)) throw e;
    fs.writeFileSync(f, text);
  }
}

class History {
  constructor(dir) { this.dir = dir; }
  recordPath(id) { return path.join(this.dir, id, 'record.json'); }
  save(r) { writeFile(this.recordPath(r.id), JSON.stringify(r, null, 2)); }

  list() {
    let ids; try { ids = fs.readdirSync(this.dir); } catch { return []; }
    return ids.map(i => { try { return JSON.parse(fs.readFileSync(this.recordPath(i), 'utf8')); } catch { return null; } }).filter(Boolean).sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
  }

  apply(changes, info) {
    if (!changes.length) throw new Error('Nothing to change.');
    for (const c of changes) if (readFile(c.path) !== c.before) throw Object.assign(new Error(path.basename(c.path) + ' has changed since you reviewed it. Refresh, then pick again.'), { code: 'stale' });
    const at = new Date().toISOString();
    let id = at.replace(/[:.]/g, '-'); for (let n = 2; fs.existsSync(path.join(this.dir, id)); n++) id = at.replace(/[:.]/g, '-') + '-' + n;
    const rec = { id, at, ...info, undone: null, files: changes.map((c, i) => ({ path: c.path, copy: c.before === null ? null : i + '-' + path.basename(c.path), after: sha(c.after), keys: c.keys || null, restored: false })) };
    fs.mkdirSync(path.join(this.dir, id), { recursive: true });
    changes.forEach((c, i) => { if (c.before !== null) fs.writeFileSync(path.join(this.dir, id, rec.files[i].copy), c.before); });
    this.save(rec);
    const done = [];
    try { for (const c of changes) { writeFile(c.path, c.after); done.push(c); } }
    catch (e) {
      for (const c of done) { if (c.before === null) fs.unlinkSync(c.path); else writeFile(c.path, c.before); }
      fs.rmSync(path.join(this.dir, id), { recursive: true, force: true });
      throw e;
    }
    return rec;
  }

  // Restores each file that still holds what the app wrote. A settings file that
  // was edited since then only has the app's own entries taken back out.
  undo(id) {
    const rec = this.list().find(r => r.id === id);
    if (!rec || rec.undone) throw new Error('That change can’t be undone, because it’s already been put back or its record is missing.');
    const blocked = [];
    for (const f of rec.files) {
      if (f.restored) continue;
      const now = readFile(f.path);
      if (now !== null && sha(now) === f.after) {
        if (f.copy === null) fs.unlinkSync(f.path);
        else writeFile(f.path, fs.readFileSync(path.join(this.dir, id, f.copy), 'utf8'));
      } else if (f.keys && now !== null) {
        let json; try { json = JSON.parse(now.replace(/^\uFEFF/, '')); } catch { blocked.push(f.path); continue; }
        for (const k of f.keys) { const m = json[k.key]; if (!m || m[k.name] !== k.now) continue; if (k.was === null) delete m[k.name]; else m[k.name] = k.was; }
        const key = f.keys[0].key; if (json[key] && !Object.keys(json[key]).length) delete json[key];
        const indent = (/^\{\r?\n([ \t]+)/.exec(now) || [, '  '])[1], eol = now.includes('\r\n') ? '\r\n' : '\n';
        writeFile(f.path, JSON.stringify(json, null, indent).replace(/\n/g, eol) + eol);
      } else if (f.keys) { /* settings file is gone, so there is nothing left to take out */ }
      else { blocked.push(f.path); continue; }
      f.restored = true;
    }
    if (!blocked.length) rec.undone = new Date().toISOString();
    this.save(rec);
    return { record: rec, blocked, folder: path.join(this.dir, id) };
  }
}

module.exports = { History, readFile };
