# Local archive for large studies — design

Status: approved design, with the founder's rulings of 2026-11-25 recorded in §10, and his ruling on the #322 preview
recorded in §12, which reshapes the screens. Release 2's fourth and last module, after inventory.

An attachment above the clinic's size (MRI, CT, a DICOM study as one zip, any large file) is kept on the doctor's own
computer, not on the server. The server keeps the **record** only: which patient, which visit, which file, how large,
its SHA-256, the path used to open it, and which device and which doctor's membership hold it. It is listed with the
ordinary attachments, in the one list.

## 1. What exists, and what is reused

- **Attachments** (`attachments`, `AttachmentsController`) are doctor-only: upload under `visits.write`, list and
  content under `visits.readContent`. Reception and admin see that documents exist through the one summary route under
  `visits.readIndex` (`attachments-summary.controller.ts`). The archive copies that split exactly.
- **The attachment limit is 10 MB** (`MAX_ATTACHMENT_BYTES`), one constant, checked while streaming. The archive's size
  defaults to it and never exceeds it (§10.1).
- **The device key** is the attendance page's: 32 random bytes made once and kept in `localStorage` under
  `nomed.attendance-device`. The server keeps only its SHA-256. The same origin serves the staff page and the clinic app,
  so the key is one per browser profile. `deviceKey()` lives in `lib/device-key.ts`, shared by both.
- **Clinic settings** live on `tenants`, edited under `clinicSettings.manage` (OWNER, ADMIN).

## 2. Attaching a large file

1. **One button.** The doctor uses «إرفاق ملف» as today. A file within the clinic's size uploads to the cloud with no
   question. A zip is admitted there too, by its bytes (`PK\x03\x04`) and only under the name `.zip`, so a small DICOM
   study goes to the cloud like any other attachment.
2. **Above the size,** one dialog, yes or cancel only:
   «الملف أكبر من 10 ميجابايت ولا يُرفع للسحابة. هل تريد حفظه على هذا الكمبيوتر؟», with the clinic's size in place of 10,
   and one line: «لإرفاق مجلد DICOM: اضغطه في ملف zip واحد ثم أرفقه.»
3. **Supported browsers only:** Chrome or Edge on a desktop. Anywhere else «نعم» says
   «حفظ الملفات الكبيرة على الجهاز يعمل على Chrome أو Edge على الكمبيوتر فقط.» and nothing is written.
4. **The first time on this device only:** the five limits (§6), «اختر مجلد الأرشيف», then the device's name.
   - The picker opens in Documents. If the chosen folder is not called `NOMED Archive`, the page makes one inside it.
   - The handle is kept in IndexedDB; the clinic's subfolder is `<clinic name> (<first 8 of the clinic id>)`.
   - If the chosen folder already holds this clinic's sidecars (site data was cleared), the entries are reconnected by
     id and hash (§3) and no name is asked: the device keeps its label.
5. **Permission.** Until the doctor picks «السماح في كل زيارة», the first save or view of a session asks once, inside
   that click; the first-time step tells the doctor to pick it.
6. **Writing.** The file goes into `<date> <first 8 of the entry id>/` in the clinic's subfolder, streamed through
   `createWritable()` in 4 MB chunks with its SHA-256 computed on the way (§10.6). A sidecar `nomed-entry.json` is written
   last; only then is the record sent, carrying the path used to open the file.
7. **The list.** The entry joins the one attachments list, with the category chosen as for any attachment, tagged
   «على هذا الجهاز» or «على جهاز: <label>».
8. **One dialog throughout.** The question, the first-time steps and the save are one dialog. While the file is written
   it says «جارٍ الحفظ على هذا الجهاز…» and cannot be dismissed; it closes the moment the record is saved; any failure is
   said inside it, with «إغلاق».

## 3. Viewing, other devices, and reconnecting

**«استعراض»** replaces the download-only button, in the visit and in the patient's history, and opens a viewer:
- a cloud attachment shows inline, image or PDF, with «تنزيل» and «طباعة»; a cloud zip offers «تنزيل» with the
  radiology-viewer sentence;
- a device attachment on this device shows inline when it is an image or a PDF; otherwise the viewer shows its path, with
  «نسخ المسار» and «يُفتح هذا الملف ببرنامج عرض الأشعة المثبّت على هذا الجهاز.»;
