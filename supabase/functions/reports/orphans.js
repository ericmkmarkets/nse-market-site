// Removes report files whose owner's account no longer exists. Deleting an account also deletes its report_deliveries
// rows, so the normal 7-day clean-up can't find files that were left behind.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Files under <user id>/<report id>/ in the "reports" bucket. Returns how many files were removed. */
export async function removeOrphans(db, bucketName = 'reports') {
  const bucket = db.storage.from(bucketName);
  const list = async (path) => { const { data, error } = await bucket.list(path, { limit: 1000 }); if (error) throw new Error(error.message); return data || []; };
  let removed = 0;
  for (const top of await list('')) {
    if (!UUID.test(top.name)) continue;
    const { data, error } = await db.auth.admin.getUserById(top.name);
    if (data?.user || error?.status !== 404) continue;      // only a clear "no such user" counts, never a failed lookup
    const paths = [];
    for (const f of await list(top.name)) {
      if (f.id) paths.push(`${top.name}/${f.name}`);         // storage gives folders no id
      else for (const g of await list(`${top.name}/${f.name}`)) paths.push(`${top.name}/${f.name}/${g.name}`);
    }
    if (!paths.length) continue;
    const { error: failed } = await bucket.remove(paths); if (failed) throw new Error(failed.message);
    removed += paths.length;
  }
  return removed;
}
