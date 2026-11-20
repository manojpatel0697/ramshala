import { one } from '../db.js';
import { monthKey } from './dates.js';

export async function usageCount(centreId, kind) {
  const r = await one('SELECT count FROM ai_usage WHERE centre_id=$1 AND month=$2 AND kind=$3', [centreId, monthKey(), kind]);
  return r ? r.count : 0;
}
export async function bumpUsage(db, centreId, kind) {
  const r = await db.query(`INSERT INTO ai_usage(centre_id,month,kind,count) VALUES ($1,$2,$3,1)
    ON CONFLICT (centre_id,month,kind) DO UPDATE SET count = ai_usage.count + 1 RETURNING count`, [centreId, monthKey(), kind]);
  return r.rows[0].count;
}
