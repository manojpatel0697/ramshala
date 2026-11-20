// Theramify admin CLI (runs against the database in the environment).
//   node scripts/admin.js list
//   node scripts/admin.js plan <centre-id> <starter|plus|growth|pro> <trial|active|expired|cancelled> [paid-until YYYY-MM-DD]
//   node scripts/admin.js extend-trial <centre-id> <days>
//   node scripts/admin.js reset-owner-password <owner-mobile>
import { pool, q } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { tempPassword } from '../src/services/crypto.js';
import { subscription } from '../src/services/plans.js';
import { addDaysISO, todayISO } from '../src/services/dates.js';
import { normPhone } from '../src/http.js';

const [cmd, ...a] = process.argv.slice(2);
try {
  if (cmd === 'list') {
    const rows = (await q(`SELECT c.*, (SELECT count(*)::int FROM students s WHERE s.centre_id=c.id AND s.status='active') students,
      (SELECT phone FROM users u WHERE u.centre_id=c.id AND u.role='owner' AND u.active LIMIT 1) owner FROM centres c ORDER BY created_at`)).rows;
    console.table(rows.map(c => { const s = subscription(c); return { id: c.id, name: c.name, city: c.city, owner: c.owner, students: c.students, plan: c.plan, status: s.status, trialEnds: s.trialEnds, paidUntil: c.paid_until || '' }; }));
  } else if (cmd === 'plan') {
    const [id, plan, status, paidUntil] = a;
    await q('UPDATE centres SET plan=$2, sub_status=$3, paid_until=$4 WHERE id=$1', [id, plan, status, paidUntil || null]);
    console.log('Updated.');
  } else if (cmd === 'extend-trial') {
    const [id, days] = a;
    await q(`UPDATE centres SET sub_status='trial', trial_started_at=$2 WHERE id=$1`, [id, addDaysISO(todayISO(), +days - 7)]);
    console.log(`Trial now ends in ${days} days.`);
  } else if (cmd === 'reset-owner-password') {
    const phone = normPhone(a[0]); const pw = tempPassword();
    const r = await q(`UPDATE users SET password_hash=$2, must_change_password=true WHERE phone=$1 AND role='owner' AND active RETURNING name`, [phone, await hashPassword(pw)]);
    if (!r.rowCount) throw new Error('No owner with that mobile number');
    await q('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE phone=$1)', [phone]);
    console.log(`Temporary password for ${r.rows[0].name}: ${pw}`);
  } else {
    console.log('Commands: list | plan <id> <plan> <status> [paid-until] | extend-trial <id> <days> | reset-owner-password <mobile>');
  }
} catch (e) { console.error(e.message); process.exitCode = 1; }
await pool.end();
