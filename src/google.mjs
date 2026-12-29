import { createHash, randomBytes } from 'node:crypto';
import { fail } from './errors.mjs';

/**
 * Google sign-in for admins: authorization code flow with PKCE, state and
 * nonce, all on the server, so the page loads no Google script. The ID token
 * comes straight from Google's token endpoint over TLS; its claims are checked
 * here before the email is compared with the allowed list.
 */
const AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const random = () => randomBytes(32).toString('base64url');

export function createGoogle({ google, origin, fetcher = fetch }) {
  const redirect = `${origin}/api/google/callback`;
  return {
    begin() {
      const flow = { state: random(), nonce: random(), verifier: random() };
      const url = new URL(AUTHORIZE);
      url.search = new URLSearchParams({
        client_id: google.id, redirect_uri: redirect, response_type: 'code', scope: 'openid email profile',
        state: flow.state, nonce: flow.nonce, prompt: 'select_account',
        code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'), code_challenge_method: 'S256',
      });
      return { url: url.href, flow };
    },
    async finish(flow, query) {
      if (!flow || !query.state || query.state !== flow.state) fail(400, 'This Google sign-in expired. Please start again.');
      if (query.error || !query.code) fail(400, 'Google sign-in was cancelled.');
      let data;
      try {
        const response = await fetcher(TOKEN, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            code: query.code, client_id: google.id, client_secret: google.secret,
            redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: flow.verifier,
          }).toString(),
        });
        data = response.ok ? await response.json() : null;
      } catch { data = null; }
      let claims;
      try { claims = JSON.parse(Buffer.from(data.id_token.split('.')[1], 'base64url').toString()); }
      catch { fail(502, 'Google could not confirm this sign-in. Please try again.'); }
      const valid = ['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss)
        && claims.aud === google.id && claims.nonce === flow.nonce && Number(claims.exp) * 1000 > Date.now()
        && claims.email_verified === true && typeof claims.email === 'string';
      if (!valid) fail(403, 'Google could not confirm this email address.');
      return { email: claims.email, name: typeof claims.name === 'string' ? claims.name : claims.email };
    },
  };
}
