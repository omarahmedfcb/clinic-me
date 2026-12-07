# Release runbook — the pm2 server, native PostgreSQL

Omar executes this, top to bottom, with the clinics closed. Every step says what to run and what it must print; a
different answer **stops the release** and goes back to Amir with the output. It is the pm2 form of
`docs/SERVER-SETUP.md` §11 and §11b. Those are written for Docker Compose; where the two differ for this server, this
document wins.

**The server as Omar described it (2026-11, and S1 to S6 on 2026-12-07):** pm2, as the user `deploy`, runs two
fork-mode processes from `/home/deploy/clinic-me`: `nomed-os-api` through `apps/api/entrypoint.sh`, and
`clinic-os-outbound` running `npm run outbound:messages`. nginx fronts the API on `api.nomed-os.com`; the web is on
Vercel. PostgreSQL 16.15 runs natively on Ubuntu 22.04 at `127.0.0.1:5432`, database `nomed_os`, superuser `postgres`, cluster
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

**Three questions first, before anything else in this runbook.** Omar answers them with the output, not from memory.

| # | Question | What Omar sends back | Why |
|---|---|---|---|
| Q1 | Which branch or commit does Vercel build production from, and is automatic production deployment on push enabled? | The branch named as Production Branch in the project's Git settings, and the commit of the deployment serving production now. Then **yes or no** for automatic deployment on push | **The web must not move before the API does.** The release's web calls endpoints the old API lacks. If automatic deployment is on, Omar **turns it off today, or pins production to the deployment serving now**, and sends back which he did. Production then changes only when §8 promotes the release commit |
| Q2 | Where does `start.sh` live? | Its full path, and the `pm_exec_path` and `pm_cwd` that `sudo -iu deploy pm2 jlist` shows for both processes, with the values of `env` left out | S1 says pm2 never runs it, but its folder was not stated. §2 then backs up the files pm2 really runs |
| Q3 | Does root have Node 24.21.0? | The output of `sudo -i bash -c 'command -v node; node -v; npm -v'` | §6 and §7 run `node` as root. If root has no Node, or a different one, that is settled before the day, not at §1's check |

Nothing below is guessed in the steps. S1 to S6 were answered by Omar on 2026-12-07, and the steps use the answers. S7
and S8 are still open; each says exactly what Omar sends back.

| # | Asked | Omar's answer, and what follows from it |
|---|---|---|
| S1 | The start files and the pm2 definitions | pm2 runs the API through `/home/deploy/clinic-me/apps/api/entrypoint.sh`, which sources `/etc/nomed-os/api.env` and runs `exec node dist/main.js`. `start.sh` runs `npm run build` and then `entrypoint.sh`, but pm2 does not use it. The worker runs `npm run outbound:messages` from the same folder. So nothing builds on start today; §3 still moves both processes to a release directory and one entrypoint, so both carry the release's commit |
| S2 | Where releases live, and the pm2 user | pm2 runs as **`deploy`**; the current code is `/home/deploy/clinic-me`. **`BASE` is `/home/deploy/nomed-os`**, with `releases/<short sha>` and the `current` symlink (D6). `/home/deploy/clinic-me` is **left untouched** until R0 (§10) is no longer needed, because R0 starts the old processes from it |
| S3 | How the web is served | **Vercel**, with `/api/*` rewritten to `https://api.nomed-os.com`. The founder has decided this stays. §3a gives the `vercel.json`: the rewrite, the app's fallback page for `/w/<token>` and every client route, `/face-models/` as real files, and no header that blocks the camera or location. Vercel serves HTTPS, which the camera and location need |
| S4 | `NODE_ENV` today | **Unset everywhere.** So today's API runs none of its production-only refusals. §3's ecosystem file sets `NODE_ENV=production` for both processes, and §4 adds it to `api.env` for the cron jobs. Expect the API to refuse to start on anything §4 leaves out; §8 item 4 reads the log for exactly that |
| S5 | The reverse proxy | **nginx** on `api.nomed-os.com`, with a Certbot certificate, proxying to `127.0.0.1:3000`. Browser requests arrive through Vercel and then nginx; the WhatsApp webhook through nginx only. Today's body limit is **1 MB**, and 25 MB for the webhook, which refuses every attachment above 1 MB. §3a replaces the server block: `client_max_body_size 25m` everywhere, `Idempotency-Key` and the original `Host` passed through, `/health` uncached |
| S6 | `node -v`, `npm -v` | **v24.21.0, npm 11.19.0. Supported.** The repository's `engines` (root, `apps/api`, `apps/web`) require Node `>=24` and npm `>=11.19.0 <12`, and both `.npmrc` files set `engine-strict`; CI runs Node 24. npm 11.19.0 is exactly the lowest version allowed, so **do not downgrade npm**, and do not move to npm 12 |
| S7 | **Open.** How an alert reaches Amir's phone | **A Telegram group, through a bot; Omar creates both.** Omar creates the bot with @BotFather, creates a group with Amir in it, and adds the bot. On the server he writes `/etc/nomed-os/alert.env` (root, 600) holding `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`, and `/usr/local/bin/nomed-os-alert` (root, 755), which sources that file and sends its first argument: `curl -fsS -o /dev/null --data-urlencode "chat_id=$TELEGRAM_CHAT_ID" --data-urlencode "text=$(hostname): $1" "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/sendMessage"`. **Omar sends back:** the group's name; the output of `/usr/local/bin/nomed-os-alert "test from the server"; echo "exit $?"`, which must print `exit 0`; and Amir confirms the message arrived on his phone. **Never the bot token**: it stays in `alert.env`. `<ALERT>` in §9 is then `/usr/local/bin/nomed-os-alert` |
| S8 | **Open.** The off-site backup | **An S3-compatible bucket in Egypt or, if none is offered, the nearest region; dumps encrypted to age before they leave.** **Omar sends back:** the provider, the region, the endpoint URL and the bucket name; and the output of `aws s3 ls "s3://<bucket>" --endpoint-url <endpoint>; echo "exit $?"` run with the keys from `/etc/nomed-os/backup.env` (root, 600), which must print `exit 0`. **Never the keys**: they stay in `backup.env`. Amir makes the age key pair on his own machine and sends Omar **only the public half** (`age1…`), which becomes `BACKUP_AGE_RECIPIENT`. Until both exist, §9's backup and drill lines stay commented out and the release relies on §2's local dump |

