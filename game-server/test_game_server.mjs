// Run: node --import ./register_stub.mjs test_game_server.mjs   (no AWS, no network)
import assert from 'node:assert/strict';
import { TABLE } from './test_aws_stub.mjs';

const calls = [];
globalThis.fetch = async (url, opts) => {
  const b = JSON.parse(opts.body);
  calls.push({ url, b });
  if (url === 'https://owner.test/') return { status: 200, json: async () => (b.adminKey === 'right' ? { status: 'ok' } : { status: 'error' }) };
  return { status: 200, json: async () => ({ status: 'ok' }) };
};
process.env.OWNER_CHECK_URL = 'https://owner.test/';
process.env.WAITLIST_URL = 'https://waitlist.test/';
const { handler, gameScore, weekKey } = await import('./index.mjs');
const call = async (body) => { const r = await handler({ body: JSON.stringify(body) }); return { code: r.statusCode, ...JSON.parse(r.body) }; };

// scoring unchanged
assert.equal(gameScore('PPPMMMMMMM'), 100 + 120 + 140);
assert.equal(gameScore('FPMMMMMMMM'), 100);
assert.equal(weekKey(new Date('2026-12-27T10:00:00Z')), '2026-12-21'); // Sunday belongs to the week that began Monday 21-Dec

// empty board
let r = await call({ action: 'game_top' });
assert.equal(r.status, 'ok'); assert.deepEqual(r.top, []);

// bad inputs
assert.equal((await call({ action: 'game_submit', email: 'x', firstName: 'A', results: 'PPPPPPPPPP' })).code, 400);
assert.equal((await call({ action: 'game_submit', email: 'a@b.co', firstName: 'A', results: 'PPP' })).code, 400);
assert.equal((await call({ action: 'nope' })).code, 400);

// submit: best score kept, public board shows first name + score only
r = await call({ action: 'game_submit', email: 'Ann@Example.com', firstName: 'ann lee', results: 'PPMMMMMMMM' });
assert.equal(r.score, 220); assert.equal(r.rank, 1);
r = await call({ action: 'game_submit', email: 'ann@example.com', firstName: 'Ann', results: 'PMMMMMMMMM' });
assert.equal(r.score, 100); assert.equal(r.best, 220);
assert.deepEqual(r.top, [{ name: 'Ann', score: 220 }]);
assert.ok(!JSON.stringify(r).includes('example.com'), 'no email in public answers');

// opt-in = one public join call to the waitlist server, nothing else
calls.length = 0;
await call({ action: 'game_submit', email: 'bob@example.com', firstName: 'Bob', results: 'PPPMMMMMMM', newsOptIn: true });
assert.deepEqual(calls.map((c) => [c.url, c.b.action, c.b.product, c.b.source]), [['https://waitlist.test/', 'join', 'scouter', 'game']]);

// honeypot does nothing
const before = TABLE.size;
await call({ action: 'game_submit', email: 'bot@example.com', firstName: 'Bot', results: 'PPPPPPPPPP', website: 'x' });
assert.equal(TABLE.size, before);

// owner list needs the admin password
assert.equal((await call({ action: 'admin_game', adminKey: 'wrong' })).code, 401);
assert.equal((await call({ action: 'admin_game' })).code, 401);
r = await call({ action: 'admin_game', adminKey: 'right' });
assert.deepEqual(r.players.map((p) => [p.email, p.score, p.plays]), [['bob@example.com', 360, 1], ['ann@example.com', 220, 2]]);

// only game rows ever written
assert.ok([...TABLE.keys()].every((k) => k.startsWith('GAME#') || k.startsWith('GAMETOP#')));
console.log('game server: all tests passed');
