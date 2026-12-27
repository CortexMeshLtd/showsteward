/**
 * Work one mod view object owes another (a channel telling a mod's object it chose them, a mod's object telling
 * channels a session of theirs has ended). Done from the object's alarm, a few at a time: each run of
 * an object may make only so many calls to others (Cloudflare's subrequest limit, 50 on the free plan), and a
 * channel can choose up to MODVIEW_LIMITS.mods mods at once.
 *
 * Nothing here decides who gets in: each channel's object judges that from its own list. The outbox only keeps the
 * lists mods see (MV-17) up to date, and closes the pages of a session that ended.
 */
export const OUTBOX_TABLE = "CREATE TABLE IF NOT EXISTS outbox (seq INTEGER PRIMARY KEY AUTOINCREMENT, job TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0)";
/** Calls in one run; the rest wait for the next alarm, set at once. */
const EACH_RUN = 40;
/** A job that fails this often is dropped: the lists heal themselves when read (ModPerson's channels). */
const MOST_TRIES = 8;

export function addJob(sql: SqlStorage, job: object): void {
  sql.exec("INSERT INTO outbox (job) VALUES (?)", JSON.stringify(job));
}

export function jobsWaiting(sql: SqlStorage): number {
  return sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM outbox").one().n;
}

/** After a failed call, the next try waits this long. */
export const RETRY_MS = 30_000;

/** Runs the oldest jobs. Answers when the next run is due, from `now`; null when none is waiting. */
export async function runJobs<T>(sql: SqlStorage, now: number, each: (job: T) => Promise<void>): Promise<number | null> {
  const rows = sql.exec<{ seq: number; job: string; tries: number }>("SELECT seq, job, tries FROM outbox ORDER BY seq LIMIT ?", EACH_RUN).toArray();
  let failed = false;
  for (const row of rows) {
    try {
      await each(JSON.parse(row.job) as T);
      sql.exec("DELETE FROM outbox WHERE seq = ?", row.seq);
    } catch {
      failed = true;
      if (row.tries + 1 >= MOST_TRIES) sql.exec("DELETE FROM outbox WHERE seq = ?", row.seq);
      else sql.exec("UPDATE outbox SET tries = tries + 1 WHERE seq = ?", row.seq);
    }
  }
  if (jobsWaiting(sql) === 0) return null;
  return failed ? now + RETRY_MS : now;
}
