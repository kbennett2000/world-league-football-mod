// Bulk edit teams (FINDINGS 14): the sheet out and back in, the checks before anything changes, the editor actions, and undo.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';

globalThis.__WLF_MOD_TEST__ = true;
const M = await import('../src/wlf-mod.js');

// Pictures and ZIPs made here (made-up crests: plain coloured squares).
const crc = b => zlib.crc32(b) >>> 0;
const chunk = (type, data) => { const t = Buffer.from(type), len = Buffer.alloc(4), c = Buffer.alloc(4); len.writeUInt32BE(data.length); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); };
export function png(side = 8, rgba = [200, 30, 30, 255]) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(side, 0); ihdr.writeUInt32BE(side, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((side * 4 + 1) * side);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) raw.set(rgba, y * (side * 4 + 1) + 1 + x * 4);
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
export function zip(files) {
  const locals = [], centrals = []; let off = 0;
  for (const { name, bytes, store } of files) {
    const data = Buffer.from(bytes), packed = store ? data : zlib.deflateRawSync(data), n = Buffer.from(name), method = store ? 0 : 8;
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(0x800, 6); l.writeUInt16LE(method, 8);
    l.writeUInt32LE(crc(data), 14); l.writeUInt32LE(packed.length, 18); l.writeUInt32LE(data.length, 22); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x800, 8); c.writeUInt16LE(method, 10);
    c.writeUInt32LE(crc(data), 16); c.writeUInt32LE(packed.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
    locals.push(l, n, packed); centrals.push(c, n); off += 30 + n.length + packed.length;
  }
  const cd = Buffer.concat(centrals), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, e]));
}

// A made-up world and a store whose club actions check and write as the game's do (the real ones run in the career test).
function world() {
  const team = (id, name, extra = {}) => ({ id, name, shortName: name.slice(0, 3).toUpperCase(), primaryColor: '#112233', secondaryColor: '#FFFFFF', city: 'Northport',
    stadiumName: `${name} Park`, stadiumCapacity: 20000, reputation: 50, passion: 60, fanPassion: 60, ultras: 1, budget: 1e6, owner: { yearly: 0, season: 0, total: 0 },
    facilities: { levels: { TRAINING: 2, COACHING: 2, MEDICAL: 2, SCOUTING: 2, ACADEMY: 2 } }, rivals: [], leagueId: 'nat_x', country: 'XLD', ...extra });
  return { careerSeed: 11, userTeamId: 'c_a', calendarDate: '2030-09-01', leagues: [{ id: 'nat_x', name: 'X League' }, { id: 'nat_y', name: 'Y League' }],
    teams: [team('c_a', 'Harbour Town'), team('c_b', 'Millbrook, United', { rivals: ['c_a'] }), team('c_c', 'Oak "Vale"'), team('c_d', 'Riverside', { leagueId: 'nat_y', country: 'YLD', logo: 'data:image/png;base64,AAAA' })] };
}
function editorStore(state) {
  const S = { state, notifyMuted: false, notices: 0, calls: [], liveOn: false, liveScreenHeld: false, placeholder: false, saveBlocked: false,
    currentDate() { return this.state.calendarDate; }, notify() { if (!this.notifyMuted) this.notices++; }, liveEditStatus() { return { block: this.state.pendingMatch ? 'ledit.block.match' : null, mark: this.state.liveEdits }; },
    liveEdit(a) {
      this.calls.push(a);
      if (this.state.pendingMatch) return { success: false, key: 'ledit.block.match' };
      const t = this.state.teams.find(x => x.id === a.id); if (!t) return { success: false, key: 'ledit.error.notFound' };
      const done = () => { (this.state.liveEdits ??= { count: 0 }).count++; this.notify(); return { success: true }; };
      switch (a.kind) {
        case 'club.identity': for (const k of ['name', 'shortName', 'primaryColor', 'secondaryColor', 'stadiumName', 'stadiumCapacity']) if (a[k] !== undefined) t[k] = a[k];
          if (a.city !== undefined) { if (a.city) t.city = a.city; else delete t.city; } return done();
        case 'club.standing': if (a.reputation !== undefined) t.reputation = a.reputation; if (a.passion !== undefined) t.passion = t.fanPassion = a.passion; if (a.ultras !== undefined) t.ultras = a.ultras; return done();
        case 'club.cash': if (a.amount === Math.round(t.budget)) return { success: false, key: 'ledit.club.error.nothing' }; t.budget = a.amount; return done();
        case 'club.owner': t.owner.yearly = a.yearly; return done();
        case 'club.facilities': Object.assign(t.facilities.levels, a.levels); return done();
        case 'club.rivals': t.rivals = [...a.rivals]; return done();
        case 'club.logo': if (a.logo === null) { if (t.logo === undefined) return { success: false, key: 'ledit.club.error.nothing' }; delete t.logo; return done(); }
          if (!M.logoAccepted(a.logo)) return { success: false, key: 'ledit.error.value' }; t.logo = a.logo; return done();
        default: return { success: false, key: 'unknown' };
      }
    } };
  return S;
}
const fields = t => JSON.stringify(t);

