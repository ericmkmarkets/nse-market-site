// Refresh timer: on each cron tick, start the site's "Build data and deploy site" workflow.
// Needs one secret, GH_TOKEN: a fine-grained GitHub token for this repository with
// "Actions: Read and write" (nothing else). The deploy workflow uploads it for you.

async function dispatch(env, why) {
  const r = await fetch(`https://api.github.com/repos/${env.REPO}/actions/workflows/${env.WORKFLOW}/dispatches`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${env.GH_TOKEN}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'nse-market-refresh-timer',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ ref: env.BRANCH, inputs: { source: 'timer' } }),
  });
  if (r.status !== 204) throw new Error(`GitHub answered ${r.status}: ${(await r.text()).slice(0, 200)} (${why})`);
  return r.status;
}

export default {
  async scheduled(event, env, ctx) {
    if (!env.GH_TOKEN) throw new Error('GH_TOKEN secret is not set');
    ctx.waitUntil(dispatch(env, event.cron));
  },
  // Opening the worker's URL shows that it is alive; it never starts a run (no token is exposed).
  async fetch() {
    return new Response('NSE Market Pulse refresh timer: running on Cloudflare cron. Nothing to see here.\n', { headers: { 'content-type': 'text/plain' } });
  },
};
