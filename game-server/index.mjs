// Weybig games server: only the game actions, nothing else.
//
//   {action:"game_top"}                                   this week's top 10 (first names + scores only)
//   {action:"game_submit", email, firstName, results, week?, newsOptIn?, website?}
//   {action:"admin_game", adminKey, week?}                owner only: every player of a week
//
// Same actions and answers as the old shared waitlist server, so the website only changes the address it calls.
// This server has its OWN table and reads no other table. It holds no payment keys, no mail keys and no admin
// password:
//   - the owner check asks the admin server (OWNER_CHECK_URL) whether the password is right;
//   - "tell me about Scouter" ticked = a normal public join call to the waitlist server (WAITLIST_URL),
//     exactly what the website's own join form does.
// Both addresses come from the function's settings, never from this file.

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { createHash } from 'node:crypto';

const TABLE = process.env.TABLE || 'weybig-games';
const OWNER_CHECK_URL = process.env.OWNER_CHECK_URL || '';
const WAITLIST_URL = process.env.WAITLIST_URL || '';
export const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const json = (code, body) => ({ statusCode: code, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const cleanName = (s) => String(s || '').replace(/[<>"`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
// Public display name: first word only, capitalised. Email never shown.
function publicName(s) {
  const w = cleanName(s).split(' ')[0].slice(0, 20);
  return w ? w.charAt(0).toUpperCase() + w.slice(1) : '';
}

// ── owner check (same as the waitlist server: we never hold the password) ─────
const ownerOk = new Map(); // sha256(key) -> expiry ms (5 min)
export function _resetCache() { ownerOk.clear(); }
async function isOwner(key) {
  const k = String(key || '').trim();
  if (!k || k.length > 200 || !OWNER_CHECK_URL) return false;
  const h = createHash('sha256').update(k).digest('hex');
  if ((ownerOk.get(h) || 0) > Date.now()) return true;
  try {
    const r = await fetch(OWNER_CHECK_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'dashboard', adminKey: k }),
      signal: AbortSignal.timeout(8000),
    });
    if (r.status !== 200) return false;
    const d = await r.json().catch(() => ({}));
    if (d.status === 'error') return false;
    ownerOk.set(h, Date.now() + 5 * 60 * 1000);
    return true;
  } catch {
    return false; // cannot confirm = refuse
  }
}

async function scanAll(prefix) {
  const items = [];
  let start;
  do {
    const r = await ddb.send(new ScanCommand({ TableName: TABLE, ExclusiveStartKey: start }));
    for (const it of r.Items || []) if (String(it.pk).startsWith(prefix)) items.push(it);
    start = r.LastEvaluatedKey;
  } while (start);
  return items;
}

// ── Weekly Pot Challenge (rules unchanged from 06-Dec-2026) ───────────────────
export const GAME_SHOTS = 10;
export function weekKey(d = new Date()) {
  const ist = new Date(d.getTime() + 330 * 60000); // Monday to Sunday, India time
  const day = (ist.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - day)).toISOString().slice(0, 10);
}
export function gameScore(results) {
  let s = 0, streak = 0;
  for (const r of results) {
    if (r === 'P') { s += 100 + 20 * streak; streak++; }
    else if (r === 'F') { s = Math.max(0, s - 50); streak = 0; }
    else streak = 0;
  }
  return s;
}
async function gameBoard(week) {
  const r = await ddb.send(new GetCommand({ TableName: TABLE, Key: { pk: 'GAMETOP#' + week } }));
  return r.Item?.list || [];
}
const publicBoard = (list) => list.slice(0, 10).map((x) => ({ name: x.name, score: x.score }));

async function gameTop() {
  const week = weekKey();
  return json(200, { status: 'ok', week, top: publicBoard(await gameBoard(week)) });
}

async function joinWaitlist(email, firstName) {
  if (!WAITLIST_URL) return;
  try {
    await fetch(WAITLIST_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'join', product: 'scouter', email, firstName, source: 'game' }),
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) { console.log('game join', e.name); }
}