- a device attachment held elsewhere says «هذا المرفق محفوظ على جهاز: <label>. استعرضه من ذلك الجهاز.», with one line
  «إن كان هذا هو الجهاز نفسه، أعد ربط المجلد» that re-chooses the folder and reconnects by hash; if this entry's sidecar
  matched, the viewer reopens it as this device's;
- a file gone from the computer says «المرفق غير متاح»; one whose bytes no longer hash to the record says
  «الملف تغيّر منذ حفظه».

**Reconnecting.** The banner appears only when an entry held on this device cannot be reached: this browser still has
the device key but no folder, or its permission was refused. «إعادة ربط المجلد» re-chooses the folder and reads every
sidecar. After site data is cleared entirely, the key is new, so the entries read as another device's: the viewer's line
above, or the next large file's first-time folder pick, finds the sidecars and moves the device to the new key (§2.4).

## 4. Tables

| Table | Columns | Rules |
|---|---|---|
| `archive_devices` (new) | tenant_id, key_hash (sha256 hex), label, created_by_membership_id, created_at, last_seen_at, retired_at | unique (tenant_id, key_hash) while live; label trimmed, 1–60 chars; never deleted, retired |
| `archive_entries` (new) | tenant_id, patient_id, visit_id, membership_id, uploaded_by_user_id, device_id, category (the attachments' enum), file_name, folder_name, path, mime_type, size_bytes (bigint), sha256, created_at, removed_at, removed_by_user_id | unique (tenant_id, patient_id, sha256) while not removed; facts frozen; never deleted |
| `attachments` | + removed_at, removed_by_user_id | set together, once |
| `tenants` | + local_archive_threshold_bytes (integer, default 10 MB) | CHECK between 1 MB and 10 MB, the attachment cap |

- **Removal** is one trigger on both `attachments` and `archive_entries`: only the uploader, only while the visit is a
  draft, written once and never undone. A direct write is refused the same way the route is.
- Both new tables are audited, tenant-scoped through the extension and covered by RLS and the tenant guards.

## 5. Permissions

No new capability:

| Route | Capability | Who, by default |
|---|---|---|
| register or rename this device; record a device attachment; reconnect | `visits.write` | DOCTOR (and a practising owner or admin) |
| remove an attachment, cloud or device, from an open visit | `visits.write`, the uploader only | same |
| list a patient's device attachments: name, path, hash, device, `onThisDevice`, `removable` | `visits.readContent` | same |
| that a patient has device attachments: count, category, date, device label | `visits.readIndex` | also RECEPTIONIST, ADMIN, OWNER |
| the clinic's size and the devices list | `clinicSettings.manage` | OWNER, ADMIN |

- **The admin sees that the record exists, never the file.** The admin's routes carry no file name, path, hash or open
  action; the file name is clinical content.
- **A removed attachment is listed to no one,** the doctor included; the row stays, with who removed it and when.
- **A cross-tenant id is a 404,** as everywhere.

## 6. The five limits, on screen, in Arabic

Shown in the first-time step and on the clinic settings card:
1. «النظام لا يحتفظ بنسخة احتياطية من هذه الملفات. احتفظ بنسخة بنفسك.»
2. «يعمل على Chrome أو Edge على الكمبيوتر فقط.»
3. «إذا مسحت بيانات المتصفح، اختر مجلد الأرشيف نفسه مرة أخرى لإعادة ربط الملفات.»
4. «تقرير الأشعة يُرفع منفصلًا كمرفق عادي.»
5. ««استعراض» يعرض مسار الملف ليُفتح ببرنامج عرض الأشعة المثبّت على هذا الجهاز؛ المتصفح لا يعرض ملفات DICOM.»

## 7. Screens

1. **The visit's attachments section,** unchanged in shape: «إرفاق ملف», the camera, the category, the one list. Each
   row has «استعراض», and «إزالة» while its uploader may still remove it.
2. **The above-the-size dialog:** the question, the zip line, «نعم» and «إلغاء».
3. **The first-time step,** once per device: the five limits, «اختر مجلد الأرشيف», then «اسم هذا الجهاز».
4. **The reconnect banner,** only when an entry held on this device cannot be reached.
5. **The viewer** behind «استعراض» (§3), in the visit and in the patient's history.
6. **The removal confirmation:** «إزالة المرفق من الزيارة؟», once.
7. **Clinic settings:** the size, in MB, the five limits, and the devices list: label, entry count and last seen.
8. **The patient page, for admin and reception:** one metadata line, «مرفقات محفوظة على أجهزة: 2», with category, date
   and device label.
9. **«ارفع للسحابة», designed and not built (§8).** No button is shown until it is built.

## 8. «ارفع للسحابة», designed only

- **Upload.** A later action uploads a device attachment to server storage, through a resumable, chunked upload, since a
  study is hundreds of MB. It is checked against the recorded SHA-256 on arrival and stored under the attachment
  storage root.
- **The record.** On success the entry gains `cloud_storage_key` and `cloud_uploaded_at`, and opens from any device.
  The local copy is left alone.
- **What it needs first:**
  - a storage size per clinic, which is a pricing question (`PRICING.md`);
  - a streaming upload route past the 10 MB cap, built separately and never by raising the cap;
  - the backup ruling that patient data stays in Egypt, which applies to these files too.
- **Estimate when built:** 4–5 days.

## 9. Tests

**API, over HTTP:** a device registered once; a device attachment recorded only above the size and once per patient,
with its path; a second device sees the record and not the file; another doctor on the same device may open it;
removal by the uploader only, before completion only, kept with who and when, listed to no one and audited, and refused
on a direct write; reconnection by id and hash; the admin, desk and owner refused on every doctor route and given a
summary with no name, path or hash; another clinic gets 404. **Guards:** the migration binds no unbound write; the
clinical leak sweep covers the archive summary and a removed attachment's name; the audit census counts both tables.

**Web, against the in-memory File System Access stand-in** (`features/archive/fake-file-system.ts`):
a file within the size uploads with no question; above it, the exact question and the zip line, cancel keeping nothing;
the first time asks the folder, name and limits once and the second asks only the question; the tags; «استعراض» inline,
as a path with «نسخ المسار», held elsewhere, and unavailable when the file is gone; a cloud attachment with «تنزيل» and
«طباعة»; the banner only for this device's unreachable entries; the first-time pick reconnecting after site data is
cleared; removal asked once; the patient's history with «استعراض» and only that visit's device attachments; no separate
section left. SHA-256 against Web Crypto across chunk boundaries.

## 10. The founder's rulings on this design (2026-11-25)

1. **The size defaults to 10 MB, equal to the attachment cap.** A clinic may lower it, and never raise it above the cap,
   so no file falls between the two. The 50 MB first proposed is withdrawn.
2. **One click per session is accepted** until the doctor picks «السماح في كل زيارة», and the screen tells the doctor
   to pick it. Day one is the check on real Chrome and Edge, recorded in §12.
3. **A fifth limit is stated in Arabic** (§6): the device attachment opens in the radiology viewer installed on the
   device; the browser does not display DICOM.
4. **Another doctor on the same device may open an entry,** as attachments allow. The record keeps the membership that
   saved it.
5. **The admin sees one metadata line on the patient page,** under `visits.readIndex`, and a devices list under clinic
   settings with label, entry count and last seen. Never a file.
6. **SHA-256 over chunks is written in the project.** No new dependency.
7. **One archive folder, with a subfolder per clinic.**

**Rejected alternatives:**
- *Re-hash the whole archive on reconnect*: minutes for a large archive. Sidecars give the id and hash at once, and each
  file is verified when it is viewed.
- *A browser fingerprint as the device*: it changes with browser updates and costs privacy (ATTENDANCE-DESIGN §10.1).
- *The Origin Private File System*: invisible to the doctor, so their own backup and their DICOM viewer cannot reach it.

## 11. Estimate

The design's estimate was **16 working days**, range 14–19. §12's rework is not separately estimated.

## 12. The founder's ruling on the #322 preview, the day-one check, and as built

**Ruled on the #322 preview at `48c2b87` (2026-11-25), rejecting its shape:**
1. **No separate section and no folder button.** The doctor uses the one «إرفاق ملف». Within the cap it uploads to the
   cloud with no question; above it, the dialog of §2.2 with yes and cancel only. Yes keeps the file on this device,
   storing the path used to open it, and the entry appears in the one list, tagged. The folder pick, the device's name
   and the limits are asked only the first time a device is used. The reconnect banner appears only when an entry held
   on this device cannot be reached, and a file gone from the computer reads «المرفق غير متاح». A DICOM folder is
   attached as one zip, said in one line on the dialog. «دراسات محفوظة على الأجهزة», its study-type select, its two
   buttons and every folder control are removed.
2. **Before the visit is completed, the doctor who uploaded an attachment, cloud or device, can remove it from the visit
   with one confirmation.** The record is kept as removed with who and when, never hard-deleted; the file on the device
   is left in place; after completion nothing can be removed. Recorded in PHASE-4 Q10 and in the leak and audit guards.
3. **«استعراض» replaces the download-only control** in the patient history and in the visit, opening the viewer of §3.

**The day-one check, run by the founder by hand on the `44a58a5` preview (results recorded 2026-11-26):**
- **Chrome:** after closing and reopening the tab, Chrome offered «السماح في كل زيارة».
- **2 GB zip in Chrome:** written and hashed in ten seconds or less. That is within the ten-second line, so the hashing stays
  on the page; no Web Worker.
- **Edge:** it differed from Chrome in one way, a slower save. Measured on the #323 review (2026-11-26): ten seconds or
  less, the founder's figure given as that band rather than in seconds. Within the line, so no Web Worker for Edge either.

The checks, as run in Chrome and in Edge:
1. The first large file: the picker opens in Documents, and `NOMED Archive` is made inside it.
2. After closing the tab and reopening it: is the first save or view one click, and does the browser offer
   «السماح في كل زيارة»? After picking it, is there no prompt on the next visit?
3. A 2 GB zip: written, hashed, and how long it took.
4. Clearing site data, then the next large file's first-time pick of the same folder: the entries read «على هذا الجهاز»
   again.

**As built, where it differs from the text above:**
- **The SHA-256 runs on the page, in 4 MB chunks,** not in a Web Worker. A Worker is the change if a 2 GB file freezes
  the page.
- **Reconnection is open to any doctor of the clinic** whose folder's sidecars match by id and hash, consistent with
  ruling 4.
- **The patient-page line is under `visits.readIndex`,** so reception sees it as well as the admin.
- **The path stored is the path inside the chosen folder,** from `NOMED Archive` down. The browser never reveals the
  absolute path on disk.
- **Inline viewing renders the file on the page from a fetched blob.** The server still serves every download as
  `Content-Disposition: attachment` (PHASE-4 Q10); only sniffed images and PDFs are shown inline.

**Ruled on the #322 preview at `51d63ea` (2026-11-25):**
1. **The dialog closes on success and keeps a failure inside itself** (§2.8), pinned by a test that drives the question
   through the first-time steps to the listed row with no dialog left. Neither jsdom nor real Chromium (the bundle under
   Playwright, the folder pick stood in by the browser's private file system) reproduced it staying open; the flow is now
   one dialog whose closing waits on nothing after the record is saved.
2. **`POST /attachments/:id/archive` is retired,** with its service, client and tests; removal before completion
   (ruling 2 above) replaces it. The `archived_at` column stays: a row archived before the retirement is still listed,
   marked, and not counted on the reception summary.
3. **Inline viewing from a fetched blob is accepted;** PHASE-4 Q10 now says the server still serves every file as an
   attachment.
4. **The fifth limit's wording stays as written.**
5. **A zip is accepted under the cap,** by the sniffed type check (§2.1). Zip bytes under another name (`.docx`, `.apk`,
   `.jar`, or none) are refused as a type mismatch, since those are zips too. The shared sniffer behind the clinic logo and
   expense receipts still admits only images and PDF.
6. **The viewer of an entry held elsewhere offers «إن كان هذا هو الجهاز نفسه، أعد ربط المجلد»** (§3), so a doctor whose
   site data was cleared recovers without waiting for the next large save.
- **New refusals:** `ARCHIVE_STUDY_EXISTS`, `ARCHIVE_DEVICE_IN_USE` and `ARCHIVE_SEVERAL_DEVICES` (REFUSAL-CODES.md).