test('the sheet: one row per club with its id, name and every value the editor can change; LibreOffice and Excel read it back', () => {
  const s = world();
  const text = M.sheetText(s);
  assert.ok(text.startsWith('\ufeffClub id,Current name,Name,Short name (badge letters),Primary colour,'), 'byte order mark and headings');
  assert.ok(text.includes('\r\n'));
  const rows = M.parseCsv(text);
  assert.equal(rows.length, 5);
  assert.deepEqual(rows[0], M.BULK_COLUMNS.map(([, h]) => h));
  assert.deepEqual(rows[2].slice(0, 3), ['c_b', 'Millbrook, United', 'Millbrook, United'], 'a comma in a name is quoted');
  assert.deepEqual(rows[3].slice(1, 2), ['Oak "Vale"'], 'quotes too');
  assert.equal(rows[2][M.BULK_COLUMNS.findIndex(([k]) => k === 'rivals')], 'c_a');
  // A league, a country.
  assert.equal(M.parseCsv(M.sheetText(s, { kind: 'league', id: 'nat_y' })).length, 2);
  assert.equal(M.parseCsv(M.sheetText(s, { kind: 'country', id: 'XLD' })).length, 4);
  assert.deepEqual(M.bulkScopes(s, 'y league', id => ({ nat_y: 'Y League' })[id]).map(x => x.id), ['nat_y']);
  assert.deepEqual(M.bulkScopes(s, 'yld').map(x => `${x.kind}:${x.id}:${x.count}`), ['country:YLD:1']);
  // Saved again by a spreadsheet in a country that uses semicolons, with LF line ends and no byte order mark.
  const semi = 'Club id;Current name;Name\nc_a;Harbour Town;"Harbour; City"\n';
  assert.deepEqual(M.parseCsv(semi), [['Club id', 'Current name', 'Name'], ['c_a', 'Harbour Town', 'Harbour; City']]);
  assert.deepEqual(M.parseCsv('a\tb\r\n1\t2'), [['a', 'b'], ['1', '2']]);
});

test('numbers as spreadsheets write them', () => {
  assert.equal(M.sheetNumber('25000'), 25000);
  assert.equal(M.sheetNumber('25,000'), 25000);
  assert.equal(M.sheetNumber('25 000'), 25000);
  assert.equal(M.sheetNumber('2E+09'), 2e9);
  assert.equal(M.sheetNumber('1.5'), null);
  assert.equal(M.sheetNumber('abc'), null);
});

