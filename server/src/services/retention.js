// Deletes marks-sheet photos older than the plan keeps them (Growth 6 months, Pro 12, trial 1).
// The marks read from a photo stay; only the image is removed. Runs once a day.
import { logger } from '../logger.js';
import { many, q } from '../db.js';
import { subscription } from './plans.js';
import { deleteFile } from './storage.js';

export async function purgeOldPhotos(today) {
  const centres = await many(`SELECT * FROM centres c WHERE EXISTS (SELECT 1 FROM uploads u WHERE u.centre_id=c.id AND u.kind='photo' AND u.file_key<>'')`);
  let removed = 0;
  for (const c of centres) {
    const months = Math.max(1, subscription(c, today).limits.photoMonths || 1);
    const old = await many(`SELECT id, file_key FROM uploads WHERE centre_id=$1 AND kind='photo' AND file_key<>'' AND created_at < now() - make_interval(months => $2)`, [c.id, months]);
    for (const u of old) {
      try { await deleteFile(u.file_key); await q(`UPDATE uploads SET file_key='', text=text || ' (photo deleted after ${months} months)' WHERE id=$1`, [u.id]); removed++; }
      catch (e) { logger.warn('photo purge failed', { upload: u.id, err: e }); }
    }
  }
  if (removed) logger.info('old marks-sheet photos deleted', { removed });
  return removed;
}
