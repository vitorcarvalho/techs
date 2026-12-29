// Cloudflare Worker that hands out short-lived TURN credentials for protected mode.
// Cloudflare TURN is free up to 1,000 GB a month. The API token must stay secret,
// so the app cannot call Cloudflare directly. It calls this Worker instead.
//
// Setup:
//   1. Cloudflare dashboard > Realtime > TURN: create a key. Note the key ID and API token.
//   2. npx wrangler deploy server/turn-worker/worker.js --name bin-turn
//   3. npx wrangler secret put TURN_KEY_ID      (paste the key ID)
//      npx wrangler secret put TURN_API_TOKEN   (paste the API token)
//   4. Optional: set ALLOWED_ORIGINS to a comma-separated list, such as https://bin.pt
//   5. In the app's config.json, set "turnCredentialsUrl" to the Worker URL.

const TTL_SECONDS = 4 * 3600;

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') ?? '';
    const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const allowOrigin = allowed.length === 0 ? '*' : allowed.includes(origin) ? origin : '';
    const cors = {
      'Access-Control-Allow-Origin': allowOrigin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Cache-Control': 'no-store',
      Vary: 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: cors });
    if (!allowOrigin) return new Response('Origin not allowed', { status: 403, headers: cors });

    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: TTL_SECONDS }),
    });
    if (!res.ok) return new Response('TURN service unavailable', { status: 502, headers: cors });
    const body = await res.json();
    return new Response(JSON.stringify({ iceServers: body.iceServers }), {
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  },
};
