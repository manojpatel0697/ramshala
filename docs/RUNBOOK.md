# Ramshala runbook

What to do when something happens. Keep this short and up to date.

## 1. Onboarding a centre (about 1 hour)

1. Owner signs up at `/app` (14-day setup window starts; the 2-day trial starts when WhatsApp is connected).
2. Classes & sections → batches & teachers → fee plans → students (or bulk add during setup).
3. **WhatsApp** (do it together with the owner):
   - Meta Business account for the centre; start **business verification** at once (raises the daily limit from 250 to 2,000 parents).
   - A phone number **not** used on the WhatsApp app (a new SIM is simplest). Display name = centre name.
   - Add a payment method in Meta (alerts cost the centre about ₹0.12 each outside a chat).
   - In Ramshala → Settings: Phone number ID, WhatsApp Business Account ID, access token → **Save WhatsApp** → **Submit alert templates to Meta** (7 templates × English, Kannada, Hindi).
   - After verification: Theramify admin sets the centre's daily limit (`PATCH /api/admin/centres/<id>` with `{"wa_daily_limit": 2000}`).
4. **UPI**: owner's business UPI ID in Settings (free business QR from their bank, PhonePe Business or Paytm for Business — not a personal mobile-number UPI ID).
5. Add this line to the centre's admission form:
   > I agree that <Centre name> may send me my child's attendance, marks, fee reminders and notices on WhatsApp at the number above. I can reply STOP at any time to stop.
   > Parent/guardian name, signature, date.
6. Show the owner: Payments to confirm, Students → consent status, WhatsApp chats.

## 2. Support questions

| Question | Answer |
|---|---|
| Parent didn't get an alert | Students → parent → consent status. Only "Agreed" parents get alerts. Check WhatsApp chats for status `failed` / `queued`. |
| "Waiting (WhatsApp's daily limit)" | Normal before Meta verification. Queued alerts go out automatically within the day; finish business verification. |
| Marks alerts arrive in the evening | By design: one 7 pm message per parent. Settings → untick "Send the day's marks together at 7 pm" for instant alerts. |
| Parent paid but no receipt | Fees → Payments to confirm → check the bank app → Confirm. Or upload the bank statement CSV. |
| Photo of marks sheet not read | Straighter, brighter photo, whole sheet in frame; or type the marks. |
| Teacher forgot password | Owner: Teachers & Timetable → Reset password. Owner forgot: Theramify resets it from the admin panel. |
| Summer break | Admin sets `sub_status: "paused"` (₹99/month). Set back to `active` in June. |

## 3. Data breach (DPDP: board within 72 hours)

1. **Contain** (first hour): rotate the leaked secret (Secrets Manager → rotate; `systemctl restart ramshala`), block the account/IP, take an EBS + RDS snapshot for evidence.
2. **Assess**: which centres, which data (CloudWatch logs, `audit_log`, RDS logs). Write down times.
3. **Tell each affected centre within 24 hours** (Terms 3A): what happened, what data, what we did, what they should tell parents.
4. Centres (as Data Fiduciaries) inform the **Data Protection Board within 72 hours** and the affected people without delay; we give them the details they need.
5. Fix the cause, add a test, write a short post-incident note in `docs/`.

## 4. Backups — monthly restore drill (15 minutes)

```sh
# RDS: restore the latest automatic backup to a throwaway instance, check it, delete it.
aws rds restore-db-instance-to-point-in-time --source-db-instance-identifier <db-id> \
  --target-db-instance-identifier ramshala-restore-check --use-latest-restorable-time \
  --db-instance-class db.t4g.micro --no-publicly-accessible
aws rds wait db-instance-available --db-instance-identifier ramshala-restore-check
# From the app server (SSM session): count rows in the restored copy
psql "host=<restore-endpoint> dbname=ramshala user=<admin>" -c "select count(*) from students; select max(created_at) from payments;"
aws rds delete-db-instance --db-instance-identifier ramshala-restore-check --skip-final-snapshot
```

Write the date and the counts in this file's log below. If the restore fails, fix it before anything else.

| Date | Students | Latest payment | Checked by |
|---|---|---|---|

## 5. Server problems

- Hardware fault → AWS **recovers** the server automatically; server hangs → it is **rebooted** automatically; app crash → systemd restarts it.
- Site down for more than 5 minutes: AWS console → EC2 → instance → Status checks; `sudo journalctl -u ramshala -n 200` over SSM.
- Alerts stuck in `queued` for more than 2 days are marked failed; check Meta WhatsApp Manager for the number's quality rating and limit.
