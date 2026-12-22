'use strict';
// List prices in US dollars per million tokens, from
// https://platform.claude.com/docs/en/about-claude/pricing (read 2026-12-22).
// read = price of a cache hit as a multiple of the input price.
const P = (input, output, read = 0.1) => ({ input, output, read });
const PRICES = {
  'fable-5-2': P(8, 40, 0.025), 'mythos-5-2': P(8, 40, 0.025),
  'fable-5-1': P(10, 50, 0.025), 'mythos-5-1': P(10, 50, 0.025),
  'fable-5': P(10, 50), 'mythos-5': P(10, 50),
  'opus-5-6': P(4, 20, 0.05), 'opus-5-5': P(4, 20, 0.05), 'opus-5': P(5, 25),
  'opus-4-8': P(5, 25), 'opus-4-7': P(5, 25), 'opus-4-6': P(5, 25), 'opus-4-5': P(5, 25),
  'opus-4-1': P(15, 75), 'opus-4': P(15, 75),
  'sonnet-5-6': P(2, 10, 0.05), 'sonnet-5-5': P(2, 10, 0.05), 'sonnet-5': P(2, 10),
  'sonnet-4-6': P(3, 15), 'sonnet-4-5': P(3, 15), 'sonnet-4': P(3, 15),
  'haiku-5-5': P(0.1, 0.5), 'haiku-4-5': P(1, 5),
};
const WRITE_5M = 1.25, WRITE_1H = 2;

function priceFor(model) {
  const m = /(fable|mythos|opus|sonnet|haiku)-(\d+)(?:-(\d{1,2})(?!\d))?/.exec(model || '');
  return m ? PRICES[m[1] + '-' + m[2] + (m[3] ? '-' + m[3] : '')] || null : null;
}

// Cost of one step, split into the part that was there before any work started
// and the rest. Returns null for a model that is not in the table.
function stepCost(step, startupTokens) {
  const p = priceFor(step.model);
  if (!p) return null;
  const context = step.input + step.read + step.write5m + step.write1h;
  let unit = p.input / 1e6;
  if (/haiku-5-5/.test(step.model) && context > 100000) unit *= 5;
  if (step.fast) unit *= 2;
  const written = step.write5m + step.write1h;
  const total = unit * (step.input + step.read * p.read + step.write5m * WRITE_5M + step.write1h * WRITE_1H + step.output * (p.output / p.input));
  // Startup content sits at the front of the context, so it is the part served
  // from the cache first, then the part written to the cache, then plain input.
  let left = Math.min(startupTokens, context);
  const fromRead = Math.min(left, step.read); left -= fromRead;
  const fromWrite = Math.min(left, written); left -= fromWrite;
  const writeRate = written ? (step.write5m * WRITE_5M + step.write1h * WRITE_1H) / written : 0;
  return { total, startup: unit * (fromRead * p.read + fromWrite * writeRate + left) };
}

module.exports = { priceFor, stepCost };