**`TRUST_PROXY=1`, with §3a's nginx block.** Express reads `req.ip` from `X-Forwarded-For` counting trusted hops from
the right, so with nginx merely appending, `2` gives browser traffic its real visitor but lets anyone calling
`api.nomed-os.com` directly choose their own address (a forged audit IP and a fresh login-throttle bucket per request),
and `1` gives every clinic Vercel's address. §3a's nginx therefore writes exactly one address into the header: the
visitor's, as Vercel sent it, only when the request carries a secret that only Vercel adds (Vercel publishes no egress
ranges to allow-list instead), and the caller's own connection address otherwise, so `1` yields the real client on both
paths and nothing a caller sends can change it. How Vercel adds the secret, the pre-check that proves it, and the
fallback if it does not arrive are in §3a.
| D1 | **Database password rotation, recommended as part of this release.** `api.env` was copied off the server for the rehearsal (`C:\dev\prod-rehearsal\api.env`), so its `postgres` and `clinic_os_app` passwords have left the machine. `docs/DEPLOY.md` §8: a value that has left is burned. §5 rotates both during the downtime | |
| D2 | The other secrets in that file, one by one: `JWT_SECRET` (rotating ends every session, which costs nothing during a release), `SLOT_TOKEN_SECRET` (short-lived booking tokens only), `OPENAI_API_KEY` and `WHATSAPP_ACCESS_TOKEN` (rotated at the provider), `BOT_CREDENTIAL_SECRET` (the bot side must change too). **Never `WHATSAPP_ENCRYPTION_KEY` in this release**: it decrypts the stored WhatsApp connection tokens, and changing it without a re-encryption step makes every clinic's connection unreadable | |
| D3 | The WhatsApp template names. Each held message stays unsent, waiting rather than failing, until its variable names the template Meta approved. Leave every one **unset** at this release unless Meta has approved it: `WHATSAPP_BOOKING_CONFIRMED_TEMPLATE`, `WHATSAPP_DOCTOR_DAY_OFF_TEMPLATE`, `WHATSAPP_PATIENT_SHEET_TEMPLATE`, `WHATSAPP_VACCINE_DUE_TEMPLATE`, `WHATSAPP_STAFF_LINK_TEMPLATE` (the staff attendance link, #319), and `WHATSAPP_OPT_OUT_TEMPLATES=approved` only once the opt-out versions are approved | The names Meta approves may differ from the proposed ones |
| D4 | Split `DATABASE_URL` out of `api.env` (recommended). Today the API process sources a file that holds the superuser URL, so the long-running process carries a connection string that bypasses every RLS policy. The code never reads it, but `DEPLOY.md` §8 forbids the process holding it. Proposed: `/etc/nomed-os/migrate.env` (root, 600) holds `DATABASE_URL` and is read only by §6 and §7 | |
| D5 | The `nomed_os` role. It can log in, owns nothing in the dump (806 objects are owned by `postgres`, 63 by `clinic_os_definer`), and nothing in `develop` uses it. Proposed: `ALTER ROLE nomed_os NOLOGIN` after confirming nothing on the server connects as it | |
| D6 | Release directories (recommended) or build in place. Proposed: each release is a fresh checkout in `/home/deploy/nomed-os/releases/<short sha>`, built **before** the downtime, with `/home/deploy/nomed-os/current` a symlink pm2 runs from. Downtime is then the database work only, and rolling back the code is moving the symlink back | |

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
- **D6 — yes.** Release directories under `/home/deploy/nomed-os/releases/`, built before the downtime, with `/home/deploy/nomed-os/current` the
  symlink pm2 runs from.

---

## 1. Before the downtime: prepare the release (clinics still open)

Omar runs this runbook as root. **Every `pm2` command runs as `deploy`** (S2): type it as `sudo -iu deploy pm2 …`, as
written below, so it reaches deploy's pm2 and not an empty one of root's. The release is cloned and built as `deploy` too,
so the files pm2 runs belong to it. §6 and §7 run `node` as root, so first:

```bash
node -v; npm -v                          # as root: v24.21.0 and 11.19.0. Anything else, or "not found": stop, tell Amir
sudo -iu deploy bash -c 'node -v; npm -v'   # the same two lines
install -d -o deploy -g deploy -m 755 /home/deploy/nomed-os /home/deploy/nomed-os/releases
```

```bash
REL_SHA=<the full 40-character release commit, from Amir>
REL=/home/deploy/nomed-os/releases/${REL_SHA:0:7}
# The values every later section uses, kept for a new shell: after an SSH drop, run `. /root/release-session.sh` first.
install -m 600 /dev/null /root/release-session.sh
cat >> /root/release-session.sh <<SESSION
REL_SHA=$REL_SHA
REL=$REL
PSQL="psql -h 127.0.0.1 -U postgres -d nomed_os -tAX"
APP_URL=\$(sed -nE 's/^APP_DATABASE_URL="?([^"?]*).*/\1/p' /etc/nomed-os/api.env)
SESSION
sudo -iu deploy git clone --no-checkout <repository URL> "$REL"
sudo -iu deploy bash -c "cd '$REL' && git checkout --detach '$REL_SHA' && git rev-parse HEAD | tee DEPLOYED_COMMIT"   # must print REL_SHA exactly

# The build is a deploy step, never a start step: a process that compiles on start runs whatever the
# checkout holds at that moment, and the commit it reports is not the one it built (docs/DEPLOY.md §1).
sudo -iu deploy bash -c "cd '$REL/apps/api' && npm ci && npx prisma generate && npm run build"
ls -l "$REL/apps/api/dist/main.js"     # must exist
```

The web is not built here: Vercel builds it from the release commit (§3a, §8).

`npm ci` ends with funding and audit notices, including the suggestion `npm audit fix --force`. Ignore them all, and
**never run `npm audit fix --force`**: it rewrites pinned versions the release was tested on (`docs/DEPLOY.md` §8). Found in
the rehearsal.

Create the team-messages store (`TEAM_MESSAGES_STORAGE_ROOT`): its own directory, never inside the attachments root, and
never under anything the web server serves.

```bash
install -d -m 700 -o deploy -g deploy /var/lib/nomed-os/team-messages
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

### The five front-door pre-checks (days before, after §3a's nginx block and `vercel.json` are live)

§3a's nginx block and `vercel.json` work with today's API too, so Omar puts them live first and then runs these from his
own machine, not the server. The answers go to Amir before the day; a wrong one is fixed before the day, not during it.
They need a doctor account Amir names; the password is typed at the prompt, never on a command line.

```bash
WEB=https://<the web's domain on Vercel>
read -rp "doctor phone: " ID; read -rsp "password: " PW; echo
LOGIN="{\"identifier\":\"$ID\",\"password\":\"$PW\",\"rememberMe\":true}"; unset PW
J=$(mktemp); curl -fsS -c "$J" -H 'content-type: application/json' --data-binary @- "$WEB/api/auth/login" <<<"$LOGIN" \
  | sed -nE 's/.*"accessToken":"([^"]+)".*/\1/p' > "$J.token"; unset LOGIN
wc -c < "$J.token"                     # above 100: signed in
```

**1. A large upload passes both doors.** The app accepts attachments up to 10 MiB (`MAX_ATTACHMENT_BYTES`), so the test
sends 11 MB to a patient that does not exist. The API reads the body up to its own limit and refuses it, so its own
answer proves Vercel and nginx carried at least 10 MiB, and **nothing is written**: a real upload would leave an
attachment that can never be deleted.

```bash
head -c 11000000 /dev/urandom > "$J.bin"
curl -sS -o "$J.answer" -w '%{http_code} %{content_type}\n' -H "Authorization: Bearer $(cat "$J.token")" \
  -F "file=@$J.bin;type=application/pdf" "$WEB/api/patients/00000000-0000-0000-0000-000000000000/attachments"
cat "$J.answer"
```

- **Expected:** `413 application/json…`, and a body naming `File too large`. That is the API's refusal.
- **`413 text/html`**, a page reading `413 Request Entity Too Large`: nginx still has the 1 MB limit. §3a is not live.
- **Any Vercel error** (a Vercel error page, `FUNCTION_PAYLOAD_TOO_LARGE`, `ROUTER_EXTERNAL_TARGET_ERROR`): Vercel is
  limiting the body. Its documentation names only one body limit, 4.5 MB for Vercel Functions ("Vercel Functions accept
  request bodies up to 4.5 MB by default", vercel.com/docs/functions/limitations). It names no body limit for a rewrite
  to an external origin, only a 120-second timeout for one (vercel.com/docs/limits), so only this test can say. If
  Vercel refuses, the fallback is for the web to send attachments straight to `https://api.nomed-os.com`. That is a
  change on `develop` (the upload address, and `CORS_ORIGINS` set to the web's domain), so it goes to Amir. It is not a
  server edit.

**2. `/w/<token>`, `/face-models/` and `/api/health` answer correctly through Vercel.**

```bash
curl -sS -o /dev/null -w '%{http_code} %{content_type}\n' "$WEB/face-models/tiny_face_detector_model-weights_manifest.json"  # 200 application/json
curl -sSI "$WEB/face-models/tiny_face_detector_model.bin" | grep -iE '^(HTTP|content-type|cache-control)'
# HTTP/2 200, content-type application/octet-stream, cache-control public, max-age=2592000
curl -sS -o /dev/null -w '%{http_code}\n' "$WEB/face-models/no-such-file.json"     # 404, never 200: a missing model is not the app's page
curl -sS -w '\n%{http_code}\n' "$WEB/w/precheck" | grep -cE '<div id="root">|^200$'  # 2: the app's page, with 200
curl -sS -w '\n%{http_code}\n' "$WEB/queue" | grep -cE '<div id="root">|^200$'      # 2: any client route, the same
for i in 1 2; do curl -sSI "$WEB/api/health" | grep -iE '^(HTTP|cache-control|x-vercel-cache)'; done
# both: HTTP/2 200, cache-control no-store, and x-vercel-cache never HIT
```

**3. The camera and location prompts appear on the staff attendance page.** An admin copies one staff member's
attendance link (it opens `/w/<token>`). Open it on a phone, over mobile data, not office Wi-Fi. The browser must ask
for the camera and for the location. **Stop at the prompts: do not complete a check-in.** Then:

```bash
curl -sSI "$WEB/w/precheck" | grep -i '^permissions-policy'   # camera=(self), geolocation=(self)
```

A page that never asks, or a policy line reading `camera=()` or `geolocation=()`, means a header blocks them; §3a's
`vercel.json` must be the one live.

**4. The refresh, timed through Vercel and direct to nginx.** It explains the reported hang with numbers rather than a
guess. There are five refreshes each way, each with the token the last one returned. The two `401` lines are refreshes
with no token: the same path with no session work behind it.

```bash
for i in 1 2 3 4 5; do curl -sS -b "$J" -c "$J" -o /dev/null -w "vercel %{http_code} %{time_total}s\n" -X POST "$WEB/api/auth/refresh"; done
R=$(awk '$6=="clinic_os_refresh"{print $7}' "$J")
for i in 1 2 3 4 5; do
  curl -sS -D "$J.h" -o /dev/null -w "direct %{http_code} %{time_total}s\n" -X POST -H "Cookie: clinic_os_refresh=$R" https://api.nomed-os.com/auth/refresh
  R=$(sed -nE 's/^set-cookie: clinic_os_refresh=([^;]*).*/\1/Ip' "$J.h" | tr -d '\r')
done
curl -sS -o /dev/null -w "vercel, no token %{http_code} %{time_total}s\n" -X POST "$WEB/api/auth/refresh"
curl -sS -o /dev/null -w "direct, no token %{http_code} %{time_total}s\n" -X POST https://api.nomed-os.com/auth/refresh
curl -sS -o /dev/null -X POST -H "Cookie: clinic_os_refresh=$R" https://api.nomed-os.com/auth/logout; rm -f "$J" "$J".*
```

Record all twelve lines. Every refresh must be `200`, and both no-token lines `401`. Reading them:
- Vercel slow and direct fast: the delay is on Vercel's leg.
- Both slow, while the no-token lines are fast: the delay is in the API's refresh or its database.
- Everything slow: the delay is the server's network or nginx.

**5. Vercel's secret arrives, and a forged address does not.** The first request goes through Vercel; the second goes
direct to nginx with a forged `X-Forwarded-For` and a wrong secret. Each is tagged by its user agent:

```bash
curl -s https://ifconfig.me; echo                    # this machine's public address: write it down as MINE
curl -sS -o /dev/null -w '%{http_code}\n' -A precheck-5-vercel "$WEB/api/health"
curl -sS -o /dev/null -w '%{http_code}\n' -A precheck-5-direct -H 'X-Forwarded-For: 203.0.113.9' -H 'X-Origin-Secret: wrong' https://api.nomed-os.com/health
```

Then on the server:

```bash
grep -E 'ua="precheck-5-(vercel|direct)"' /var/log/nginx/nomed-api-address.log | tail -2
```

- **The `vercel` line:** `remote=` is not MINE, because it is Vercel's own connection. `api_sees=` **is MINE**, so the
  secret arrived and nginx passed on the visitor's address.
- **The `direct` line:** `remote=` is MINE, `api_sees=` is MINE, and `xff=` shows the forged `203.0.113.9`. nginx
  dropped it: the API would never see it.
- **A `vercel` line whose `api_sees=` equals its `remote=`** means the secret did not arrive. Check that
  `ORIGIN_SECRET` is set for Production in Vercel and that the deployment was rebuilt after it was set. If it still
  fails, §3a's fallback applies, and it goes to Amir before the day.
- **A `direct` line whose `api_sees=` is `203.0.113.9`** means the map is wrong. Stop.

## 2. Stop both processes, then back up and prove the backup

Downtime starts here. Write the time down.

```bash
date -u +%FT%TZ
sudo -iu deploy pm2 stop nomed-os-api clinic-os-outbound
sudo -iu deploy pm2 list        # both must show "stopped"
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
# the old process definitions, which rollback R0 puts back, and a copy of the old start files, which stay where they are:
sudo -iu deploy pm2 save && cp -p /home/deploy/.pm2/dump.pm2 "$B/pm2-dump.pm2"
cp -p /home/deploy/clinic-me/apps/api/entrypoint.sh "$B/"     # start.sh is not copied: pm2 never runs it (S1)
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
# /home/deploy/nomed-os/entrypoint.sh: run a command from the current release with the server's environment.
set -euo pipefail
set -a; . /etc/nomed-os/api.env; set +a
REL=$(readlink -f /home/deploy/nomed-os/current)
export DEPLOYED_COMMIT=$(cat "$REL/DEPLOYED_COMMIT")   # from the release that was built, never from api.env
cd "$REL/apps/api"
exec "$@"
```

- `nomed-os-api` runs `/home/deploy/nomed-os/entrypoint.sh node dist/main.js`, with no build.
- `clinic-os-outbound` runs `/home/deploy/nomed-os/entrypoint.sh npm run outbound:messages`, with `OUTBOUND_INTERVAL_MS=30000`. It also
  runs the subscription pass. It must start from the same entrypoint, so it carries the same `DEPLOYED_COMMIT` as the API;
  otherwise the post-deploy report in §8 never matches.
- The cron jobs in §9 call the same entrypoint, so they run the release the API runs.

The commands. The old pm2 definitions and the old `entrypoint.sh` are already in `$B` (§2), and nothing under
`/home/deploy/clinic-me` is changed. Write the entrypoint above to `/home/deploy/nomed-os/entrypoint.sh` with the editor, and the
processes to an ecosystem file: the API and the worker are two separate pm2 processes, both with
`NODE_ENV=production` (S4). Then drop the old definitions; both processes are stopped, so nothing is interrupted:

```bash
chown deploy:deploy /home/deploy/nomed-os/entrypoint.sh && chmod 755 /home/deploy/nomed-os/entrypoint.sh
install -o deploy -g deploy -m 644 /dev/null /home/deploy/nomed-os/ecosystem.config.cjs
cat > /home/deploy/nomed-os/ecosystem.config.cjs <<'JS'
module.exports = { apps: [
  { name: "nomed-os-api", script: "/home/deploy/nomed-os/entrypoint.sh", args: "node dist/main.js", interpreter: "bash",
    cwd: "/home/deploy/nomed-os", exec_mode: "fork", instances: 1, autorestart: true,
    env: { NODE_ENV: "production" } },
  { name: "clinic-os-outbound", script: "/home/deploy/nomed-os/entrypoint.sh", args: "npm run outbound:messages", interpreter: "bash",
    cwd: "/home/deploy/nomed-os", exec_mode: "fork", instances: 1, autorestart: true,
    env: { NODE_ENV: "production", OUTBOUND_INTERVAL_MS: "30000" } },
] };
JS
sudo -iu deploy pm2 delete nomed-os-api clinic-os-outbound
sudo -iu deploy pm2 list        # must list neither
```

`NODE_ENV` is set here and in `api.env` (§4): here so pm2 starts both processes with it, and in `api.env` so the cron
jobs in §9, which also source that file, run as production too.

## 3a. The two front doors: nginx for `api.nomed-os.com`, `vercel.json` for the web

Both can go live **days before** the release: they work with today's API, and the five pre-checks in §1 test them.
Today's API has no `TRUST_PROXY`, so it ignores the forwarded address until §4 sets it.

**The origin secret.** Generate it once, with `openssl rand -hex 32`. It goes in two places and nowhere else: Vercel's
project environment variables as `ORIGIN_SECRET` (Production), and the nginx map file below. It is never committed and
never sent in a message.

**How Vercel adds it.** A plain `rewrites` entry cannot add a request header. A `routes` entry with a `request.headers`
transform can, and it is the mechanism Vercel documents for exactly this case. The rewrites page
(vercel.com/docs/rewrites, under "Restricting your origin to Vercel traffic") says: "have Vercel attach a secret request
header on every rewrite, then check that header at your origin", and "Use a `routes` transform to set the header on
requests that you rewrite to your origin". Its example is the `/api` route in the `vercel.json` below, with an external
`dest`.
- **No Vercel-signed header exists for this.** None is documented for external rewrites: `x-vercel-signature` is for
  webhooks and drains, and OIDC tokens are for builds and functions.
- **Middleware is not used.** Vercel's Routing Middleware documents no rewrite to an external origin that adds a request
  header. It needs a new package, `@vercel/functions`. And it caps the request body at 4 MB ("Maximum request body
  length", vercel.com/docs/routing-middleware), below the app's 10 MiB attachments.
- **What the documentation leaves open.** It never says in so many words that the header reaches the external origin.
  It also disagrees with itself on whether `set` replaces a value a visitor sent. The second cannot weaken the check,
  because a visitor without the secret cannot match it. The first is what **pre-check 5 (§1) proves** before the day.

**If pre-check 5 fails, the fallback.**
- `TRUST_PROXY` stays `1` and the nginx map stays as written. Every request through Vercel then reaches the API with
  Vercel's address, and that is what the clinics' audit and session rows record.
- **The refresh is safe:** it is limited per session (QA B3).
- **Two limits are still per address, so the fallback is not ready on its own:**
  - sign-in: 60 attempts per 15 minutes per address (`auth-throttle.ts`);
  - the staff attendance link: 30 a minute per address (`staff-link-throttle.ts`).
- Behind Vercel, clinics share Vercel's addresses, so a busy morning across clinics could exhaust the sign-in bucket and
  refuse sign-ins. With the fallback, those two limits need another key first. That is a pull request on `develop`, and
  Amir's decision, before the day.

**nginx.** Replace the `api.nomed-os.com` server block with this one. Keep the `ssl_certificate` and `include` lines
exactly as Certbot wrote them in the current block.

```nginx
# /etc/nginx/conf.d/nomed-os-origin-secret.conf (root, 600). The address the API is told: the visitor's, as Vercel
# sent it, only when the request carries Vercel's secret; otherwise the connection's own address. TRUST_PROXY=1 (§0).
map $http_x_origin_secret $nomed_client_address {
    default              $remote_addr;
    "<ORIGIN_SECRET>"    $http_x_forwarded_for;
}
# One line per request: the address nginx tells the API, beside what arrived. Pre-check 5 reads it; the secret is never logged.
log_format nomed_address '$time_iso8601 remote=$remote_addr api_sees=$nomed_client_address xff="$http_x_forwarded_for" ua="$http_user_agent" "$request"';
```

```nginx
server {
    listen 443 ssl;
    server_name api.nomed-os.com;
    # ssl_certificate, ssl_certificate_key and the two Certbot include/dhparam lines: as they are today.

    access_log /var/log/nginx/nomed-api-address.log nomed_address;
    client_max_body_size 25m;          # everything: attachments (10 MiB) and the WhatsApp webhook (25 MB)
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host              $host;                    # the original Host, unchanged
    proxy_set_header X-Forwarded-For   $nomed_client_address;    # one address, never what a caller appended
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Origin-Secret   "";                       # the secret stops here; the API never sees it
    proxy_read_timeout 120s;
    # Idempotency-Key, Authorization, Cookie and every other request header pass through untouched.
    # No add_header Permissions-Policy here: the pages are served by Vercel, and nothing here may block the camera or location.

    location = /health {                # what the browser's /api/health becomes after Vercel removes /api
        proxy_pass http://127.0.0.1:3000;
        proxy_no_cache 1;
        proxy_cache_bypass 1;
        add_header Cache-Control "no-store" always;
    }
    location / {
        proxy_pass http://127.0.0.1:3000;
    }
}
server {
    listen 80;
    server_name api.nomed-os.com;
    return 301 https://$host$request_uri;
}
```

```bash
nginx -t && systemctl reload nginx                   # "syntax is ok", "test is successful"
curl -sS -o /dev/null -w '%{http_code}\n' https://api.nomed-os.com/health   # 200
```

The `no-store` on `/health` matters twice: nginx never caches it, and Vercel honours an upstream `Cache-Control` on
external rewrites (vercel.com/docs/rewrites), so Vercel never caches it either. The web app probes `/api/health` to learn
the line is back (#311); a cached answer would say "back" while it is not.

**`vercel.json`.** This replaces `apps/web/vercel.json` for the release. It is written here, not committed by this pull
request, so a docs merge cannot change the live web before the day. The `/api` rewrite keeps today's shape, which
removes the `/api` prefix: the API serves `/health`, not `/api/health`. It adds the secret header that nginx checks.

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "buildCommand": "VITE_BUILD_COMMIT=$VERCEL_GIT_COMMIT_SHA VITE_BUILD_BRANCH=$VERCEL_GIT_COMMIT_REF npm run build",
  "routes": [
    {
      "src": "/api/(.*)",
      "dest": "https://api.nomed-os.com/$1",
      "transforms": [
        { "type": "request.headers", "op": "set", "target": { "key": "x-origin-secret" }, "args": "$ORIGIN_SECRET", "env": ["ORIGIN_SECRET"] }
      ]
    }
  ],
  "rewrites": [
    { "source": "/((?!api/|assets/|face-models/|fonts/|brand/).*)", "destination": "/index.html" }
  ],
  "headers": [
    { "source": "/face-models/(.*)", "headers": [{ "key": "Cache-Control", "value": "public, max-age=2592000" }] },
    { "source": "/assets/(.*)", "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }] },
    { "source": "/(.*)", "headers": [
      { "key": "Permissions-Policy", "value": "camera=(self), geolocation=(self)" },
      { "key": "Strict-Transport-Security", "value": "max-age=31536000; includeSubDomains" },
      { "key": "X-Content-Type-Options", "value": "nosniff" },
      { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" },
      { "key": "X-Frame-Options", "value": "DENY" }
    ] }
  ]
}
```

What each part does:
- **`/api/(.*)`** goes to the API, carrying the secret from the project variable. Vercel documents this form under
  "Restricting your origin to Vercel traffic" (vercel.com/docs/rewrites), and documents that `routes` may sit beside
  `rewrites` and `headers`.
- **The app's page** answers `/w/<token>` and every client route. Vercel serves a real file before any rewrite, and
  `/face-models/`, `/assets/`, `/fonts/` and `/brand/` are left out of the rewrite. So a missing model file is a 404,
  never the app's page standing in for it (§8 item 12).
- **`/face-models/` is cached for 30 days, not forever.** Its file names carry no content hash, unlike `/assets/`.
- **`Permissions-Policy` allows the camera and location** to the page itself. The other headers are the ones the Docker
  build's Caddyfile sends; none of them blocks map tiles.
- **`buildCommand`** stamps the build with Vercel's own commit, so §8 item 10 can compare it with `REL_SHA`.

## 4. The environment file

Edit `/etc/nomed-os/api.env`, keeping its owner and mode as they are: `deploy`'s entrypoint reads it today, and the new
one does too. Add:

| Variable | Value |
|---|---|
| `NODE_ENV` | `production`. Unset everywhere today (S4); §3's ecosystem file sets it too |
| `TEAM_MESSAGES_STORAGE_ROOT` | `/var/lib/nomed-os/team-messages` (§1). Required in production: the API refuses to start without it, or with it inside `ATTACHMENTS_STORAGE_ROOT` |
| `ATTACHMENTS_STORAGE_BACKEND` | `local`. It is what the server does today, by default; written down because the server's required list names it |
| `OUTBOUND_INTERVAL_MS` | not here: §3's ecosystem file sets it for `clinic-os-outbound` alone, the one process that loops on it |
| `TRUST_PROXY` | `1`, and only with §3a's nginx block live, which writes exactly one address into `X-Forwarded-For` (§0). Never `2` or `true`: either lets a caller reaching `api.nomed-os.com` directly choose its own address |
| `PORT` | as today. nginx proxies to 3000 (S5), which is also the API's default when `PORT` is absent |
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
sudo -iu deploy ln -sfn "$REL" /home/deploy/nomed-os/current
sudo -iu deploy pm2 start /home/deploy/nomed-os/ecosystem.config.cjs   # the definitions §3 wrote
sudo -iu deploy pm2 save
date -u +%FT%TZ                               # downtime ends here; write it down
```

**The web:** promote a Vercel production deployment built from `REL_SHA` exactly, with §3a's `vercel.json` in it. Its
build line must name that commit (item 10).

The checklist. Every line is an output to keep for the hand-back, not a box to tick. `<SITE>` is the web's domain on
Vercel. Every `pm2` here runs as `sudo -iu deploy pm2`.

1. `pm2 list`: both processes `online`, with a restart count that does not climb over two minutes.
2. `curl -fsS http://127.0.0.1:3000/health` on the API itself, `curl -fsS https://api.nomed-os.com/health` through nginx,
   then `curl -fsS https://<SITE>/api/health` from outside the server, through Vercel. All three answer
   `{"status":"ok","database":"reachable"}`. On the API's own port `/api/health` is a 404, because Vercel removes `/api`
   (found in the second rehearsal).
3. The commit: `cat /home/deploy/nomed-os/current/DEPLOYED_COMMIT` equals `REL_SHA`, and the operator console's build line
   (`GET /platform/build`) shows the same.
4. `pm2 logs nomed-os-api --lines 50 --nostream`: no `refuses`, no `is required`, no stack trace.
5. RLS fails closed: `psql "$APP_URL" -tAX -c "SELECT count(*) FROM patients;"` prints **0**. With no
   tenant bound, the app role sees no rows. A non-zero count stops everything: roll back (§10).
6. The superuser URL is not in the API's environment (D4): `cat /proc/$(sudo -iu deploy pm2 pid nomed-os-api)/environ | tr '\0' '\n' | grep -c '^DATABASE_URL='` prints 0.
7. Timestamps read right: sign in as a known user and open today's queue and a recent visit. Times match what the
   clinic remembers, not eight hours off. A recent receipt keeps its date and number.
8. The subscription report (`SERVER-SETUP.md` §11b): it acts on nothing until an operator confirms it. Read it in the
   console («تقرير الاشتراكات بعد التحديث»), or run `/home/deploy/nomed-os/entrypoint.sh npm run subscription:pass -- report <operator phone>`.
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
13. The recorded address is the clinic's (`TRUST_PROXY=1`, §3a). Sign in once through `<SITE>` from a known network.
    As the superuser, `SELECT ip_address FROM refresh_tokens ORDER BY created_at DESC LIMIT 1;` must print that
    network's public address (from `curl -s https://ifconfig.me` on the same network). It must not be `127.0.0.1`, and
    it must not be one of Vercel's addresses. The audit trail takes its address from the same `req.ip`.

## 9. Cron entries

Root's crontab. Every job runs through the entrypoint, so it runs the release the API runs. `<ALERT>` is S7's command.
#319 adds one entry, the daily clearing of staff positions and selfies older than 90 days (`DEPLOY.md` §7d). It needs no
S8. `idempotent_requests` trims itself: each new keyed write deletes that user's rows older than a day, so no cleanup job
is needed.

```cron
# Backup: nightly, encrypted to age, off the machine (SERVER-SETUP §8). Needs S8; until then it stays commented out.
30 2 * * * set -a; . /etc/nomed-os/backup.env; set +a; cd /home/deploy/nomed-os/current && node scripts/backup/backup.mjs >> /var/log/nomed-os/backup.log 2>&1 || <ALERT> "backup failed"
# Restore drill: nightly, into a scratch database, opening a restored attachment and team file (§9). Needs S8's private key, wherever Amir decides it lives.
30 3 * * * set -a; . /etc/nomed-os/drill.env; set +a; cd /home/deploy/nomed-os/current && node scripts/backup/restore-drill.mjs >> /var/log/nomed-os/drill.log 2>&1 || <ALERT> "restore drill failed"
# Webhook dispatch: every minute, only while a clinic has a bot (§9b). Overlaps are safe: the database owns exactly-once.
* * * * * /home/deploy/nomed-os/entrypoint.sh npm run webhook:dispatch >> /var/log/nomed-os/webhook.log 2>&1
# Branch limits: daily (§9c). Never deletes; a branch with a future booking is deferred.
15 3 * * * /home/deploy/nomed-os/entrypoint.sh npm run branches:enforce-limits >> /var/log/nomed-os/branch-limits.log 2>&1
# Staff positions and selfies: daily, clearing what is older than 90 days (ATTENDANCE-DESIGN §9). The face flag and the enrolled photo stay.
45 3 * * * /home/deploy/nomed-os/entrypoint.sh npm run attendance:positions >> /var/log/nomed-os/attendance-positions.log 2>&1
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
3. Put back the old definitions. The old start files never moved: `/home/deploy/clinic-me` is untouched (S2). The
   definitions were saved in §2 while stopped, so `resurrect` brings them back stopped, and the last command starts them
   (found in the rehearsal):

   ```bash
   cmp "$B/entrypoint.sh" /home/deploy/clinic-me/apps/api/entrypoint.sh && echo UNCHANGED   # must print UNCHANGED
   sudo -iu deploy pm2 delete nomed-os-api clinic-os-outbound   # "not found" is fine: §3 may already have deleted them
   cp -p "$B/pm2-dump.pm2" /home/deploy/.pm2/dump.pm2 && sudo -iu deploy pm2 resurrect
   sudo -iu deploy pm2 start nomed-os-api clinic-os-outbound && sudo -iu deploy pm2 save
   ```
4. Check, as before the release: `pm2 list` shows both `online`, and `curl -fsS http://127.0.0.1:3000/health` answers
   `{"status":"ok","database":"reachable"}`. §3a's nginx block and `vercel.json` stay: they work with the old API, which
   has no `TRUST_PROXY` and records nginx's address, as it does today. If the web was already promoted (§8), promote
   the previous Vercel production deployment back.

**R1: after `apply` or `migrate`, before the clinics open.** The schema is many releases ahead of `60dbd01`, and the old
code cannot run on it: there is no down-migration path back across 61 migrations. Restore the pre-release dump:

```bash
. /root/release-session.sh                         # $B, $STAMP and $COUNTS, which a new shell has lost (second rehearsal)
[ -n "$STAMP" ] && [ -n "$COUNTS" ] || echo "STOP: the session file lacks STAMP or COUNTS"
sudo -iu deploy pm2 stop nomed-os-api clinic-os-outbound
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
| S2 | `BASE` = `/opt/nomed-os`, pm2 runs as root, the old checkout at `/opt/nomed-os/app` | every path |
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
