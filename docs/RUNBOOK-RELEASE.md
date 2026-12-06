# Release runbook — the pm2 server, native PostgreSQL

Omar executes this, top to bottom, with the clinics closed. Every step says what to run and what it must print; a
different answer **stops the release** and goes back to Amir with the output. It is the pm2 form of
`docs/SERVER-SETUP.md` §11 and §11b. Those are written for Docker Compose; where the two differ for this server, this
document wins.

**The server as Omar described it (2026-11):** pm2 runs two fork-mode processes, `nomed-os-api` and
`clinic-os-outbound`; `start.sh` builds the API when it starts; `entrypoint.sh` sources `/etc/nomed-os/api.env`;
PostgreSQL 16.15 runs natively on Ubuntu 22.04 at `127.0.0.1:5432`, database `nomed_os`, superuser `postgres`, cluster
`timezone` `Asia/Shanghai`; the deployed commit is `60dbd01` on `origin/production-main`. `60dbd01` is not lost by
releasing `develop`: #273 carried it in, and its migration is byte-identical.

**What the release changes in the database, measured on the dump of 2026-11-08.** Production has applied 73 migrations,
and every one matches `develop` byte for byte; none are applied there that `develop` lacks. The release applies the rest.
The release commit is `develop` at `cb525ed` (#338, QA P17), and on it that is **73 migrations, 146 in all**. That is
the same count as at `19d1917` (#327): the twelve pull requests merged since then, #328 to #339, are design, test,
documentation and one display fix. They add no migration, no server environment variable, no cron entry, and no
server requirement (§11, the note of 2026-12-06). The twelve since the second rehearsal are:
- the expense ledger (#317);
- sign-in refusals (#318);
- the capability grants and staff attendance (#319);
- inventory with its purchase grant and supplier invoice number (#320);
- the local archive (#322);
- the visit addenda (#323);
- the patient imports (#326);
- the prescription dose units, and the move of ARRIVED rows with no visit to WAITING (#327).

`20261127170000_patient_imports` adds the `patient_imports` table, and `patients.import_id` and
`patients.date_of_birth_estimated`. Both columns take constant defaults, so adding them rewrites no existing patient row.
The table's two text columns `file_name` and `file_sha256` are listed as non-files for the restore drill
(`scripts/backup/file-columns.mjs`), and the drill refuses to run on a file-looking column on neither list.

`20261128150000_prescription_dose_units` adds `prescription_items.dose_unit`, `frequency_unit` and `duration_unit`, all
nullable, so no existing line is rewritten; an existing line prints as it was written. The newest,
`20261128163000_arrived_without_visit_to_waiting`, is a data migration: it moves every appointment still ARRIVED with no
visit to WAITING, once, under the system actor. §1 counts those rows beforehand and §7 checks that none remain.

The rehearsal prints the exact number for the release commit. 35 of them sort *before* production's
newest applied migration, because `production-main` applied two November migrations ahead of them. `migrate deploy`
applies them in name order anyway. The rehearsal is what proves they apply cleanly in that order.

---

## 0. What Omar must supply or decide before the rehearsal

Nothing below is guessed in the steps; each placeholder in `<angle brackets>` is one of these.

| # | Supply or decide | Why it is needed |
|---|---|---|
| S1 | The current `start.sh`, `entrypoint.sh` and the pm2 config or `pm2 save` dump (`pm2 jlist`, with values redacted) | §3 changes what they do. They are not in the repository; the runbook must match what is really there |
| S2 | `<BASE>`: where releases live (proposed `/opt/nomed-os`), and the Linux user pm2 runs as | Paths and file ownership in every step |
| S3 | How the web app is served: the web server, its config file, and the directory it serves | `production-main` holds only a Caddyfile for Docker. The new web build has to land where that server reads. It must also serve `/face-models/` from the build as real files, not the app's fallback page; staff attendance loads its face models from there. It must answer `/w/<token>` with the app. Over HTTPS, since a browser gives the camera and location only to a secure page. And with no header that blocks the camera, location, or map tiles from `tile.openstreetmap.org` |
| S4 | Whether `NODE_ENV=production` is set today, and where (pm2 config, `start.sh`, or nowhere) | It is not in `api.env`. Every production-only refusal keys off it: without it the API boots with no `DEPLOYED_COMMIT` and no team store, and operator TOTP can be switched off |
| S5 | Whether a reverse proxy fronts the API, how many hops, and its config | `TRUST_PROXY`. Without it, audit rows and the login throttle see the proxy's address, not the clinic's. The proxy must also pass the `Idempotency-Key` request header through, and serve `/api/health` without caching: the web app resends a write after a dropped connection under that header, and probes `/api/health` to learn the line is back (#311) |
| S6 | `node -v` and `npm -v` on the server | `develop` requires Node ≥ 24 and npm ≥ 11.19 < 12. `npm ci` refuses otherwise |
| S7 | How an alert reaches Amir's phone from this host: an SMN topic, or something else, as a command `<ALERT> "message"` | The cron jobs in §9 alert on failure. Without one, a failed backup or drill is only a log line nobody reads |
| S8 | The off-site backup bucket (in Egypt), its endpoint and keys, and the age key pair: the public half for this host, the private half held by Amir | `scripts/backup/backup.mjs` encrypts to age and uploads off-machine. Until these exist, §9's backup and drill crons cannot start, and the release relies on the local dump from §2 only |
| D1 | **Database password rotation, recommended as part of this release.** `api.env` was copied off the server for the rehearsal (`C:\dev\prod-rehearsal\api.env`), so its `postgres` and `clinic_os_app` passwords have left the machine. `docs/DEPLOY.md` §8: a value that has left is burned. §5 rotates both during the downtime | |
| D2 | The other secrets in that file, one by one: `JWT_SECRET` (rotating ends every session, which costs nothing during a release), `SLOT_TOKEN_SECRET` (short-lived booking tokens only), `OPENAI_API_KEY` and `WHATSAPP_ACCESS_TOKEN` (rotated at the provider), `BOT_CREDENTIAL_SECRET` (the bot side must change too). **Never `WHATSAPP_ENCRYPTION_KEY` in this release**: it decrypts the stored WhatsApp connection tokens, and changing it without a re-encryption step makes every clinic's connection unreadable | |
| D3 | The WhatsApp template names. Each held message stays unsent, waiting rather than failing, until its variable names the template Meta approved. Leave every one **unset** at this release unless Meta has approved it: `WHATSAPP_BOOKING_CONFIRMED_TEMPLATE`, `WHATSAPP_DOCTOR_DAY_OFF_TEMPLATE`, `WHATSAPP_PATIENT_SHEET_TEMPLATE`, `WHATSAPP_VACCINE_DUE_TEMPLATE`, `WHATSAPP_STAFF_LINK_TEMPLATE` (the staff attendance link, #319), and `WHATSAPP_OPT_OUT_TEMPLATES=approved` only once the opt-out versions are approved | The names Meta approves may differ from the proposed ones |
| D4 | Split `DATABASE_URL` out of `api.env` (recommended). Today the API process sources a file that holds the superuser URL, so the long-running process carries a connection string that bypasses every RLS policy. The code never reads it, but `DEPLOY.md` §8 forbids the process holding it. Proposed: `/etc/nomed-os/migrate.env` (root, 600) holds `DATABASE_URL` and is read only by §6 and §7 | |
| D5 | The `nomed_os` role. It can log in, owns nothing in the dump (806 objects are owned by `postgres`, 63 by `clinic_os_definer`), and nothing in `develop` uses it. Proposed: `ALTER ROLE nomed_os NOLOGIN` after confirming nothing on the server connects as it | |
| D6 | Release directories (recommended) or build in place. Proposed: each release is a fresh checkout in `<BASE>/releases/<short sha>`, built **before** the downtime, with `<BASE>/current` a symlink pm2 runs from. Downtime is then the database work only, and rolling back the code is moving the symlink back | |

**The founder's decisions, 2026-11-21.** The steps below are written to them.

- **D1 — yes.** Both database passwords, `postgres` and `clinic_os_app`, are rotated during the downtime (§5).
- **D2:**
  - `JWT_SECRET` is rotated (§5). Every session ends, which costs nothing during a release.
  - `BOT_CREDENTIAL_SECRET` stays as it is.
  - The provider tokens (`OPENAI_API_KEY`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`) are
    the founder's call, outside this release.
  - `WHATSAPP_ENCRYPTION_KEY` is never rotated.
- **D3:** every WhatsApp template variable stays **unset** until Meta approves it.
- **D4 — yes.** `DATABASE_URL` moves to `/etc/nomed-os/migrate.env` (root, 600), read only by §6 and §7. `api.env` no
  longer holds it.
- **D5 — yes.** `nomed_os` becomes `NOLOGIN`, after confirming nothing connects as it (§5).
- **D6 — yes.** Release directories under `<BASE>/releases/`, built before the downtime, with `<BASE>/current` the
  symlink pm2 runs from.

---

## 1. Before the downtime: prepare the release (clinics still open)

```bash
REL_SHA=<the full 40-character release commit, from Amir>
REL=<BASE>/releases/${REL_SHA:0:7}
# The values every later section uses, kept for a new shell: after an SSH drop, run `. /root/release-session.sh` first.
install -m 600 /dev/null /root/release-session.sh
cat >> /root/release-session.sh <<SESSION
REL_SHA=$REL_SHA
REL=$REL
PSQL="psql -h 127.0.0.1 -U postgres -d nomed_os -tAX"
APP_URL=\$(sed -nE 's/^APP_DATABASE_URL="?([^"?]*).*/\1/p' /etc/nomed-os/api.env)
SESSION
git clone --no-checkout <repository URL> "$REL" && cd "$REL" && git checkout --detach "$REL_SHA"
git rev-parse HEAD                     # must print REL_SHA exactly
git rev-parse HEAD > "$REL/DEPLOYED_COMMIT"

# The build is a deploy step, never a start step: a process that compiles on start runs whatever the
# checkout holds at that moment, and the commit it reports is not the one it built (docs/DEPLOY.md §1).
cd "$REL/apps/api" && npm ci && npx prisma generate && npm run build
cd "$REL/apps/web" && npm ci && VITE_BUILD_COMMIT="$REL_SHA" VITE_BUILD_BRANCH=develop VITE_BUILD_TIME="$(date -u +%FT%TZ)" npm run build
ls -l "$REL/apps/api/dist/main.js" "$REL/apps/web/dist/index.html"   # both must exist
ls "$REL/apps/web/dist/face-models/" | wc -l                          # must print 7: the attendance face models and their licence
ls "$REL/apps/web/dist/assets/" | grep -c '^leaflet'                   # above 0: the map, loaded only on the attendance screens
```

`npm ci` ends with funding and audit notices, including the suggestion `npm audit fix --force`. Ignore them all, and
**never run `npm audit fix --force`**: it rewrites pinned versions the release was tested on (`docs/DEPLOY.md` §8). Found in
the rehearsal.

Create the team-messages store (`TEAM_MESSAGES_STORAGE_ROOT`): its own directory, never inside the attachments root, and
never under anything the web server serves.

```bash
install -d -m 700 -o <pm2 user> /var/lib/nomed-os/team-messages
```

No other storage root is new. The office's files (expense bills and purchase invoices, in `office_files`), the staff's
enrolled faces and their check-in selfies all live under `ATTACHMENTS_STORAGE_ROOT`, so §2's archive and §9's backup carry
them. Large studies kept in the local archive (#322) stay on the doctor's own computer; the server holds only their
record.

Read the §11b pre-checks now, while there is time to act on them. Each runs as the superuser, which sees past RLS (as
`clinic_os_app` it would count nothing). `~root/.pgpass` holds the `postgres` password, so it is never on a command line.

```bash
PSQL="psql -h 127.0.0.1 -U postgres -d nomed_os -tAX"
$PSQL -c "SELECT count(*) FROM audit_logs WHERE actor_role = 'SUPPORT';"                     # must print 0
$PSQL -c "SELECT count(*) FROM doctors d JOIN memberships m ON m.id = d.membership_id WHERE m.role NOT IN ('DOCTOR','ADMIN','OWNER');"   # must print 0
$PSQL -c "SELECT t.name, f.renewal_on FROM platform_clinic_files f JOIN tenants t ON t.id = f.tenant_id WHERE t.status = 'ACTIVE' AND f.renewal_on < (now() AT TIME ZONE t.timezone)::date;"
# each row is a clinic the subscription pass will name for suspension: empty is expected
$PSQL -c "SELECT t.name, f.subscription_starts_on FROM platform_clinic_files f JOIN tenants t ON t.id = f.tenant_id WHERE t.status = 'ACTIVE' AND f.subscription_starts_on > (now() AT TIME ZONE t.timezone)::date;"
# each row is a clinic whose bot pauses until that day: empty is expected for a live clinic
$PSQL -c "SELECT t.name FROM tenants t WHERE t.status = 'ACTIVE' AND t.bot_paused;"
# each row is a clinic whose bot is paused today; the release's pass resumes it unless its first paid day is still ahead
# (or its number is in SUBSCRIPTION_EXEMPT_PHONE_NUMBER_IDS). Ask Amir, before the release, whether each should speak again
$PSQL -c "SELECT count(*), count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM visits v WHERE v.appointment_id = a.id)) FROM appointments a WHERE a.status = 'ARRIVED';"
# two numbers: every appointment left ARRIVED, and those with no visit. §7's migration 20261128163000 moves the second to
# WAITING, once, under the system actor (ruled on #327, 2026-11-28). Write both down; after §7 the second must be 0
```

## 2. Stop both processes, then back up and prove the backup

Downtime starts here. Write the time down.

```bash
date -u +%FT%TZ
pm2 stop nomed-os-api clinic-os-outbound
pm2 list                        # both must show "stopped"
```

Take the dump, the roles, the attachments and the env file, into a directory only root can read:

```bash
STAMP=$(date -u +%Y%m%dT%H%M%SZ); B=/var/backups/nomed-os/pre-release-$STAMP
install -d -m 700 "$B"
echo "B=$B" >> /root/release-session.sh          # for a new shell, and for the rollback
echo "STAMP=$STAMP" >> /root/release-session.sh  # R1 names the failed database with it
pg_dump -h 127.0.0.1 -U postgres -d nomed_os --format=custom -f "$B/nomed_os.dump"
pg_dumpall -h 127.0.0.1 -U postgres --roles-only -f "$B/roles.sql"
tar -czf "$B/attachments.tar.gz" -C /var/lib/nomed-os/attachments .
cp -p /etc/nomed-os/api.env "$B/api.env"
ls -l "$B"                     # the dump in megabytes, not kilobytes
psql -h 127.0.0.1 -U postgres -d nomed_os -tAX -c "SELECT count(*) FROM attachments;"
# the attachments archive is above 1000 bytes when that count is above 0; with 0 rows it is about 100 bytes, and that is right
# the old process definitions and start files, which rollback R0 needs to put back:
pm2 save && cp -p ~/.pm2/dump.pm2 "$B/pm2-dump.pm2" && cp -p <BASE>/entrypoint.sh <BASE>/start.sh "$B/"
```

**Prove the dump restores.** `pg_dump` exiting 0 proves nothing: restore it into a scratch database and compare every
table's exact row count with the live one. Nothing is writing, so the two must be identical.

```bash
createdb -h 127.0.0.1 -U postgres nomed_os_restore_check
pg_restore -h 127.0.0.1 -U postgres -d nomed_os_restore_check --exit-on-error "$B/nomed_os.dump"; echo "pg_restore exit $?"   # must be 0
COUNTS="SELECT table_name, (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM public.%I', table_name), false, true, '')))[1]::text FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1"
printf 'COUNTS=%q\n' "$COUNTS" >> /root/release-session.sh   # R1 compares with it, in what may be a new shell
psql -h 127.0.0.1 -U postgres -d nomed_os -tAX -c "$COUNTS" > "$B/counts-live.txt"
psql -h 127.0.0.1 -U postgres -d nomed_os_restore_check -tAX -c "$COUNTS" > "$B/counts-restored.txt"
diff "$B/counts-live.txt" "$B/counts-restored.txt" && echo IDENTICAL       # must print IDENTICAL
wc -l < "$B/counts-live.txt"                                                # the number of tables, for the hand-back
dropdb -h 127.0.0.1 -U postgres nomed_os_restore_check
```

## 3. Change how the processes start (once, at this release)

`start.sh` must stop building, and both processes must carry the release's commit. The target shape is below; Omar
adapts it to the real files from S1, and Amir reads the result before the rehearsal.

```bash
#!/usr/bin/env bash
# <BASE>/entrypoint.sh: run a command from the current release with the server's environment.
set -euo pipefail
set -a; . /etc/nomed-os/api.env; set +a
REL=$(readlink -f <BASE>/current)
export DEPLOYED_COMMIT=$(cat "$REL/DEPLOYED_COMMIT")   # from the release that was built, never from api.env
cd "$REL/apps/api"
exec "$@"
```

- `nomed-os-api` runs `<BASE>/entrypoint.sh node dist/main.js`, with no build.
- `clinic-os-outbound` runs `<BASE>/entrypoint.sh npm run outbound:messages`, with `OUTBOUND_INTERVAL_MS=30000`. It also
  runs the subscription pass. It must start from the same entrypoint, so it carries the same `DEPLOYED_COMMIT` as the API;
  otherwise the post-deploy report in §8 never matches.
- The cron jobs in §9 call the same entrypoint, so they run the release the API runs.

The commands. The old `entrypoint.sh`, `start.sh` and pm2 definitions are already in `$B` (§2). Write the entrypoint
above to `<BASE>/entrypoint.sh` with the editor, and the processes to an ecosystem file. Then drop the old definitions;
both processes are stopped, so nothing is interrupted:

```bash
chmod 755 <BASE>/entrypoint.sh
cat > <BASE>/ecosystem.config.cjs <<'JS'
module.exports = { apps: [
  { name: "nomed-os-api", script: "<BASE>/entrypoint.sh", args: "node dist/main.js", exec_mode: "fork", autorestart: true },
  { name: "clinic-os-outbound", script: "<BASE>/entrypoint.sh", args: "npm run outbound:messages", exec_mode: "fork", autorestart: true,
    env: { OUTBOUND_INTERVAL_MS: "30000" } },
] };
JS
pm2 delete nomed-os-api clinic-os-outbound
pm2 list                        # must list neither
```

## 4. The environment file

Edit `/etc/nomed-os/api.env` (root, 600). Add:

| Variable | Value |
|---|---|
| `NODE_ENV` | `production`, unless S4 shows it is already set for both processes |
| `TEAM_MESSAGES_STORAGE_ROOT` | `/var/lib/nomed-os/team-messages` (§1). Required in production: the API refuses to start without it, or with it inside `ATTACHMENTS_STORAGE_ROOT` |
| `ATTACHMENTS_STORAGE_BACKEND` | `local`. It is what the server does today, by default; written down because the server's required list names it |
| `OUTBOUND_INTERVAL_MS` | not here: §3's ecosystem file sets it for `clinic-os-outbound` alone, the one process that loops on it |
| `TRUST_PROXY` | the hop count from S5, or absent if nothing fronts the API |
| `WHATSAPP_BOOKING_CONFIRMED_TEMPLATE`, `WHATSAPP_DOCTOR_DAY_OFF_TEMPLATE`, `WHATSAPP_PATIENT_SHEET_TEMPLATE`, `WHATSAPP_VACCINE_DUE_TEMPLATE`, `WHATSAPP_STAFF_LINK_TEMPLATE` | **absent** until Meta approves each (D3). Absent means held, not failing; for the staff link, the admin copies the link by hand |
| `WHATSAPP_OPT_OUT_TEMPLATES` | **absent** until the opt-out versions are approved (D3) |

Move `DATABASE_URL` out of this file (D4): write it alone to `/etc/nomed-os/migrate.env` (root, 600), then delete its line
from `api.env`:

```bash
install -m 600 /dev/null /etc/nomed-os/migrate.env
grep '^DATABASE_URL=' /etc/nomed-os/api.env > /etc/nomed-os/migrate.env
sed -i '/^DATABASE_URL=/d' /etc/nomed-os/api.env
grep -c '^DATABASE_URL=' /etc/nomed-os/api.env /etc/nomed-os/migrate.env   # must print /etc/nomed-os/api.env:0 and /etc/nomed-os/migrate.env:1
```

Not in this file, on purpose: `DEPLOYED_COMMIT` (§3) and `DATABASE_URL` (D4). No longer read by `develop`, and harmless if left: `SIGNUP_TIMEZONE`, `SIGNUP_CURRENCY`,
`PLAYWRIGHT_BROWSERS_PATH`. Of the PRs that landed after this list was first written, #310 to #324, only #319 (staff
attendance) adds a variable, `WHATSAPP_STAFF_LINK_TEMPLATE`, in the table above.

## 5. Rotate the database passwords and the JWT secret, and lock `nomed_os` (D1, D2, D5)

Generate each on the server and type it once into `\password`, so it never sits in shell history:

```bash
openssl rand -base64 36 | tr '+/' '-_' | tr -d '='    # twice: one for postgres, one for clinic_os_app
psql -h 127.0.0.1 -U postgres -d nomed_os
#   \password postgres
#   \password clinic_os_app
```

**Make both changes in that one session.** Once `postgres` has its new password, every *new* connection fails with
`password authentication failed` until `~root/.pgpass` holds the new value too. If the session drops between the two
changes, update `.pgpass` first, then reconnect. (Found in the rehearsal.)

Update the two URLs (`APP_DATABASE_URL` in `api.env`; `DATABASE_URL` in `migrate.env`) and `~root/.pgpass`.
The `tr` matters: `+`, `/` or `@` in a password breaks the URL, and the failure looks like a database fault.

`psql` refuses the app URL as written in `api.env`: its `?schema=public` is Prisma's, and `psql` stops with
`invalid URI query parameter: "schema"`. Every check below therefore uses `$APP_URL`, the same URL without that part. Set
it now, and again in any new shell. Then check the app role:

```bash
APP_URL=$(sed -nE 's/^APP_DATABASE_URL="?([^"?]*).*/\1/p' /etc/nomed-os/api.env)
psql "$APP_URL" -tAX -c "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user;"   # must print f|f
```

**`JWT_SECRET` (D2).** Generate a new value with `openssl rand -base64 48 | tr '+/' '-_' | tr -d '='`, and replace the
line in `api.env` with the editor. Every session ends at start. `BOT_CREDENTIAL_SECRET` and the provider tokens stay as
they are; `WHATSAPP_ENCRYPTION_KEY` is never changed.

**`nomed_os` (D5).** First confirm nothing connects as it. Both lines must print 0 before the role is locked:

```bash
psql -h 127.0.0.1 -U postgres -d postgres -tAX -c "SELECT count(*) FROM pg_stat_activity WHERE usename = 'nomed_os';"
grep -rl 'nomed_os:' /etc/nomed-os /etc/cron* /var/spool/cron 2>/dev/null | wc -l    # no connection string names the role
psql -h 127.0.0.1 -U postgres -d postgres -c "ALTER ROLE nomed_os NOLOGIN;"
```

## 6. The timestamp correction: propose, measure, apply

Production's sessions ran at +08, so every timestamp Prisma wrote is stored eight hours early; what SQL stamped is right.
The correction runs **before** the migration that pins UTC, with both processes stopped. It measures the offset from the
data, shifts only what Prisma wrote, keeps every receipt's date, refuses on ~0 or an odd offset, and runs once. (Ruled
2026-11-09; `SERVER-SETUP.md` §11b holds the rulings.)

```bash
cd "$REL"
set -a; . /etc/nomed-os/migrate.env; set +a
export CORRECTION_DATABASE_URL="$DATABASE_URL"
node scripts/ops/timestamp-correction/propose-rulings.mjs --out /root/rulings-deploy.json; echo "exit $?"
```

| Exit | Meaning | Do |
|---|---|---|
| 0 | every row ruled | go on |
| 3 | a row outside the known classes, or one that disagrees with the committed file, is left unruled on purpose | **stop**; send `/root/rulings-deploy.json` to Amir |
| 2 | the offset could not be measured | **stop** |

```bash
node scripts/ops/timestamp-correction/correct-timestamps.mjs measure --rulings /root/rulings-deploy.json; echo "exit $?"
```

`measure` changes nothing. It prints `rulingsSha256`: write it down. Exit 0 means it would apply. Exit 3 (a refused
table, an unexplained value, or a ruling that matches nothing), 2 or 4 means **stop**, and the report goes to Amir.

```bash
node scripts/ops/timestamp-correction/correct-timestamps.mjs apply --rulings /root/rulings-deploy.json; echo "exit $?"
```

`apply` must print the same `rulingsSha256` as `measure`. It runs in one transaction, and its record is the
`timestamp_corrections` table.

## 7. Migrate, which pins the database to UTC

```bash
. /root/release-session.sh
set -a; . /etc/nomed-os/migrate.env; set +a
export CORRECTION_DATABASE_URL="$DATABASE_URL"       # verify below needs it, and a new shell has lost §6's
cd "$REL/apps/api"
npx prisma migrate deploy; echo "exit $?"           # must be 0, ending "All migrations have been successfully applied."
npx prisma migrate status                            # "Database schema is up to date!"
```

Both may print a boxed Prisma notice, "Update available … npm i --save-dev prisma@latest". Ignore it, as with `npm ci`'s
notices: upgrading Prisma during a release replaces the engine the release was tested on. (Found in the third rehearsal.)

**If `migrate deploy` exits non-zero, stop.** Do not run it again, and do not try to repair the migration on the server.
The database is now part-migrated: `_prisma_migrations` names the failed migration with no `finished_at`. Roll back with
R1 (§10), and bring the error to Amir; the fix comes back through `develop`. (Found in the second rehearsal, where one
migration refused production's data.)

`20261109071500_utc_database_and_clinic_dates` runs `ALTER DATABASE nomed_os SET timezone TO 'UTC'` itself. The
cluster's `Asia/Shanghai` default stays as it is, and the database setting overrides it for every new session. Verify,
then finish the correction:

```bash
psql "$APP_URL" -tAX -c "SHOW timezone;"                                    # must print UTC
psql -h 127.0.0.1 -U postgres -d nomed_os -tAX -c "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL;"   # must print 0
cd "$REL" && node scripts/ops/timestamp-correction/correct-timestamps.mjs verify --rulings /root/rulings-deploy.json; echo "exit $?"
# every audited table's "shifted" band must be 0
psql -h 127.0.0.1 -U postgres -d nomed_os -tAX -c "SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = 'idempotent_requests';"   # must print t|t
psql -h 127.0.0.1 -U postgres -d nomed_os -tAX -c "SELECT count(*) FROM appointments a WHERE a.status = 'ARRIVED' AND NOT EXISTS (SELECT 1 FROM visits v WHERE v.appointment_id = a.id);"   # must print 0 (§1's second number moved to WAITING)
```

`idempotent_requests` (#311) is new and starts empty. The timestamp correction never sees it, because it is created by
the migration that runs after the correction. It is deliberately unaudited: each write it guards is audited where it lands.

## 8. Start, then verify

```bash
ln -sfn "$REL" <BASE>/current
# the web build goes where S3 says the web server reads it; for example:  rsync -a --delete "$REL/apps/web/dist/" <WEB ROOT>/
pm2 start <BASE>/ecosystem.config.cjs          # the definitions §3 wrote
pm2 save
date -u +%FT%TZ                               # downtime ends here; write it down
```

The checklist. Every line is an output to keep for the hand-back, not a box to tick:

1. `pm2 list`: both processes `online`, with a restart count that does not climb over two minutes.
2. `curl -fsS http://127.0.0.1:<PORT>/health` on the API itself, then `curl -fsS https://<SITE>/api/health` from outside
   the server, through the proxy that maps `/api/` onto the API. Both answer `{"status":"ok","database":"reachable"}`. On
   the API's own port `/api/health` is a 404 (found in the second rehearsal).
3. The commit: `cat <BASE>/current/DEPLOYED_COMMIT` equals `REL_SHA`, and the operator console's build line
   (`GET /platform/build`) shows the same.
4. `pm2 logs nomed-os-api --lines 50 --nostream`: no `refuses`, no `is required`, no stack trace.
5. RLS fails closed: `psql "$APP_URL" -tAX -c "SELECT count(*) FROM patients;"` prints **0**. With no
   tenant bound, the app role sees no rows. A non-zero count stops everything: roll back (§10).
6. The superuser URL is not in the API's environment (D4): `cat /proc/$(pm2 pid nomed-os-api)/environ | tr '\0' '\n' | grep -c '^DATABASE_URL='` prints 0.
7. Timestamps read right: sign in as a known user and open today's queue and a recent visit. Times match what the
   clinic remembers, not eight hours off. A recent receipt keeps its date and number.
8. The subscription report (`SERVER-SETUP.md` §11b): it acts on nothing until an operator confirms it. Read it in the
   console («تقرير الاشتراكات بعد التحديث»), or run `<BASE>/entrypoint.sh npm run subscription:pass -- report <operator phone>`.
   It must name only what §1's three queries predicted (suspensions, pauses, resumes). Fix anything else with Amir, then confirm:
   «أكِّد التقرير», or `... subscription:pass -- confirm <REL_SHA> <operator phone>`.
9. `pm2 logs clinic-os-outbound --lines 30 --nostream`: a pass every 30 seconds, each `outbound-messages` line with
   `failed=0`, and nothing under the `clinic-os-outbound-error.log` heading. That heading is the error log's file name and
   is always printed; it is not itself an error.
10. The web footer or build line shows `REL_SHA`'s first seven characters (the browser cache can hold the old one; check
    in a private window).
11. A dropped line is survived (#311). Signed in as a doctor on a visit, switch the browser to offline (developer tools,
    Network, "Offline"), type a line in the complaint, and see «انقطع الاتصال بالإنترنت…» at the top. Switch back online:
    the banner clears. **Keep the tab open until the notes section no longer shows its unsaved mark** (about two seconds).
    The autosave runs after its own short delay, and text not yet saved lives only in that tab. Then the line is saved once. As the superuser,
    `SELECT count(*) FROM idempotent_requests WHERE completed_at IS NOT NULL;` is above 0, which shows the proxy passed the
    `Idempotency-Key` header through (S5).
12. The staff attendance files are served as files (S3, #319): from outside, `curl -fsS -o /dev/null -w '%{http_code}
    %{content_type}\n' https://<SITE>/face-models/tiny_face_detector_model-weights_manifest.json` prints `200
    application/json`, and `https://<SITE>/w/x` answers 200 with the app's page. A `text/html` answer for the first is the
    app's fallback page standing in for a missing file, and the staff page could never recognise a face.

## 9. Cron entries

Root's crontab. Every job runs through the entrypoint, so it runs the release the API runs. `<ALERT>` is S7's command.
#319 adds one entry, the daily clearing of staff positions and selfies older than 90 days (`DEPLOY.md` §7d). It needs no
S8. `idempotent_requests` trims itself: each new keyed write deletes that user's rows older than a day, so no cleanup job
is needed.

```cron
# Backup: nightly, encrypted to age, off the machine (SERVER-SETUP §8). Needs S8; until then it stays commented out.
30 2 * * * set -a; . /etc/nomed-os/backup.env; set +a; cd <BASE>/current && node scripts/backup/backup.mjs >> /var/log/nomed-os/backup.log 2>&1 || <ALERT> "backup failed"
# Restore drill: nightly, into a scratch database, opening a restored attachment and team file (§9). Needs S8's private key, wherever Amir decides it lives.
30 3 * * * set -a; . /etc/nomed-os/drill.env; set +a; cd <BASE>/current && node scripts/backup/restore-drill.mjs >> /var/log/nomed-os/drill.log 2>&1 || <ALERT> "restore drill failed"
# Webhook dispatch: every minute, only while a clinic has a bot (§9b). Overlaps are safe: the database owns exactly-once.
* * * * * <BASE>/entrypoint.sh npm run webhook:dispatch >> /var/log/nomed-os/webhook.log 2>&1
# Branch limits: daily (§9c). Never deletes; a branch with a future booking is deferred.
15 3 * * * <BASE>/entrypoint.sh npm run branches:enforce-limits >> /var/log/nomed-os/branch-limits.log 2>&1
# Staff positions and selfies: daily, clearing what is older than 90 days (ATTENDANCE-DESIGN §9). The face flag and the enrolled photo stay.
45 3 * * * <BASE>/entrypoint.sh npm run attendance:positions >> /var/log/nomed-os/attendance-positions.log 2>&1
# Break-glass watch: every five minutes, alerting on any BREAK_GLASS_ACCESS row (§10, A09).
*/5 * * * * /usr/local/bin/nomed-os-break-glass-watch >> /var/log/nomed-os/audit-watch.log 2>&1
```

`/etc/nomed-os/backup.env` holds `BACKUP_DATABASE_URL` (the superuser URL), `BACKUP_AGE_RECIPIENT`, `BACKUP_S3_ENDPOINT`,
`BACKUP_S3_BUCKET` and `BACKUP_S3_REGION`, the bucket keys, `ATTACHMENTS_STORAGE_BACKEND=local`,
`ATTACHMENTS_STORAGE_ROOT` and `TEAM_MESSAGES_STORAGE_ROOT`. `drill.env` holds the same bucket settings, plus
`DRILL_DATABASE_URL`, `SOURCE_DATABASE_URL`, `DRILL_APP_DATABASE_URL` and `BACKUP_AGE_IDENTITY_FILE`. The host needs
`age` and the AWS CLI installed.

`/usr/local/bin/nomed-os-break-glass-watch` is `SERVER-SETUP.md` §10's script, with its `psql` line changed to
`psql -h 127.0.0.1 -U postgres -d nomed_os -qtAX -c ...`, so it reads as the superuser through `~root/.pgpass`.

**Prove each one fails before trusting it** (`SERVER-SETUP.md` §9, §10):
- a drill pointed at a truncated dump exits non-zero and the alert arrives;
- one break-glass use on a test clinic arrives as a message;
- a backup pointed at an empty attachments directory is refused by its size floor.

## 10. Rollback

Which path applies depends on how far the release got. Decide before the clinics open; once they have written data on
the new release, rolling back loses it.

**In either rollback, first remove §9's cron entries** if they were installed (`crontab -e`, delete every line §9 added). They
call the release's entrypoint and scripts, which the old release does not have: `branches:enforce-limits` and
`attendance:positions` do not exist in `60dbd01`. (Found in the second rehearsal.)

**R0: stopped before §6 `apply`.** The database is unchanged.
1. Restore the old `api.env` from `$B/api.env`.
2. **Before anything starts:** if §5 already rotated the passwords, put the new ones into that restored file's
   `APP_DATABASE_URL` and `DATABASE_URL`, with the editor. The old ones are burned (D1). The roles live in the cluster, not
   in the file, so the old file's passwords no longer authenticate; started on them, the old API cannot reach its database.
3. Put back the old start files and definitions. They were saved in §2 while stopped, so `resurrect` brings them back
   stopped, and the last command starts them (found in the rehearsal):

   ```bash
   cp -p "$B/entrypoint.sh" "$B/start.sh" <BASE>/
   pm2 delete nomed-os-api clinic-os-outbound      # "not found" is fine: §3 may already have deleted them
   cp -p "$B/pm2-dump.pm2" ~/.pm2/dump.pm2 && pm2 resurrect
   pm2 start nomed-os-api clinic-os-outbound && pm2 save
   ```
4. Check, as before the release: `pm2 list` shows both `online`, and `curl -fsS http://127.0.0.1:<PORT>/health` answers
   `{"status":"ok","database":"reachable"}`.

**R1: after `apply` or `migrate`, before the clinics open.** The schema is many releases ahead of `60dbd01`, and the old
code cannot run on it: there is no down-migration path back across 61 migrations. Restore the pre-release dump:

```bash
. /root/release-session.sh                         # $B, $STAMP and $COUNTS, which a new shell has lost (second rehearsal)
[ -n "$STAMP" ] && [ -n "$COUNTS" ] || echo "STOP: the session file lacks STAMP or COUNTS"
pm2 stop nomed-os-api clinic-os-outbound
psql -h 127.0.0.1 -U postgres -d postgres -c "ALTER DATABASE nomed_os RENAME TO \"nomed_os_failed_$STAMP\";"
createdb -h 127.0.0.1 -U postgres nomed_os
pg_restore -h 127.0.0.1 -U postgres -d nomed_os --exit-on-error "$B/nomed_os.dump"; echo "exit $?"   # must be 0
psql -h 127.0.0.1 -U postgres -d nomed_os -tAX -c "$COUNTS" | diff - "$B/counts-live.txt" && echo IDENTICAL
psql "$APP_URL" -tAX -c "SHOW timezone;"        # must print Asia/Shanghai again, which the old code expects
```

`$APP_URL` is the current file's URL: the role's password is the one §5 set, wherever the release stopped. The old file's
is burned.

The roles live in the cluster, so a restore into the same cluster finds them (`docs/DEPLOY.md` §7c covers a fresh
cluster, where the order matters). A database dump carries no `ALTER DATABASE` setting, so the restored database is back
on the cluster's `Asia/Shanghai`. Then put the old files back and start the old processes with **R0's steps 1 to 4**:
the old `api.env` with the new passwords in it, the old start files and definitions, the explicit start, and the check
against the old `/health`. Run §8's checks 5 and 7 after it. The renamed `nomed_os_failed_…` database stays for Amir to examine; it is dropped only on
his word. Its name is quoted, so it keeps `$STAMP`'s capitals and `dropdb "nomed_os_failed_$STAMP"` finds it (unquoted,
PostgreSQL folded it to lower case; found in the third rehearsal).

**R2: the clinics have already written data on the new release.** Not a runbook action. A restore erases a day of
clinical records, so call Amir: the answer is almost always a fix forward.

## 11. Rehearsals

### Rehearsal of 2026-11-21

Run by Claude in a throwaway Docker container on Amir's machine, local only. The release commit was `404a4c8` (#312).
Each section was executed as written, as Omar would, with no step skipped or reordered. Every defect was fixed in this
document and the step rerun from that point; this section is the record. Production's dump holds real patient data:
nothing from it was committed or copied out of the container, and only counts and timings are reported.

**The container, against Omar's facts**

| | Omar's server | The rehearsal |
|---|---|---|
| OS | Ubuntu 22.04 | Ubuntu 22.04.5 |
| PostgreSQL | 16.15, native | **16.16**, native (PGDG no longer offers 16.15) |
| Cluster `timezone` | `Asia/Shanghai` | `Asia/Shanghai` |
| Node, npm, pm2 | Node 24, pm2 in fork mode | Node 24.22.3, npm 11.19.1, pm2 7.1.2, fork mode |
| Processes | `nomed-os-api`, `clinic-os-outbound` | the same two names |
| Data | live | `nomed-full.dump` of 2026-11-08 with `clinic-roles.sql`; 60 tables, 0 attachment rows |
| `api.env` | production's | production's keys, every secret replaced by a rehearsal value |
| Deployed commit | `60dbd01` | `60dbd01`, running before §2 |

**Rehearsed on assumptions, because Omar's answers are not in yet**

| | Assumed in the rehearsal | Steps that depend on it |
|---|---|---|
| S1 | `entrypoint.sh` sources `api.env` and runs its argument; `start.sh` runs `npm run build` then `node dist/main.js`; the outbound worker is `npm run outbound:messages`, restarted by pm2 after each single pass | §2 save, §3, R0 |
| S2 | `<BASE>` = `/opt/nomed-os`, pm2 runs as root, the old checkout at `/opt/nomed-os/app` | every path |
| S3 | nginx serves the web build from `/var/www/nomed-os` and proxies `/api/` to the API | §8 |
| S4 | `NODE_ENV` set nowhere | §4 |
| S5 | nginx is the one proxy hop, so `TRUST_PROXY=1` | §4, §8 item 11 |
| S6 | Node 24 | §1 |
| S7, S8 | no alert channel, no off-site bucket | §9 (not reached) |
| — | the repository cloned from a git bundle of `origin`, not from GitHub | §1 |

**Discrepancies, each fixed in this document**

1. **§1.** `npm ci` suggests `npm audit fix --force`, which the runbook did not warn against. Now it says never.
2. **§2.** It promised an attachments archive above 1000 bytes. With no attachment rows the archive is 105 bytes, and
   correctly so. §2 now compares the archive with `SELECT count(*) FROM attachments`.
3. **§2, §3 and R0.** §3 gave only the target shape of the start files. It had no commands to replace the pm2
   definitions, and §8's `pm2 start <names>` would have restarted the *old* definitions. Nothing saved the old ones for
   rollback either. §2 now saves the old definitions and start files into `$B`; §3 writes an ecosystem file and deletes
   the old definitions; §8 starts from that file.
4. **§4.** The `OUTBOUND_INTERVAL_MS` row contradicted §3, which now sets it in the ecosystem file. Corrected. The
   `grep -c` comment showed short names where `grep` prints full paths.
5. **§5.** `psql "<APP_DATABASE_URL>"` fails with `invalid URI query parameter: "schema"`, because Prisma's
   `?schema=public` is not a libpq parameter. This affected §5, §7, §8 item 5 and R1. Every such check now uses `$APP_URL`,
   the URL without its query part.
6. **§5.** After `postgres` gets its new password, every new connection fails until `.pgpass` holds it. The runbook's
   single `psql` session avoids this; a dropped session does not. It now says so. (The rehearsal hit it by opening a second
   connection itself, which was a deviation, recorded here.)
7. **§6 onward.** Values set in §1 (`$REL`, `$PSQL`) and later (`$B`, `$APP_URL`) vanish with a dropped SSH session, and
   `cd "$REL"` then goes silently to the home directory. §1 now writes them to `/root/release-session.sh`; a new shell
   sources it. Proven in a clean shell.
8. **§6, the stop.** `propose` exited **3**, with one row unruled. `measure` exited **3** with either file, the committed one
   or the proposed one, on one `appointments.updated_at` "changed outside the audit trail".
   - **The cause, corrected after this record was first written.** That appointment has two UPDATE audit rows from one
     transaction, with the identical timestamp. The planner's query, `SELECT entity_id::text AS id, … ORDER BY entity_id,
     created_at, id`, ends on the output alias `id` (= `entity_id`), not on `audit_logs.id`. In PostgreSQL a bare `ORDER
     BY` name matching an output column means that column (shown: `… id` and `… id DESC` return the same order). So writes
     sharing an instant were not ordered at all. They came out as the scan and sort produced them, here with the later write
     first, which made the stored value look unexplained. The first draft of this item blamed the `id` order; that was wrong.
   - **This was a defect in the correction, not in the data. Fixed by the PR that follows** (`fix/timestamp-correction-chain-order`):
     writes of one instant follow their before-and-after chain, and the `ORDER BY` names `audit_logs`' own columns.
   - **Why #278 recorded "no unexplained values" on the same dump:**
     - **The tool:** `scripts/ops/timestamp-correction/` is byte-identical between #278's rehearsed commit (`80d4aeb`) and the
       rehearsal's `404a4c8`. The planner refactor inside #278 left the query, alias and all, unchanged.
     - **The dump:** #278 recorded no checksum. Its session log shows the same file and size, 1,875,319 bytes, dated
       2026-11-08 11:19:39; today's sha256 is `c91d1751e496a199407e23437a33dcd66092e98e0b3b0a20a09ff5d3d9428394`.
     - **The command:** #278's `rehearse.sh` ran `correct-timestamps.mjs measure --rulings rulings-production-2026-11.json`
       (sha256 `0b588b09…`, the same file measured here) from the Windows checkout. It ran against the stock `postgres:16`
       image started with `-c timezone=Asia/Singapore`, after `pg_restore -j 4` (parallel) and `ANALYZE`. This rehearsal
       restored serially on PostgreSQL 16.16 and did not analyse.
     - **Which of those differences made the tied pair come out in chain order then, and in reverse now, cannot be
       established.** The order was undefined in both runs. Either restore could have gone either way, and the image #278
       used can no longer be reproduced exactly.
   - The runbook behaved as written: exit 3 means stop and bring the report to Amir. The rehearsal stopped here.
   - Everything else in `measure` was as designed: an 8-hour offset from 9128 samples, and 0 receipts that would change day.
9. **R0.** It started the old processes before the new passwords were put into the restored `api.env`. And because §2
   saves the pm2 definitions while they are stopped, `pm2 resurrect` brought both back stopped: nothing served, and port
   3000 refused connections. R0 now puts the passwords in first and starts both explicitly. Rerun on the fixed text, it
   restored service: both online, the old API answering `{"status":"ok","database":"reachable"}`.

**Timings**

| Section | Seconds | |
|---|---|---|
| §1 (clinics open) | 42 | clone, both builds, pre-checks |
| §2 | 7, then 3 on the fixed text | stop, dump, restore check: IDENTICAL, 60 tables |
| §3, §4 | 0 each | |
| §5 | about 1 | passwords, `JWT_SECRET`, `nomed_os` NOLOGIN |
| §6 propose and measure | under 1 each | the stop |
| R0 | 45 (failed), then 46 | service restored |

- **Downtime, wall clock**, from `pm2 stop` at 14:33:54 UTC to service restored by R0 at 14:43:29: **9 min 35 s**. That
  includes about 4 minutes investigating the stop, and the two failed attempts.
- **The commands alone, on the fixed text:** about 50 seconds. Omar's typing and editing are not counted.

**Not reached, because the stop in §6 is the founder's to rule on:** §6 `apply`, §7 `migrate deploy`, the §8 checklist
(item 11 included), §9's cron jobs, and rollback R1. A second rehearsal runs them once the ordering is ruled on.

### Second rehearsal of 2026-11-21

A fresh container, built the same way, on the release commit `346d9c2` (#314, the correction's chain order). It ran from
15:46 to 16:03 UTC and was deleted afterwards. The dump, the secrets rule and the reporting rule are as in the first
rehearsal: counts and timings only.

**Omar's S1–S6:** no answers had arrived. Every assumption in the first rehearsal's table stands. In addition:
- the cron daemon was started by hand, as a server already runs one;
- the rehearsal blanked `SUBSCRIPTION_EXEMPT_PHONE_NUMBER_IDS`, because the real value sits with the secrets. Item 8's
  answer on production may therefore differ.

**The result: the release commit cannot be released. One of its migrations refuses production's data.**

- **§1 to §6 passed on the fixed text** (36 s with the clinics open; then 4, 0, 0, 0 and 2 s).
  - §6 on the fixed correction: `propose` exit 0, with **nothing unruled** and no disagreement. `measure` exit 0: an 8-hour
    offset from 9,128 samples, **0 unexplained**, 0 refused tables, 0 receipts that would change day. `apply` exit 0, with
    the same sha256.
  - `propose` ruled 48 rows where the committed file has 49. The one no longer needed is the `conversations.updated_at`
    row ruled on 2026-11-09. In chain order its audit trail explains it; the decision, shift, is the same.
- **§7 failed.** `migrate deploy` stopped on `20261118101500_consent_source` (#301): `Audit: refusing to write UPDATE on
  public.consents with no actor bound`.
  - Its `UPDATE consents SET source = …` binds no actor. Production has 5 consent rows; development and CI have none, so the
    trigger never fired there.
  - `20261120170900_search_key_without_lone_article` (#307) has the same gap. It would refuse next, on the 63 production
    patients whose Latin key holds "al" or "el".
  - The codebase's own pattern (`20260909190000_patient_file_number` and others) binds `system_actor_id()` around such an
    update. Fixing the two means editing migrations already applied on the dev, review and test databases (never on
    production). **That is the founder's call**, so it was not done.
  - The database was left part-migrated: 127 of 134 recorded, the failed one unfinished. R1 recovered it.
- **To rehearse everything after §7 anyway, a labelled local patch** added the system-actor binding to those two migrations,
  in the container's copy of the release only (not the release, and not committed). Then §2 to §9 ran again:
  - §7: all 61 migrations applied in **3.2 s**; schema up to date; `SHOW timezone` UTC; 134 recorded; `verify` 0 shifted
    across 76 tables; `idempotent_requests` RLS `t|t`.
  - **§8, the full checklist:**
    1. both processes online, 0 restarts;
    2. see discrepancy 2 below;
    3. `DEPLOYED_COMMIT` correct in the file and in the API's environment. `GET /platform/build` was not checked: it needs the
       operator's second factor;
    4. no refusals in the log;
    5. RLS 0;
    6. no `DATABASE_URL` in the API's environment;
    7. by stored values only: the sampled appointment moved exactly +8 h, and 0 receipts changed date. Whether the times match
       what the clinic remembers needs Omar and the clinic;
    8. the report named 2 resumes that §1 did not predict (discrepancy 3);
    9. a pass every 30 s, report-only, no error;
    10. the web bundle carries the commit;
    11. **passed**: signed in headless as the doctor of a draft visit (on a rehearsal password set in the throwaway), offline,
        typed. The banner showed after 237 ms, the text stayed, the banner cleared 41 ms after the line returned, and the line
        was **saved exactly once**, 1.9 s later. 11 of 11 keyed writes completed, so nginx passed `Idempotency-Key`. A first
        attempt closed the tab before the autosave fired and lost the line; that was the test's error, now written into
        item 11.
  - §9: the three entries that do not depend on S8 were installed and each run by hand, all exit 0. Cron then ran the
    webhook dispatch itself at 16:01:01. The backup and drill lines stay out until S8.
- **R1 was exercised twice**, after the failed migration (on the release commit) and after the full patched run. Both times
  on the fixed text: IDENTICAL row counts, `Asia/Shanghai` again, the old API online and answering, RLS 0, the sampled
  appointment back to its exact pre-release value, the failed database kept.

**Discrepancies, each fixed in this document**

1. **§7** said nothing about a failed `migrate deploy`. It now says stop, do not rerun or repair on the server, and roll
   back with R1. Its `verify` line also lost `CORRECTION_DATABASE_URL` in a new shell (`no PostgreSQL user name
   specified`); §7 now sets it again.
2. **§8 item 2:** `/api/health` on the API's own port is a 404. The API serves `/health`, and the proxy maps `/api/` onto it.
   R0's note that the new code's path is `/api/health` was wrong too. Both corrected.
3. **§8 item 8:** the report would resume the bot of the 2 active clinics paused today. §1's queries predicted suspensions
   and pauses, never resumes. §1 now lists the paused clinics, for Amir to confirm before the release; on the pre-release
   data that query counts the same 2.
4. **R1** lost `$STAMP` and `$COUNTS` in a new shell. The rename went to `nomed_os_failed_`, and the count comparison ran an
   empty query and reported all 60 tables missing. §2 now writes both to the session file, and R1 refuses to start without
   them.
5. **R1** read the app URL from the old `api.env`, whose password §5 burned (`password authentication failed`). It now uses
   the current URL, and hands over to R0's steps 1 to 4 for the old files and the start.
6. **R0 and R1** left §9's cron entries running against the old release. Both now remove them first.
7. **§8 item 11** did not say to wait for the save. It does now.

**Timings**

| | |
|---|---|
| §1 (clinics open) | 36 s |
| Downtime on the release commit | 15:48:26 → 15:52:14 UTC, **3 min 48 s**, ending on R1's recovery |
| Patched run: `pm2 stop` → serving | 15:52:55 → 15:53:27, **32 s** |
| Patched run: `pm2 stop` → the checklist passing | → 15:59:50, **6 min 55 s**. Mostly the headless driving of items 7 and 11, including the rerun of 11 |
| `migrate deploy`, 61 migrations | **3.2 s** |
| The correction (propose, measure, apply) | 2 s |
| R1 | 49 s, each time |

**Before a third rehearsal:** the founder's ruling on the two migrations. The class is wider than two files: any data
migration that writes existing rows of an audited table without binding an actor. It is caught only by real data, so the
fix should carry a guard that scans for it. (Done in #316: both migrations bind the system actor, and a guard keeps every
migration doing so.)

### Third rehearsal of 2026-11-27

A fresh container, built as before, on the release commit `bd91f5d` (#324). Nothing was patched: every section ran from
this document's text as it stood, with the placeholders filled as in the first rehearsal's table. It ran from 15:26 to
15:38 UTC; the container and its volumes were deleted afterwards. Same dump, secrets rule and reporting rule as before:
counts and timings only, and clinic names where §1 asks for them.

**Omar's S1–S8: still no answers.** Every assumption in the first rehearsal's table stands, as do the second's two
additions (cron started by hand, `SUBSCRIPTION_EXEMPT_PHONE_NUMBER_IDS` blank). Item 12 ran against the container's nginx
over plain HTTP. Whether Omar's web server serves `/face-models/` as files, answers `/w/<token>`, runs over HTTPS and sets
no blocking header (S3) is still unknown.

**What landed since the second rehearsal, and is covered above:** nine migrations (#317 to #323), the face models and
Leaflet in the web build (§1), office files, faces and selfies under the attachments root (§1), the tenth held template
`WHATSAPP_STAFF_LINK_TEMPLATE` (D3, §4), the attendance clearing cron (§9), the paused-clinics query (§1), and the
`Idempotency-Key` and `/api/health` proxy requirements (S5, §8 items 2 and 11). #324 made the restore drill check
attendance's faces and selfies, which its name-based discovery had missed.

**The result: §1 to R1 passed, and the release commit can be released on these assumptions.**
- **§1** (clinics open, 41 s): the commit matched, both builds exist, 7 face-model files, 3 Leaflet assets, both pre-checks
  0. No renewal is past and no first paid day is ahead. **Paused today: «عيادة النيل لطب الأسرة» and «مركز الشفاء للجلدية
  والتجميل»**, which item 8's report would then resume. Amir confirms before the release whether each should speak again.
- **§2:** IDENTICAL, 60 tables, 0 attachment rows. **§3, §4, §5:** as written (`f|f`, `nomed_os` NOLOGIN).
- **§6:** `propose` exit 0, 48 rows ruled, 0 unruled, 0 disagreeing. `measure` exit 0: 8 hours from 9,128 samples, 0
  unexplained, 0 refused, 0 receipts changing day. `apply` exit 0 with `measure`'s sha256.
- **§7:** **70 migrations in 5.8 s, then 5.4 s on the rerun**; 143 recorded; up to date; UTC; 0 unfinished; `verify` 0
  shifted across 101 tables; `idempotent_requests` `t|t`.
- **§8, the twelve items:**
  1. both online, 0 restarts over the checks;
  2. `/health` on :3000 and `/api/health` through nginx both `{"status":"ok","database":"reachable"}`;
  3. `DEPLOYED_COMMIT` right in the file and in the API's environment; `GET /platform/build` not checked (operator TOTP);
  4. no refusal in the log;
  5. RLS 0;
  6. no `DATABASE_URL` in the API's environment;
  7. by stored values: the sampled appointment moved exactly +8 h, 0 receipts changed date. What the clinic remembers needs
     Omar;
  8. the report names only the 2 resumes §1 listed;
  9. a pass every 30 s, `failed=0`, an empty error log;
  10. the web bundle carries the commit;
  11. **passed**: offline, the banner after 46 ms, the text kept, cleared 32 ms after the line returned, the line saved once
      2.4 s later, 3 keyed writes completed (49, 46 and 2,416 ms on the rerun, once again);
  12. the face-model manifest `200 application/json`, and `/w/x` `200 text/html`.
- **§9:** the four entries independent of S8 installed and each run by hand, all exit 0; cron then ran the webhook dispatch
  itself at 15:32:01. Backup and drill stay out until S8, so #324's coverage is proved by its tests, not by a drill here.
- **R1:** in a new shell, the cron lines removed first. IDENTICAL, `Asia/Shanghai`, the old API online and answering, RLS 0,
  the sampled appointment back to its exact value, the failed database kept.

**Discrepancies, each fixed in this document and rerun from §2 to R1**
1. **R1** renamed the database unquoted, so PostgreSQL folded `nomed_os_failed_20261127T152848Z` to lower case. A later
   `dropdb` with `$STAMP` from the session file would not find it. The name is now quoted. On the rerun it kept its capitals
   and was found by its exact name.
2. **§7:** Prisma prints a boxed "Update available … npm i --save-dev prisma@latest", which the runbook's warning about
   `npm ci`'s notices did not cover. §7 now says to ignore it.
3. **§8 item 9:** `pm2 logs` always prints a heading naming `clinic-os-outbound-error.log`, which reads as an error (the
   rehearsal's own check matched it). The item now says what a pass looks like (`failed=0`) and that the heading is a file
   name.

**Timings**

| | |
|---|---|
| Pre-release server built (not a runbook step) | 78 s |
| §1 (clinics open) | 41 s |
| Downtime, first run: `pm2 stop` → serving | 15:28:47 → 15:29:33 UTC, **46 s** |
| Downtime, rerun on the fixed text | 15:34:07 → 15:34:26 UTC, **19 s** |
| §2 / §6 / §7 | 6–7 s / 2–3 s / 7–8 s |
| `migrate deploy`, 70 migrations | 5.8 s, then 5.4 s |
| §8 start and scripted checks | 88–89 s, mostly the 65 s wait for item 9's passes |
| R1, with R0's steps 1 to 4 | 50 s, each time |

The first run's 46 s includes the rehearsal's own pauses to read each section's output before the next (from §6's end
at 15:29:01 to §8's start at 15:29:32, for 8 s of §7). The rerun chained the sections; the commands alone take about 19 s.
Omar's typing and editing are not counted in either.

**Note of 2026-11-28: §7 on the patient-import migration.** A quick check, not a rehearsal. #326 added
`20261127170000_patient_imports` after this rehearsal ran.
- **Setup:** a fresh container restored from the same dump on `Asia/Shanghai`, with the release at `cf1a026`
  (#326's head, the same tree as its merge `0b19dab`) cloned and its API dependencies installed. No old release, no pm2,
  no web build. §2 to §5 and §8 onward were not run.
- **§6 was run first,** as §7 requires (its `verify` reads the correction, and its migration pins UTC). `propose`,
  `measure` and `apply` exited 0: 0 unruled, 0 unexplained, 8 hours from 9,128 samples, the same sha256 at measure and
  apply.
- **§7, as written:**
  - `migrate deploy` exited 0 in 3.8 s, applying **71 migrations**, 144 recorded, `20261127170000_patient_imports` among
    them;
  - "Database schema is up to date!";
  - `SHOW timezone` UTC;
  - 0 unfinished;
  - `verify` exited 0, 0 shifted across 102 tables;
  - `idempotent_requests` `t|t`.
- **On the new columns:** all 209 patients kept `date_of_birth_estimated` false and `import_id` null. `patient_imports`
  has RLS `t|t` and 0 rows.
- **A first attempt was void.** The rehearsal's own setup had hidden a failed `npm ci`, so `propose` could not load `pg`,
  and `npx prisma` tried to fetch Prisma. The database was checked unchanged (73 migrations, `Asia/Shanghai`, no
  correction table) before the rerun. The container and its image were deleted afterwards.

**Second note of 2026-11-28: §6 and §7 on the release commit `19d1917`.** A quick check, run exactly as the note above:
- **Setup:** a fresh container, built from the same Dockerfile, restored from the same dump on `Asia/Shanghai`, with
  `19d1917` cloned and its API dependencies installed. Both installs were confirmed present before any step ran. The
  dump stood at 73 migrations. §2 to §5 and §8 onward were not run.
- **§1's new pre-check** printed `2|2`: two appointments ARRIVED on production, both with no visit.
- **§6:** `propose`, `measure` and `apply` exited 0: 0 unruled, 0 unexplained, 8 hours from 9,128 samples, the same
  sha256 at measure and apply.
- **§7, as written:**
  - `migrate deploy` exited 0 in 3.8 s, applying **73 migrations**, 146 recorded;
  - "Database schema is up to date!";
  - `SHOW timezone` UTC;
  - 0 unfinished;
  - `verify` exited 0, 0 shifted across 102 tables;
  - `idempotent_requests` `t|t`;
  - the new check printed 0 ARRIVED rows without a visit.
- **On what the two new migrations touched:**
  - The two ARRIVED rows are WAITING, waiting from their own arrival, updated by the system actor. Each has an audit
    entry ARRIVED → WAITING under it.
  - No `appointment_events` row was written, so nothing was queued to the bot or to WhatsApp.
  - All 7 existing prescription lines kept null units.
  - 209 patients, unchanged.
- The container and its image were deleted afterwards.

**Note of 2026-12-06: §6 and §7 on `8b441e2`.** A quick check, run exactly as the two notes above.
- **The release commit is now `cb525ed`, and the check stands for it.** The difference from the `8b441e2` checked here is
  #338: one statement in the web money formatter and its specs, and docs (#339 and the QA list). There is no migration
  and no server change, so no re-check is needed.
- **What changed since `19d1917`, from `git log` and the merged diff:** #328 to #337.
  - New migrations: none, in either `prisma/migrations` or `prisma/sql`.
  - `process.env` in application code: nothing new. The two names added to `SERVER_ENV`, `TEST_DB_RESET` and
    `FIXTURE_PHONE_SEQUENCE`, are development-only, set by the integration test harness (#336).
  - Cron or scheduled jobs: none added. The one new `setInterval` is the doctor's home polling in the browser.
  - Public assets: one font, `/fonts/cairo-700-arabic.woff2`. It sits beside the fonts the web build already served
    before `19d1917`, and §8 copies the whole build.
  - So S1 to S8 and §3 are unchanged.
- **Setup:** as before. A fresh container from the same Dockerfile, restored from the same dump on `Asia/Shanghai`, with
  `8b441e2` cloned from a bundle of `origin/develop` and its API dependencies installed. `pg` and `prisma` were confirmed
  present before any step ran. The dump stood at 73 migrations. §2 to §5 and §8 onward were not run.
- **§1's pre-check** printed `2|2`, as before.
- **§6** (3 s): `propose`, `measure` and `apply` exited 0. The results: 48 rows ruled, 0 unruled, 0 unexplained; 8 hours
  from 9,128 samples; the same sha256 at measure and apply.
- **§7** (12 s, as written):
  - `migrate deploy` exited 0 in 8.3 s, applying **73 migrations**, 146 recorded. That is slower than the 3.8 s on
    `19d1917`, on the same dump and the same 73 migrations. It ran on a laptop straight after a full test gate, and it is
    not a measure of the server;
  - "Database schema is up to date!";
  - `SHOW timezone` UTC;
  - 0 unfinished;
  - 0 ARRIVED rows without a visit;
  - `verify` exited 0, 0 shifted across 102 tables;
  - `idempotent_requests` `t|t`.
- **On what the migrations touched:** the same as on `19d1917`.
  - The two ARRIVED rows are WAITING from their own arrival, under the system actor, each with its ARRIVED → WAITING audit
    entry.
  - No `appointment_events` row.
  - 7 prescription lines with null units.
  - 209 patients.
- Only counts and timings left the container. The container and its image were deleted afterwards.

## 12. Hand back this evidence

The outputs themselves, not a note that each step ran:
1. The two downtime times (§2, §8).
2. `ls -l $B`, and the `IDENTICAL` line with the table count.
3. The `exit` lines and `rulingsSha256` from propose, measure, apply and verify, and verify's per-table bands.
4. The `migrate deploy` tail and `migrate status`.
5. Checklist items 1–12 from §8.
6. The deployed commit, and the `deployed/production/<stamp>` tag Amir pushes from his own machine (`SERVER-SETUP.md` §11).
   The server holds no credential that can write to the repository.

## 13. Known items left for after rollout

The QA findings of 2026-11-28 that this release does not close are listed in `docs/QA-2026-11-28.md`, each with its state.
One is named here, because Omar or Amir will meet it on the day:
- **The paused clinics.** §1's third query lists every active clinic whose bot is paused today, and §8 item 8's
  subscription pass resumes each one unless its first paid day is still ahead. On the dump that is «عيادة النيل لطب
  الأسرة» and «مركز الشفاء للجلدية والتجميل». Whether each should speak again is Amir's decision, not the release's.
  If it is not made by the day, the pass resumes them as written.
