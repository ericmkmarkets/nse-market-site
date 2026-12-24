// Calls Eric's Apps Script (apps-script/MailRelay.gs), which owns the Gmail account and builds the market PDF.
// Every caller gets { ok, error?, ... } back; error === 'not_connected' means MailRelay.gs has not been paired yet.
// deno-lint-ignore-file no-explicit-any
export type RelayResult = { ok: boolean; error?: string; [k: string]: any };

export async function relay(db: any, action: 'ping' | 'mail.send' | 'report.run' | 'backup.save', payload: Record<string, unknown> = {}, timeoutMs = 140_000): Promise<RelayResult> {
  const { data } = await db.from('mail_relay').select('url,secret').eq('id', 1).maybeSingle();
  if (!data?.url || !data?.secret) return { ok: false, error: 'not_connected' };
  return ask(data.url, data.secret, action, payload, timeoutMs);
}

/** One call to the web app at `url`, which answers only if `secret` is the one it holds. */
export async function ask(url: string, secret: string, action: string, payload: Record<string, unknown> = {}, timeoutMs = 140_000): Promise<RelayResult> {
  try {
    // Apps Script runs the request, then answers through a redirect that fetch follows.
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ mp: action, mpSecret: secret, ...payload }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await r.text();
    try {
      const j = JSON.parse(text);
      // The older doPost (before MailRelay.gs) answers "bad secret" to anything it does not know.
      return j.mp ? j : { ok: false, error: 'not_connected' };
    } catch { return { ok: false, error: `relay answered HTTP ${r.status}` }; }
  } catch (e) { return { ok: false, error: `relay unreachable: ${(e as Error).message}` }; }
}
