// The panel draws every choice itself. A native <select>, a date or colour picker, a file box or a <datalist> opens its choices in a
// separate pop-up window, and in the game under Proton such a pop-up did not work (the team injury list could not be changed, 1.1.0).
// This fails if one is added to the panel's script; tests/browser-logo.mjs checks the drawn panel the same way.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../src/wlf-mod.js', import.meta.url), 'utf8');
// Comments may name these controls (to explain why they are not used); blank them out, keeping the line numbers.
const code = src.replace(/\/\*[\s\S]*?\*\//g, c => c.replace(/[^\n]/g, ' ')).replace(/(^|\s)\/\/.*$/gm, (m, a) => a + ' '.repeat(m.length - a.length));

test('the panel has no native pop-up controls (select, datalist, date/time/colour/file inputs)', () => {
  const found = [];
  const rules = [
    [/h\(\s*['"`](select|option|optgroup|datalist)['"`]/g, 'an element made with h()'],
    [/createElement\(\s*['"`](select|option|optgroup|datalist)['"`]/gi, 'createElement'],
    [/<\s*(select|option|datalist)\b/gi, 'HTML text'],
    [/type\s*:\s*['"`](date|datetime-local|month|week|time|color|file)['"`]/g, 'an input type'],
    [/\.type\s*=\s*['"`](date|datetime-local|month|week|time|color|file)['"`]/g, 'an input type set later'],
    [/type\s*=\s*\\?["'](date|datetime-local|month|week|time|color|file)\\?["']/g, 'an input type in HTML text'],
    [/['"`]list['"`]\s*:/g, 'an input tied to a datalist'],
  ];
  for (const [re, what] of rules) for (const m of code.matchAll(re)) found.push(`${what}: ${m[0]} (line ${code.slice(0, m.index).split('\n').length})`);
  assert.deepEqual(found, []);
});

test('the injury choice is the panel\'s own list: a button and list items, with keyboard handling', () => {
  assert.match(src, /h\('button', \{ id: 'wlfm-ik', type: 'button'/);
  assert.match(src, /h\('ul', \{ id: 'wlfm-ikl'/);
  assert.match(src, /role: 'option'/);
  for (const key of ['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'Home', 'End']) assert.ok(src.includes(`'${key}'`), key);
});

test('the timed refresh waits while a mouse button is down in the panel, the injury list is open, or the focus is in it', () => {
  const line = src.split('\n').find(l => l.includes('setInterval(() => { if (ui.open'));
  assert.ok(line, 'refresh line found');
  for (const part of ['!pressing', '!injuryPick.open', "!doc.activeElement?.closest?.('#wlfm')"]) assert.ok(line.includes(part), part);
});
