import { DurableObject } from 'cloudflare:workers';

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export class DailyQuota extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.storage = ctx.storage;
    this.storage.sql.exec(`CREATE TABLE IF NOT EXISTS daily_quota (
      id INTEGER PRIMARY KEY CHECK (id = 1), day INTEGER NOT NULL, used INTEGER NOT NULL
    )`);
  }

  reserve(limit) {
    const kstTime = Date.now() + KST_OFFSET_MS;
    const day = Math.floor(kstTime / DAY_MS);
    return this.storage.transactionSync(() => {
      const sql = this.storage.sql;
      const current = sql.exec('SELECT day, used FROM daily_quota WHERE id = 1').toArray()[0];
      const used = current?.day === day ? current.used : 0;
      if (used >= limit) return { allowed: false, retryAfter: Math.ceil((DAY_MS - kstTime % DAY_MS) / 1000) };
      sql.exec('INSERT OR REPLACE INTO daily_quota (id, day, used) VALUES (1, ?, ?)', day, used + 1);
      return { allowed: true };
    });
  }
}
