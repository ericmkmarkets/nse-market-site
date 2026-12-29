// The site's own record of official closes (data/official.json) lives only in the published site: every build reads it,
// adds to it and publishes it again. A build that cannot read it must not publish an emptier one in its place.

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param get     reads the published record (rejects with "HTTP 404 ..." when it is missing)
 * @param siteUp  is there a published site at all? (only then is a missing record a fault)
 * @returns the record, or null for the very first build. Throws when the record cannot be read: the build stops and
 *          the live site stays as it is; the next build, minutes later, tries again.
 */
export async function readStored({ get, siteUp, tries = 3, wait = pause }) {
  let last = null;
  for (let i = 0; i < tries; i++) {
    if (i) await wait(4000 * i);
    try { const r = await get(); if (r?.days && typeof r.days === 'object') return r; last = new Error('no days in it'); }
    catch (e) { last = e; }
  }
  if (/^HTTP 404\b/.test(last.message) && !(await siteUp())) return null;
  throw new Error(`data/official.json could not be read (${last.message}). Nothing is published, so the stored closes stay.`);
}
