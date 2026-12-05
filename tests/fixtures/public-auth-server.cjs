// Local HTTP fixture only. No environment loading, real credentials or hosted requests.
const http = require('node:http');
const { createHash, createHmac, randomUUID } = require('node:crypto');
const SECRET = 'local-auth-browser-test-only';
const USERS = {
  a: { id: '11111111-1111-4111-8111-111111111111', email: 'a@example.test', user_metadata: { full_name: 'Alex Test' } },
  b: { id: '22222222-2222-4222-8222-222222222222', email: 'b@example.test', user_metadata: { full_name: 'Blair Test' } },
};
const sessions = new Map(); const deleted = new Set(); const codes = new Map();
let selected = 'a'; let failSave = false; let saveCalls = 0;
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
function jwt(user) {
  const body = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, aud: 'authenticated', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600, iat: Math.floor(Date.now() / 1000) })}`;
  return `${body}.${createHmac('sha256', SECRET).update(body).digest('base64url')}`;
}
function authenticated(request) {
  const raw = request.headers.authorization?.replace(/^Bearer /, '') || '';
  const [header, payload, signature] = raw.split('.');
  if (!header || !payload || signature !== createHmac('sha256', SECRET).update(`${header}.${payload}`).digest('base64url')) return null;
  const claims = JSON.parse(Buffer.from(payload, 'base64url'));
  return Object.values(USERS).find(user => user.id === claims.sub) || null;
}
function token(user) { return { access_token: jwt(user), refresh_token: `refresh-${user.id}`, expires_in: 3600, token_type: 'bearer', user: { ...user, aud: 'authenticated', role: 'authenticated', created_at: '2026-01-01T00:00:00.000Z', app_metadata: { provider: 'google', providers: ['google'] } } }; }
const server = http.createServer(async (request, response) => {
  response.setHeader('Access-Control-Allow-Origin', 'http://127.0.0.1:3104');
  response.setHeader('Access-Control-Allow-Headers', 'apikey,authorization,content-type,x-client-info,x-supabase-api-version');
  response.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  response.setHeader('Cache-Control', 'no-store');
  const json = (value, status = 200) => { response.writeHead(status, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(value)); };
  if (request.method === 'OPTIONS') { response.writeHead(204); return response.end(); }
  const url = new URL(request.url, 'http://127.0.0.1:3204');
  let body = {}; const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (chunks.length) { try { body = JSON.parse(Buffer.concat(chunks).toString()); } catch { return json({ message: 'Invalid JSON' }, 400); } }
  if (url.pathname === '/__control') {
    if (request.method === 'POST') {
      if (body.reset) { sessions.clear(); deleted.clear(); codes.clear(); saveCalls = 0; failSave = false; selected = 'a'; }
      if (body.user) selected = body.user;
      if (typeof body.failSave === 'boolean') failSave = body.failSave;
    }
    return json({ saveCalls, stored: sessions.size, visible: [...sessions.values()].filter(item => !deleted.has(item.session.id)).length });
  }
  if (url.pathname === '/auth/v1/authorize') {
    const redirect = url.searchParams.get('redirect_to');
    if (redirect !== 'http://127.0.0.1:3104/auth/callback' || !url.searchParams.get('code_challenge')) return json({ message: 'Bad redirect or missing PKCE' }, 400);
    const code = randomUUID(); codes.set(code, { challenge: url.searchParams.get('code_challenge'), user: USERS[selected] });
    response.writeHead(302, { Location: `${redirect}?code=${code}` }); return response.end();
  }
  if (url.pathname === '/auth/v1/token') {
    if (url.searchParams.get('grant_type') === 'refresh_token') {
      const user = Object.values(USERS).find(user => body.refresh_token === `refresh-${user.id}`);
      return user ? json(token(user)) : json({ message: 'Invalid refresh token' }, 401);
    }
    const pending = codes.get(body.auth_code);
    const challenge = createHash('sha256').update(body.code_verifier || '').digest('base64url');
    if (!pending || pending.challenge !== challenge) return json({ message: 'Invalid PKCE' }, 400);
    codes.delete(body.auth_code); return json(token(pending.user));
  }
  if (url.pathname === '/auth/v1/user') {
    const user = authenticated(request);
    return user ? json(token(user).user) : json({ message: 'Invalid JWT', code: 'bad_jwt' }, 401);
  }
  if (url.pathname === '/auth/v1/logout') { response.writeHead(204); return response.end(); }
  if (url.pathname.startsWith('/rest/v1/rpc/')) {
    const user = authenticated(request);
    if (!user) return json({ code: 'PGRST301', message: 'Invalid JWT' }, 401);
    const name = url.pathname.split('/').pop();
    const input = body.p_recovery; const id = body.p_session_id || input?.session.id;
    const existing = sessions.get(id);
    if (name === 'list_tracker_sessions') return json([...sessions.values()].filter(item => item.owner === user.id && !deleted.has(item.session.id)).map(item => item.session));
    if (name === 'save_completed_session') {
      saveCalls++;
      if (failSave) return json({ message: 'Fixture offline' }, 503);
      if (existing && existing.owner !== user.id) return json({ code: '23505' }, 409);
      if (deleted.has(id)) return json({ code: 'P0001', message: 'SESSION_DELETED' }, 400);
      if (!existing) sessions.set(id, { owner: user.id, session: { ...input.session, completedAt: input.completionRequestedAt } });
      return json(sessions.get(id).session);
    }
    if (!existing || existing.owner !== user.id || deleted.has(id)) return json({ code: 'P0002' }, 404);
    if (name === 'get_tracker_session') return json(existing.session);
    if (name === 'delete_tracker_session') { deleted.add(id); return json(null); }
  }
  return json({ message: 'Not found' }, 404);
});
server.listen(3204, '127.0.0.1', () => console.log('Local auth fixture listening on 3204'));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