test('the plan: only what changed, empty cells change nothing, and rows it can\'t use are skipped whole and said why', () => {
  const s = world();
  const rows = M.parseCsv(M.sheetText(s));
  const at = k => M.BULK_COLUMNS.findIndex(([key]) => key === k);
  rows[1][at('name')] = 'Harbour City'; rows[1][at('primaryColor')] = '00aa11'; rows[1][at('reputation')] = '80'; rows[1][at('money')] = '5,000,000';
  rows[1][at('facilityTraining')] = '5'; rows[1][at('rivals')] = 'c_b c_c'; rows[1][at('logo')] = 'Harbour.PNG'; rows[1][at('city')] = '';
  rows[2][at('name')] = 'M'.repeat(51);
  rows[3][at('logo')] = 'oak.png';
  rows[4][at('shortName')] = 'RVS'; rows[4][at('stadiumName')] = '';
  rows.push(['c_zz', 'Nowhere', 'Nowhere FC'], ['c_a', 'Harbour Town', 'Again'], ['', 'x', 'y']);
  const pictures = new Map([['harbour.png', { logo: 'data:image/png;base64,QUJD' }]]);
  const plan = M.bulkPlan(s, rows, pictures);
  assert.deepEqual(plan.changes.map(c => [c.id, c.what.join(',')]), [['c_a', 'name,primary colour,city,reputation,money,training,rivals,logo'], ['c_d', 'short name']]);
  assert.deepEqual(plan.changes[0].edits, { identity: { name: 'Harbour City', primaryColor: '#00AA11', city: '' }, standing: { reputation: 80 }, cash: 5e6,
    facilities: { levels: { TRAINING: 5 } }, rivals: ['c_b', 'c_c'], logo: 'data:image/png;base64,QUJD' });
  assert.deepEqual(plan.problems, [
    'Row 3 (c_b), Millbrook, United: name too long (51 letters; 2-50).',
    'Row 4 (c_c), Oak "Vale": picture missing (oak.png).',
    'Row 6 (c_zz): unknown club.',
    'Row 7 (c_a): Harbour Town is already in row 2; this row is skipped.',
    'Row 8: no club id.',
  ]);
  assert.match(M.planSummary(plan), /^2 clubs will change:\n {2}Harbour Town: name, primary colour, city, reputation, money, training, rivals, logo\n {2}Riverside: short name\n5 rows can't be used and will be skipped:\n {2}Row 3/);
  // Bad values of each kind.
  const bad = M.parseCsv(M.sheetText(s)).slice(0, 2);
  bad[1][at('primaryColor')] = 'red'; bad[1][at('stadiumCapacity')] = '500'; bad[1][at('shortName')] = 'A B'; bad[1][at('rivals')] = 'c_a c_nope'; bad[1][at('ultras')] = '9';
  assert.deepEqual(M.bulkPlan(s, bad).problems, ['Row 2 (c_a), Harbour Town: short name can\'t have spaces; primary colour "red" is not a colour like #1A2B3C; stadium capacity "500" must be a whole number from 1000 to 105000; ultras "9" must be a whole number from 0 to 5; rivals: the club itself, unknown club c_nope.']);
  assert.match(M.bulkPlan(s, [['Name'], ['x']]).problems[0], /no "Club id" column/);
  // A picture that could not be used.
  const p2 = M.parseCsv(M.sheetText(s)).slice(0, 2); p2[1][at('logo')] = 'x.png';
  assert.deepEqual(M.bulkPlan(s, p2, new Map([['x.png', { error: 'not a PNG, JPEG or WebP picture' }]])).problems, ['Row 2 (c_a), Harbour Town: picture x.png: not a PNG, JPEG or WebP picture.']);
});

test('apply: through the editor\'s club actions, refreshed once; undo puts names, details and logos back; renaming twice works by id', async () => {
  const s = world(), S = editorStore(s), undo = M.memoryUndoDb();
  const before = s.teams.map(fields);
  const rows = M.parseCsv(M.sheetText(s));
  const at = k => M.BULK_COLUMNS.findIndex(([key]) => key === k);
  rows[1][at('name')] = 'Harbour City'; rows[1][at('logo')] = 'h.png'; rows[1][at('passion')] = '90'; rows[1][at('ownerYearly')] = '1000000';
  rows[4][at('logo')] = 'h.png'; rows[4][at('stadiumCapacity')] = '30000'; rows[4][at('facilityAcademy')] = '4';
  const logo = (await M.prepareLogo(png())).logo;
  const plan = M.bulkPlan(s, rows, new Map([['h.png', { logo }]]));
  const lines = [], info = console.info; console.info = t => lines.push(t);
  let r; try { r = await M.applyBulk(S, plan, undo); } finally { console.info = info; }
  assert.equal(r.ok, true);
  assert.equal(r.lines[0], 'Bulk edit: 2 clubs changed.');
  assert.deepEqual(lines, ['[wlf-mod] bulk edit: 2 clubs changed']);
  assert.equal(S.notices, 1, 'screens refreshed once');
  assert.deepEqual([s.teams[0].name, s.teams[0].passion, s.teams[0].owner.yearly, s.teams[0].logo === logo, s.teams[3].stadiumCapacity, s.teams[3].facilities.levels.ACADEMY, s.teams[3].logo === logo],
    ['Harbour City', 90, 1e6, true, 30000, 4, true]);
  assert.ok(s.liveEdits.count > 0, 'the career is marked as edited, as by any editor change');
  // Renamed again from a new sheet: the club is found by its id.
  const again = M.parseCsv(M.sheetText(s)); again[1][at('name')] = 'Harbour Rovers';
  await M.applyBulk(S, M.bulkPlan(s, again), M.memoryUndoDb());
  assert.equal(s.teams[0].name, 'Harbour Rovers');
  // Undo (of the first edit, kept in its own store): back as before, logos too (one had none, one had its own).
  r = await M.undoBulk(S, undo);
  assert.equal(r.lines[0], 'Undo: 2 clubs put back as they were.');
  assert.deepEqual(s.teams.map(fields), before);
  assert.equal((await M.undoBulk(S, undo)).lines[0], 'There is no bulk edit to undo in this career.');
});

test('nothing during a match, nothing for another career\'s undo', async () => {
  const s = world(), S = editorStore(s), undo = M.memoryUndoDb();
  const rows = M.parseCsv(M.sheetText(s)); rows[1][2] = 'Harbour City';
  s.pendingMatch = { fixtureId: 'f' };
  const r = await M.applyBulk(S, M.bulkPlan(s, rows), undo);
  assert.equal(r.ok, false); assert.match(r.lines[0], /match/i); assert.equal(S.calls.length, 0); assert.equal(await undo.get(), null);
  delete s.pendingMatch;
  await M.applyBulk(S, M.bulkPlan(s, rows), undo);
  S.state = { ...world(), careerSeed: 99 };
  assert.equal((await M.undoBulk(S, undo)).lines[0], 'There is no bulk edit to undo in this career.');
});

test('pictures: PNG and WebP up to 200 KB go in as they are; JPEG or bigger ones are made square and small by the canvas, keeping transparency', async () => {
  const small = png(8);
  assert.equal(M.pictureType(small), 'image/png');
  assert.deepEqual(await M.prepareLogo(small), { logo: `data:image/png;base64,${Buffer.from(small).toString('base64')}` });
  assert.ok(M.logoAccepted((await M.prepareLogo(small)).logo));
  assert.deepEqual(await M.prepareLogo(new Uint8Array([1, 2, 3, 4])), { error: 'not a PNG, JPEG or WebP picture' });
  // A JPEG and a big PNG: through the canvas (a stand-in here: the real one is the browser's).
  const webp = side => { const b = new Uint8Array(side * 100); b.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]); return b; };
  const asked = [];
  const canvas = { async decode(bytes, mime) { return { width: 2000, height: 1000, mime }; }, async encode(img, side, mime, q) { asked.push(`${side}:${mime}:${q ?? ''}`); return mime === 'image/webp' ? webp(q > 0.7 ? 3000 : side) : null; } };
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const r = await M.prepareLogo(jpeg, canvas);
  assert.match(r.logo, /^data:image\/webp;base64,/);
  assert.deepEqual(asked, ['512:image/webp:0.9', '512:image/webp:0.82', '512:image/webp:0.72', '512:image/webp:0.6']);
  const big = new Uint8Array(300 * 1024); big.set(png(8).subarray(0, 8));
  assert.match((await M.prepareLogo(big, canvas)).logo, /^data:image\/webp/);
  const never = { async decode() { return {}; }, async encode() { return new Uint8Array(300 * 1024); } };
  assert.deepEqual(await M.prepareLogo(jpeg, never), { error: 'could not be made small enough' });
  assert.match((await M.prepareLogo(jpeg, { async decode() { throw new Error('broken file'); } })).error, /could not be read \(broken file\)/);
});

