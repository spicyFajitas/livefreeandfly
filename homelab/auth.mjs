import { createHash, randomBytes } from 'node:crypto';

const random = () => randomBytes(32).toString('base64url');
const cookieName = '__Host-cabin';
const lifetime = 7 * 86400;

function cookie(value, seconds) {
  return `${cookieName}=${value}; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=${seconds}`;
}

function sessionId(req) {
  return req.headers.cookie
    ?.split(/;\s*/)
    .find((c) => c.startsWith(cookieName + '='))
    ?.split('=')[1];
}

export function googleAuth({ origin, clientId, secret }, request = fetch) {
  const sessions = new Map();
  const redirect = origin + '/callback';

  function session(req) {
    const item = sessions.get(sessionId(req));
    if (item?.expires > Date.now()) return item;
  }

  function issue(res, content, seconds) {
    for (const [key, item] of sessions) {
      if (item.expires <= Date.now()) sessions.delete(key);
    }
    const id = random();
    sessions.set(id, { ...content, expires: Date.now() + seconds * 1000 });
    res.setHeader('Set-Cookie', cookie(id, seconds));
  }

  return {
    member: (req) => session(req)?.member,
    revoke(id) {
      for (const [key, item] of sessions) if (item.member === id) sessions.delete(key);
    },
    logout(req, res) {
      sessions.delete(sessionId(req));
      res.setHeader('Set-Cookie', cookie('', 0));
    },
    begin(req, res) {
      const state = random();
      const verifier = random();
      issue(res, { state, verifier }, 600);
      return (
        'https://accounts.google.com/o/oauth2/v2/auth?' +
        new URLSearchParams({
          state,
          client_id: clientId,
          redirect_uri: redirect,
          response_type: 'code',
          scope: 'openid email',
          prompt: 'select_account',
          code_challenge_method: 'S256',
          code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        })
      );
    },
    async finish(req, res, params, admit) {
      const flow = session(req);
      const code = params.get('code');
      if (!code || !flow?.state || params.get('state') !== flow.state) return false;
      sessions.delete(sessionId(req));
      const exchange = await request('https://oauth2.googleapis.com/token', {
        method: 'POST',
        signal: AbortSignal.timeout(10000),
        redirect: 'error',
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: secret,
          redirect_uri: redirect,
          code_verifier: flow.verifier,
          grant_type: 'authorization_code',
        }),
      });
      if (!exchange.ok) return false;
      const { access_token } = await exchange.json();
      if (!access_token) return false;
      const info = await request('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: 'Bearer ' + access_token },
        signal: AbortSignal.timeout(10000),
        redirect: 'error',
      });
      if (!info.ok) return false;
      const { sub, email, email_verified } = await info.json();
      if (!sub || !email || email_verified !== true) return false;
      const member = await admit(sub, email.toLowerCase());
      if (!member) return false;
      issue(res, { member }, lifetime);
      return true;
    },
  };
}
