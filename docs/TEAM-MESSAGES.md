# NOMED team messages (G2)

Ruling D (`BRANCHES-DESIGN.md` §9), amended 2026-11-07: the operator's one-way messages become two-way. The channel is for
administration, operations and billing, **never patient data**, and both compose boxes say so. Status lives in git.

## G2a: threads

**A thread is one clinic's conversation with the team.** `team_threads`, `team_thread_messages`, `team_thread_closures`
and `team_thread_reads` are clinic-scoped, append-only and audited into the clinic's trail. A clinic admin starts a thread,
on nothing or as a reply to an operator message that clinic received (`origin_message_id`); the operator's one-way messages
stay as they were (6.4) and remain how the team starts a conversation.

**The state is derived, never stored** (`team_thread_state()`): CLOSED when a closure is newer than the last message, else
NEW when the clinic spoke last and ANSWERED when the team did. A clinic message after a closure reopens the thread.
Rejected: a stored state column, which every write would have to keep true by hand.

**Who may speak for whom is the database's to refuse** (`enforce_team_author()`): the author is the bound actor; only an
active platform operator writes as the team, only an active owner or admin of that clinic writes as the clinic. Proven by
dropping the operator check: the case "the database refuses a side the writer is not" fails by name.

**The operator binds no tenant.** The inbox, a thread's messages, the team's reply and closing all go through definer
functions (`platform_team_*`). The inbox shows who on the team answered last; the clinic sees the team's messages as the
team's, never a named operator's.

**The bell is per admin.** Opening a thread writes a read mark for that admin; a thread is unread for an admin while it has
a team message newer than their latest mark. Another admin's bell clears only when they open it.

## G2b: files

**Images and PDF, in their own small store** (Q13, answered 2026-11-01): `TEAM_MESSAGES_STORAGE_ROOT`, never the
attachments root nor inside it, under `team/<clinic>/<file>` keys with their own validator. On a laptop it defaults to a
sibling of the attachments root; **in production it is required** and has its own volume (`docker-compose.server.yml`),
because the server mounts a volume at the attachments root only, so a sibling there is the container's own disk. Proven
by pointing the store at the attachments root: the root rules' unit cases and "never to the attachments store" fail.

**Capped three times:** 5 MB a file, cut at the upload edge one byte past the cap as patient attachments are, checked
again by the service and by the table's CHECK; three files a message (`TOO_MANY_ATTACHMENTS`); the type is sniffed from the
bytes. Proven by raising the cap to 6 MB: the oversized file still fails, at the CHECK.

**Only a message's own author attaches to it,** refused by the database too. Both inboxes list and download a thread's
files, always as a download with `nosniff`.

**The nightly backup covers it, like the attachments root** (ruled 2026-11-07): a third artefact,
`clinic-os-team-messages-<stamp>.tar.gz.age`, taken after the attachments; the backup refuses to run without the store's
root, and the drill checks each `team/` key against that archive and opens one restored team file. Proven by
`team-store-drill.mjs`: the referenced file restored and opened, and a backup missing the store failing the drill by name.

## G2c: screens

**The console's count is NEW threads** (ruled 2026-11-08): the Inbox badge and bar count clinic threads in state NEW beside
pass reports awaiting confirmation; answering or closing moves a thread out of NEW. An operator opening a thread records
nothing, so opening alone does not clear it. Rejected: operator read marks, a new table for a count the state already gives.

**Several clinics, one message each** (ruled 2026-11-08): `POST /platform/messages/to-clinics` writes one ONE_CLINIC message
per chosen clinic in one transaction; one unknown clinic refuses the send and nothing is written. The console chooses with
G1b's filters and checkboxes and names the count before sending; "all clinics" leaves the dialog, so no new cross-clinic row.
Only an ACTIVE clinic can be chosen (ruled 2026-11-08), because `deliver_operator_message()` copies to ACTIVE clinics only: any
other is shown with its checkbox disabled and "receives no messages" beside it, and "choose those shown" skips it.

**Files on operator messages, the team threads' rules** (ruled 2026-11-08): up to three images or PDFs a send, 5 MB each,
only the sender attaches, under `team/operator/<id>` in the team store, so the nightly backup already covers them. One
stored object per file for the whole send (`operator_message_files`, platform-only); `deliver_operator_message_file()` writes
each receiving clinic its own `operator_message_clinic_files` row, which the app role can only read. A clinic's download is
held twice, by RLS and by the tenant extension: proven by breaking each alone (5 of 5 still pass) and both (the cross-clinic
read answered 200).

**An expired session is not a broken system** (ruled 2026-11-08): a 401 on a console read returns the operator to sign-in
with one line, and no panel shows a failure for it. Writes are excluded: a wrong password there is a 401 too. The clinic app
already returned to login when the refresh failed; it now says the session ended.