async function gameSubmit(body) {
  if (String(body.website || '').trim()) return json(200, { status: 'ok' }); // honeypot
  const email = String(body.email || '').trim().toLowerCase();
  const firstName = cleanName(body.firstName);
  if (!EMAIL_RE.test(email) || email.length > 120) return json(400, { status: 'error', message: 'Please enter a valid email address.' });
  if (!firstName) return json(400, { status: 'error', message: 'Please enter your first name.' });
  const results = String(body.results || '');
  if (!new RegExp('^[PMF]{' + GAME_SHOTS + '}$').test(results)) return json(400, { status: 'error', message: 'That game could not be read. Please play again.' });
  const week = weekKey();
  if (body.week && body.week !== week) return json(400, { status: 'error', message: "A new week has started. Play this week's tables to enter." });
  const score = gameScore(results);
  const now = new Date().toISOString();
  const key = { pk: 'GAME#' + week + '#' + email };
  const old = (await ddb.send(new GetCommand({ TableName: TABLE, Key: key }))).Item;
  const best = Math.max(score, old?.score || 0);
  const newBest = best === score && score !== old?.score;
  await ddb.send(new PutCommand({ TableName: TABLE, Item: {
    ...key, week, email, firstName, score: best, bestResults: best === score ? results : old.bestResults,
    lastScore: score, plays: (old?.plays || 0) + 1, createdAt: old?.createdAt || now, lastAt: now,
    bestAt: newBest ? now : (old?.bestAt || now),
    newsOptIn: !!body.newsOptIn || !!old?.newsOptIn,
  } }));
  let list = (await gameBoard(week)).filter((x) => x.email !== email);
  list.push({ email, name: publicName(firstName), score: best, at: newBest ? now : (old?.bestAt || now) });
  list.sort((a, b) => b.score - a.score || String(a.at).localeCompare(String(b.at)));
  list = list.slice(0, 50);
  await ddb.send(new PutCommand({ TableName: TABLE, Item: { pk: 'GAMETOP#' + week, list } }));
  if (body.newsOptIn) await joinWaitlist(email, firstName);
  const rank = list.findIndex((x) => x.email === email) + 1;
  return json(200, { status: 'ok', week, score, best, rank: rank || null, top: publicBoard(list) });
}

async function adminGame(body) {
  const week = /^\d{4}-\d{2}-\d{2}$/.test(String(body.week || '')) ? body.week : weekKey();
  const items = await scanAll('GAME#' + week + '#');
  items.sort((a, b) => b.score - a.score || String(a.bestAt).localeCompare(String(b.bestAt)));
  return json(200, { status: 'ok', week, players: items.map((i) => ({
    firstName: i.firstName, email: i.email, score: i.score, plays: i.plays, bestAt: i.bestAt, lastAt: i.lastAt, newsOptIn: !!i.newsOptIn,
  })) });
}

// ── router ───────────────────────────────────────────────────────────────────
export const handler = async (event) => {
  const method = event.requestContext?.http?.method || 'POST';
  if (method === 'OPTIONS') return { statusCode: 204 };
  let body = {};
  try {
    body = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString() : (event.body || '{}'));
  } catch {
    return json(400, { status: 'error', message: 'Bad request.' });
  }
  try {
    switch (body.action) {
      case 'game_top': return await gameTop();
      case 'game_submit': return await gameSubmit(body);
      case 'admin_game':
        if (!(await isOwner(body.adminKey))) return json(401, { status: 'error', message: 'Wrong password. Use the same admin password as weybig.com/admin.' });
        return await adminGame(body);
      default: return json(400, { status: 'error', message: 'Unknown action.' });
    }
  } catch (e) {
    console.log('error', e.name, e.message);
    return json(500, { status: 'error', message: 'Something went wrong. Please try again.' });
  }
};
