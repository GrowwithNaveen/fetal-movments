import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// In-memory PostgreSQL only. No .env files, network clients, hosted DB URLs or
// personal-app imports. The auth shim simulates the identity Supabase supplies.
const migration = await readFile(new URL('../migrations/20261203180000_create_tracker.sql', import.meta.url), 'utf8');
const verification = await readFile(new URL('../verification.sql', import.meta.url), 'utf8');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const SESSION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const IDS = ['10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002', 'f0000000-0000-4000-8000-000000000003'];
let db;

async function bootstrap(database) {
  await database.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    grant usage on schema public, auth to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    alter default privileges grant execute on functions to anon, authenticated;
  `);
}

before(async () => {
  db = new PGlite();
  await bootstrap(db);
  try { await db.exec(migration); }
  catch (error) { throw new Error(`Migration failed: ${error.message} (${error.code})`); }
});
after(async () => { await db?.close(); });
beforeEach(async () => {
  await db.exec('reset role; truncate auth.users cascade;');
  await db.query('insert into auth.users(id) values ($1), ($2)', [A, B]);
});

function snapshot(id = SESSION) {
  const event = (movementId, type, quadrant, recordedAt) => ({ id: movementId, sessionId: id, type, quadrant, recordedAt });
  return {
    version: 1, sessionSaved: false, savedEventIds: [],
    completionRequestedAt: '2026-11-20T09:08:33.000Z',
    session: {
      id, startedAt: '2026-11-20T09:00:00.000Z', completedAt: null,
      intensity: 2, notes: '=literal note with <script>text</script> and 💛',
      events: [event(IDS[0], 'kick', 'center', '2026-11-20T09:01:00.000Z'), event(IDS[1], 'rotation', 'lower_right', '2026-11-20T09:02:00.000Z')],
      undoneEventIds: [IDS[2]],
    },
    pendingUndos: [{ event: event(IDS[2], 'kick', 'upper_left', '2026-11-20T09:03:00.000Z'), undoneAt: '2026-11-20T09:04:00.000Z' }],
  };
}

async function asUser(uid, run, role = 'authenticated') {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid ?? '']);
  await db.exec(`set role ${role}`);
  try { return await run(); }
  finally { await db.exec('reset role'); }
}
async function save(input = snapshot()) {
  const { rows } = await db.query('select public.save_completed_session($1::jsonb) as session', [JSON.stringify(input)]);
  return rows[0].session;
}
async function list() { return (await db.query('select public.list_tracker_sessions() as session')).rows.map(row => row.session); }
async function get(id = SESSION) { return (await db.query('select public.get_tracker_session($1::uuid) as session', [id])).rows[0].session; }
async function remove(id = SESSION) { await db.query('select public.delete_tracker_session($1::uuid)', [id]); }
async function counts() {
  return (await db.query(`select (select count(*)::int from public.sessions) as sessions,
    (select count(*)::int from public.movements) as movements, (select count(*)::int from public.movement_undos) as undos`)).rows[0];
}
const rejects = (run, code, message) => assert.rejects(run, error => error.code === code && (!message || error.message.includes(message)));

test('migration creates three empty RLS tables and restricts all public RPCs', async () => {
  assert.deepEqual(await counts(), { sessions: 0, movements: 0, undos: 0 });
  const rows = (await db.query(`select relname, relrowsecurity from pg_class join pg_namespace n on n.oid = relnamespace
    where n.nspname = 'public' and relkind = 'r' order by relname`)).rows;
  assert.deepEqual(rows.map(row => [row.relname, row.relrowsecurity]), [['movement_undos', true], ['movements', true], ['sessions', true]]);
  for (const fn of ['save_completed_session(jsonb)', 'get_tracker_session(uuid)', 'list_tracker_sessions()', 'delete_tracker_session(uuid)']) {
    const { rows: permissions } = await db.query('select has_function_privilege($1, $2, $3) as allowed', ['anon', `public.${fn}`, 'EXECUTE']);
    assert.equal(permissions[0].allowed, false);
  }
});

test('the dashboard verification script reports configuration without changing records', async () => {
  const result = await db.exec(verification);
  assert.equal(result.length, 4);
  assert.equal(result[0].rows.length, 3);
  assert.equal(result[1].rows.length, 3);
  assert.equal(result[2].rows.length, 4);
  assert.ok(result[2].rows.every(row => !row.anonymous_can_call && row.signed_in_can_call));
  assert.deepEqual(await counts(), { sessions: 0, movements: 0, undos: 0 });
});

test('accepts the current completed Recovery format and acknowledges every accepted/undone record', async () => {
  const input = snapshot();
  const saved = await asUser(A, () => save(input));
  assert.deepEqual(saved, { ...input.session, completedAt: input.completionRequestedAt });
  assert.deepEqual(await counts(), { sessions: 1, movements: 3, undos: 1 });
  assert.deepEqual(await asUser(A, () => get()), saved);
  assert.deepEqual(await asUser(A, list), [saved]);
});

test('zero-movement completion, optional notes and all five belly regions are supported', async () => {
  const empty = snapshot(); empty.session.events = []; empty.session.undoneEventIds = []; empty.pendingUndos = []; delete empty.session.notes;
  assert.equal((await asUser(A, () => save(empty))).notes, '');
  const input = snapshot(OTHER); input.pendingUndos = []; input.session.undoneEventIds = [];
  input.session.events = ['upper_left', 'upper_right', 'lower_left', 'lower_right', 'center'].map((quadrant, index) => ({
    id: `30000000-0000-4000-8000-00000000000${index}`, sessionId: OTHER, type: index % 2 ? 'rotation' : 'kick',
    quadrant, recordedAt: '2026-11-20T09:01:00.000Z',
  }));
  assert.equal((await asUser(A, () => save(input))).events.length, 5);
});

test('same-snapshot retries are idempotent, including reordered movements and acknowledgement fields', async () => {
  const input = snapshot();
  const first = await asUser(A, () => save(input));
  const retry = structuredClone(input); retry.session.events.reverse(); retry.sessionSaved = true; retry.savedEventIds = [IDS[0]];
  retry.session.completedAt = retry.completionRequestedAt;
  assert.deepEqual(await asUser(A, () => save(retry)), first);
  assert.deepEqual(await counts(), { sessions: 1, movements: 3, undos: 1 });
});

const conflictingRetries = {
  notes: x => { x.session.notes = 'changed'; },
  intensity: x => { x.session.intensity = 3; },
  start: x => { x.session.startedAt = '2026-11-20T08:59:00.000Z'; },
  end: x => { x.completionRequestedAt = '2026-11-20T09:09:00.000Z'; },
  movement: x => { x.session.events[0].type = 'rotation'; },
  region: x => { x.session.events[0].quadrant = 'upper_right'; },
  timestamp: x => { x.session.events[0].recordedAt = '2026-11-20T09:01:01.000Z'; },
  missingMovement: x => { x.session.events.pop(); },
  undoTime: x => { x.pendingUndos[0].undoneAt = '2026-11-20T09:04:01.000Z'; },
  missingUndo: x => { x.pendingUndos = []; x.session.undoneEventIds = []; },
};
for (const [name, mutate] of Object.entries(conflictingRetries)) test(`rejects conflicting ${name} on retry and preserves the original`, async () => {
  const input = snapshot(); const first = await asUser(A, () => save(input)); mutate(input);
  await asUser(A, () => rejects(() => save(input), '23505', 'SESSION_CONFLICT'));
  assert.deepEqual(await asUser(A, () => get()), first);
  assert.deepEqual(await counts(), { sessions: 1, movements: 3, undos: 1 });
});

const invalidSnapshots = {
  version: x => { x.version = 2; },
  missingSession: x => { delete x.session; },
  missingCompletion: x => { x.completionRequestedAt = null; },
  missingIntensity: x => { delete x.session.intensity; },
  nullIntensity: x => { x.session.intensity = null; },
  invalidIntensity: x => { x.session.intensity = 4; },
  stringIntensity: x => { x.session.intensity = '2'; },
  invalidNotes: x => { x.session.notes = { text: 'not text' }; },
  oversizedNotes: x => { x.session.notes = 'x'.repeat(2001); },
  invalidId: x => { x.session.id = 'not-a-uuid'; },
  invalidDate: x => { x.session.startedAt = '2026-02-30T09:00:00.000Z'; },
  futureDate: x => { x.completionRequestedAt = '2099-11-20T09:08:33.000Z'; },
  outOfOrder: x => { x.completionRequestedAt = '2026-11-20T08:00:00.000Z'; },
  mismatchedCompletion: x => { x.session.completedAt = '2026-11-20T09:08:34.000Z'; },
  missingEvents: x => { delete x.session.events; },
  nullEvents: x => { x.session.events = null; },
  missingMovementType: x => { delete x.session.events[0].type; },
  invalidMovementType: x => { x.session.events[0].type = 'other'; },
  invalidRegion: x => { x.session.events[0].quadrant = 'outside'; },
  duplicateMovement: x => { x.session.events.push(x.session.events[0]); },
  wrongSession: x => { x.session.events[0].sessionId = OTHER; },
  earlyMovement: x => { x.session.events[0].recordedAt = '2026-11-20T08:00:00.000Z'; },
  lateMovement: x => { x.session.events[0].recordedAt = '2026-11-20T10:00:00.000Z'; },
  nullUndos: x => { x.pendingUndos = null; },
  missingUndoTime: x => { delete x.pendingUndos[0].undoneAt; },
  nullUndoTime: x => { x.pendingUndos[0].undoneAt = null; },
  earlyUndo: x => { x.pendingUndos[0].undoneAt = '2026-11-20T09:02:00.000Z'; },
  lateUndo: x => { x.pendingUndos[0].undoneAt = '2026-11-20T10:00:00.000Z'; },
  duplicateUndo: x => { x.pendingUndos.push(x.pendingUndos[0]); },
  missingRemovedId: x => { x.session.undoneEventIds = []; },
  extraRemovedId: x => { x.session.undoneEventIds.push(OTHER); },
  duplicateRemovedId: x => { x.session.undoneEventIds.push(IDS[2]); },
  acceptedAndUndone: x => { x.session.events.push(x.pendingUndos[0].event); },
};
for (const [name, mutate] of Object.entries(invalidSnapshots)) test(`invalid ${name} leaves no partial session or movements`, async () => {
  const input = snapshot(); mutate(input);
  await asUser(A, () => rejects(() => save(input), '22023'));
  assert.deepEqual(await counts(), { sessions: 0, movements: 0, undos: 0 });
});

test('a database failure after inserts rolls the whole second session back', async () => {
  await asUser(A, () => save());
  const input = snapshot(OTHER);
  input.session.events[0].id = '01000000-0000-4000-8000-000000000001';
  // First insert is new; the second collides with an immutable movement in SESSION.
  await asUser(A, () => rejects(() => save(input), '23505'));
  assert.deepEqual(await counts(), { sessions: 1, movements: 3, undos: 1 });
  assert.equal((await db.query('select count(*)::int as n from public.sessions where id = $1', [OTHER])).rows[0].n, 0);
});

test('two accounts have separate histories and cannot read, overwrite or delete each other', async () => {
  const savedA = await asUser(A, () => save());
  await asUser(B, async () => {
    assert.deepEqual(await list(), []);
    assert.deepEqual(await counts(), { sessions: 0, movements: 0, undos: 0 });
    await rejects(() => get(), 'P0002', 'SESSION_NOT_FOUND');
    await rejects(() => remove(), 'P0002', 'SESSION_NOT_FOUND');
    await rejects(() => save(), '23505', 'SESSION_CONFLICT');
    const own = snapshot(OTHER);
    own.session.events.forEach((event, index) => { event.id = `40000000-0000-4000-8000-00000000000${index}`; });
    own.pendingUndos = []; own.session.undoneEventIds = [];
    const savedB = await save(own);
    assert.deepEqual(await list(), [savedB]);
  });
  assert.deepEqual(await asUser(A, list), [savedA]);
});

test('payload owner fields cannot assign a session to another account', async () => {
  const input = snapshot(); input.user_id = B; input.session.user_id = B;
  input.session.events.forEach(event => { event.user_id = B; });
  await asUser(A, () => save(input));
  assert.deepEqual((await db.query('select distinct user_id from public.sessions union select user_id from public.movements union select user_id from public.movement_undos')).rows, [{ user_id: A }]);
});

test('API roles cannot write tables directly or call private helpers', async () => {
  await asUser(A, () => save());
  await asUser(A, async () => {
    for (const table of ['sessions', 'movements', 'movement_undos']) {
      await rejects(() => db.exec(`delete from public.${table}`), '42501');
      await rejects(() => db.exec(`update public.${table} set user_id = '${B}'`), '42501');
      await rejects(() => db.exec(`insert into public.${table} default values`), '42501');
    }
    await rejects(() => db.query('select movement_private.session_document($1::uuid, $2::uuid)', [SESSION, B]), '42501');
    await rejects(() => db.exec("select movement_private.read_id('\"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa\"'::jsonb)"), '42501');
  });
});

test('anonymous and missing-identity requests cannot read or mutate account data', async () => {
  await asUser(A, () => save());
  await asUser(null, async () => {
    for (const table of ['sessions', 'movements', 'movement_undos']) await rejects(() => db.exec(`select * from public.${table}`), '42501');
    for (const run of [save, list, get, remove]) await rejects(run, '42501');
  }, 'anon');
  await asUser(null, async () => {
    assert.deepEqual(await counts(), { sessions: 0, movements: 0, undos: 0 });
    for (const run of [save, list, get, remove]) await rejects(run, '42501', 'AUTH_REQUIRED');
  });
});

test('soft deletion retains records, hides all related rows, retries safely and prevents resurrection', async () => {
  const input = snapshot(); await asUser(A, () => save(input));
  await asUser(A, async () => {
    await remove();
    assert.deepEqual(await list(), []);
    assert.deepEqual(await counts(), { sessions: 0, movements: 0, undos: 0 });
    await rejects(() => get(), 'P0002');
    await rejects(() => save(input), 'P0001', 'SESSION_DELETED');
  });
  const firstDeletion = (await db.query('select deleted_at from public.sessions')).rows[0].deleted_at;
  await asUser(A, remove);
  assert.deepEqual((await db.query('select deleted_at from public.sessions')).rows[0].deleted_at, firstDeletion);
  assert.deepEqual(await counts(), { sessions: 1, movements: 3, undos: 1 });
});

test('deleting the local fixture account cascades through its data without touching the other account', async () => {
  await asUser(A, () => save());
  await db.query('delete from auth.users where id = $1', [A]);
  assert.deepEqual(await counts(), { sessions: 0, movements: 0, undos: 0 });
  assert.deepEqual((await db.query('select id from auth.users')).rows, [{ id: B }]);
});

test('migration refuses an existing table instead of replacing its data and rolls back setup', async () => {
  const other = new PGlite();
  try {
    await bootstrap(other);
    await other.exec("create table public.sessions (sentinel text); insert into public.sessions values ('preserve existing data');");
    await assert.rejects(() => other.exec(migration), error => error.code === '42P07');
    await other.exec('rollback');
    assert.deepEqual((await other.query('select * from public.sessions')).rows, [{ sentinel: 'preserve existing data' }]);
    assert.equal((await other.query("select to_regnamespace('movement_private') as name")).rows[0].name, null);
  } finally { await other.close(); }
});