test('the loaded file: a sheet alone, or a ZIP with the sheet and its pictures (folders and system files left out)', async () => {
  const s = world();
  const sheet = new TextEncoder().encode(M.sheetText(s).replace('Harbour Town,Harbour Town', 'Harbour Town,Harbour City').replace(/(c_a,[^\r]*,)(\r\n)/, '$1h.png$2'));
  const z = zip([{ name: 'clubs/sheet.csv', bytes: sheet }, { name: 'clubs/h.png', bytes: png(), store: true }, { name: 'clubs/', bytes: [] }, { name: '__MACOSX/clubs/._h.png', bytes: [1] }]);
  const files = await M.readZip(z);
  assert.deepEqual(files.map(f => f.name), ['sheet.csv', 'h.png']);
  const r = await M.readBulkFile({ name: 'clubs.zip', bytes: z });
  assert.equal(r.sheet, 'sheet.csv');
  assert.deepEqual([...r.pictures.keys()], ['h.png']);
  const plan = M.bulkPlan(s, r.rows, r.pictures);
  assert.deepEqual(plan.changes.map(c => c.what.join(',')), ['name,logo']);
  const csv = await M.readBulkFile({ name: 'clubs.csv', bytes: sheet });
  assert.match(M.bulkPlan(s, csv.rows, csv.pictures).problems[0], /picture missing \(h\.png\)/);
  assert.match((await M.readBulkFile({ name: 'x.zip', bytes: zip([{ name: 'a.png', bytes: png() }]) })).error, /no sheet/);
  assert.match((await M.readBulkFile({ name: 'x.zip', bytes: new Uint8Array([0x50, 0x4b, 3, 4]) })).error, /not a ZIP|damaged/);
});

test('files: only the game\'s own file bridge (its save and open dialogs); without it, nothing', async () => {
  const asked = [];
  const win = { wlfFiles: { keep: async (n, b) => { asked.push(['keep', n, b.length]); return true; }, pick: async e => { asked.push(['pick', e]); return { name: 'a.csv', bytes: new Uint8Array([65]) }; } } };
  const f = M.filesBridge(win);
  assert.equal(await f.keep('clubs.csv', new Uint8Array(3)), true);
  assert.deepEqual(await f.pick(['csv', '.zip']), { name: 'a.csv', bytes: new Uint8Array([65]) });
  assert.deepEqual(asked, [['keep', 'clubs.csv', 3], ['pick', ['csv', 'zip']]]);
  assert.equal(M.filesBridge({}), null);
  assert.equal(M.filesBridge({ wlfFiles: { pick() {} } }), null);
});
