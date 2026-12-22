'use strict';
// Builds a throwaway home folder with one project, for the tests and the app check.
const fs = require('fs'), path = require('path'), os = require('os');
const put = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const RULE = 'Never commit straight to the main branch, open a pull request instead.';

function build(base = fs.mkdtempSync(path.join(os.tmpdir(), 'tot-'))) {
  const claude = path.join(base, 'home', '.claude'), root = path.join(base, 'recipe-box');
  fs.mkdirSync(path.join(root, '.git'), { recursive: true });
  put(path.join(root, 'CLAUDE.md'), ['# Recipe Box', '', '## Working rules', '', '- ' + RULE, '- Run the tests before you say that something is finished.', '', '## Release history', '', 'Version 1 shipped in March with search, tags and a shopping list for each week.', '', '```', '- ' + RULE, '```', '', '## Reminders', '', '- ' + RULE, '- Keep replies short and lead with the answer to the question.', ''].join('\r\n'));
  put(path.join(root, 'CLAUDE.local.md'), '- Run the tests before you say that something is finished.\n');
  const skill = (dir, name, d, extra = '') => put(path.join(dir, 'skills', name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${d}\n${extra}---\nBody\n`);
  skill(path.join(root, '.claude'), 'import-recipes', 'Imports recipes from a web page into the right format, with units converted.');
  skill(claude, 'write-changelog', 'Writes a changelog entry from the commits since the last release.');
  skill(claude, 'draw-diagram', 'Draws a diagram of how the parts of a project fit together, as an SVG file.');
  skill(claude, 'deploy', 'Deploys the site.', 'disable-model-invocation: true\n');
  put(path.join(claude, 'settings.json'), '{\n    "model": "opus"\n}\n');
  const now = Date.now();
  for (let s = 0; s < 6; s++) {
    const t0 = now - s * 2 * 864e5, rows = [{ type: 'user', cwd: root, timestamp: new Date(t0).toISOString(), message: { role: 'user', content: s ? 'hi' : '<command-name>/write-changelog</command-name>' } }];
    for (let i = 0; i < 4; i++) {
      const usage = { input_tokens: 10, cache_read_input_tokens: i ? 40000 + i * 1000 : 0, cache_creation_input_tokens: i ? 1000 : 40000, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: i ? 1000 : 40000 }, output_tokens: 300 };
      const row = { type: 'assistant', cwd: root, timestamp: new Date(t0 + i * 1000).toISOString(), message: { id: `m${s}-${i}`, model: 'claude-opus-5-6', usage, content: [{ type: 'text', text: 'ok' }] } };
      rows.push(row, row);
    }
    put(path.join(claude, 'projects', 'recipe-box', `s${s}.jsonl`), rows.map(r => JSON.stringify(r)).join('\n') + '\nnot json\n');
  }
  // A resumed session repeats its first steps in a new file.
  const old = fs.readFileSync(path.join(claude, 'projects', 'recipe-box', 's5.jsonl'), 'utf8');
  put(path.join(claude, 'projects', 'recipe-box', 'z-resumed.jsonl'), old);
  return { base, claude, root, history: path.join(base, 'history') };
}
module.exports = { build, RULE };
if (require.main === module) console.log(JSON.stringify(build(process.argv[2])));
