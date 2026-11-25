# Local archive for large studies — design

Status: approved design, with the founder's rulings of 2026-11-25 recorded in §10. Release 2's fourth and last module,
after inventory.

Large studies (MRI, CT, DICOM folders, and any file above a size the clinic sets) are kept on the doctor's own
computer, not on the server. The server keeps the **record** only: which patient, which study, which file, how large,
its SHA-256, and which device and which doctor's membership hold it. The radiology report PDF is uploaded beside it as an
ordinary attachment.

## 1. What exists, and what is reused

- **Attachments** (`attachments`, `AttachmentsController`) are doctor-only: upload under `visits.write`, list and
  content under `visits.readContent`. Reception and admin see that documents exist through the one summary route under
  `visits.readIndex` (`attachments-summary.controller.ts`). The archive copies that split exactly.
- **The attachment limit is 10 MB** (`MAX_ATTACHMENT_BYTES`), one constant, checked while streaming. The archive's size
  defaults to it and never exceeds it (§10.1).
- **The device key** is the attendance page's: 32 random bytes made once and kept in `localStorage` under
  `nomed.attendance-device` (`staff-link-api.ts`). The server keeps only its SHA-256. The same origin serves the staff
  page and the clinic app, so the key is one per browser profile. `deviceKey()` moves to a shared module; the attendance
  page keeps calling it unchanged.
- **Clinic settings** live on `tenants`, edited under `clinicSettings.manage` (OWNER, ADMIN).

Nothing in the repository touches the File System Access API today, and no `docs/` file mentions a local archive.

## 2. The flow on the doctor's computer

1. **A large file.** On the visit screen's attachments section the doctor picks a file, or a folder for a DICOM study.
   A file at or below the clinic's size uploads as an attachment, as today. Above it, or any folder, goes to the archive.
2. **Supported browsers only:** Chrome or Edge on a desktop, detected by `showDirectoryPicker` being present and the
   pointer being fine. Anywhere else the archive is refused with
   «حفظ الملفات الكبيرة على الجهاز يعمل على Chrome أو Edge على الكمبيوتر فقط.» and nothing is written.
3. **The first time on this device**, a card states the five limits (§6) and offers «اختر مجلد الأرشيف».
   - The picker opens in Documents (`startIn: "documents"`, `id: "nomed-archive"`, `mode: "readwrite"`).
   - The browser picker cannot propose a folder name. So if the chosen folder is not already called
     `NOMED Archive`, the page creates `NOMED Archive` inside it, and that subfolder is the archive.
   - The handle is kept in IndexedDB. A directory handle survives there; a path does not exist in this API.
   - The doctor names the device once, «اسم هذا الجهاز», for example «كمبيوتر غرفة الكشف 2». It can be renamed
     later.
4. **Permission is kept.** Chrome and Edge (122 and later) offer «السماح في كل زيارة» on a site's second request for the
   same folder. Once the doctor picks it, every later write and read happens with no prompt. Until then, the first archive
   action of a session asks once, with one click, inside the click that started the action. The screen tells the doctor
   to pick «السماح في كل زيارة». This behaviour is checked on real Chrome and Edge on day one, and the result is recorded
   in §12.
5. **Writing.** Each study gets its own folder, `NOMED Archive/<clinic>/<yyyy-mm-dd> <file number> <study type> <short id>/`:
   - the file or the folder's files are streamed in, through `createWritable()`;
   - the SHA-256 is computed while streaming, in a Web Worker, by a SHA-256 written in the project (§10.6);
   - a sidecar `nomed-entry.json` is written last: entry id, clinic id, patient file number, sha256, size, file count;
   - only then is the record sent to the server.
   A progress bar shows bytes written. A tab closed half-way leaves a folder without a sidecar, which is never
   reconnected and is listed for the doctor to delete by hand.
6. **The record** is the patient, the visit if there is one, the study type, the file name, the size, the file count,
   the SHA-256, the device and the membership.
7. **The report PDF** is uploaded right after, as an ordinary `REPORT` attachment. The record links to it, and the
   screen prompts «ارفع تقرير الأشعة» until a report is linked or the doctor dismisses the prompt.

**A folder (DICOM).** The study's SHA-256 is the hash of a manifest: each file's relative path and its own hash, sorted
by path. The manifest is the sidecar's body, so a single changed slice is found and named on reconnect.

## 3. Reading, and other devices

- **On the device that holds it,** «فتح» reads from the folder:
  - a PDF, an image or a video opens in a new tab from a blob;
  - a DICOM folder cannot be shown by a browser, and a page cannot launch a viewer. The page names the folder inside
    the archive so the doctor opens it in the radiology viewer installed on the device (the fifth limit, §6).
  - If the bytes no longer hash to the record, it says «الملف تغيّر منذ حفظه» and does not open it.
  - If the file is missing, it says «الملف غير موجود في مجلد الأرشيف».
- **On any other device** the entry is listed the same way, «محفوظة على جهاز: <label>», and «فتح» is disabled with that
  same sentence as its reason. The server cannot open the file; it only says which device holds it. The page sends its
  key's hash, and the server answers `onThisDevice`.
- **After clearing site data,** the browser has a new key and no handle. The page shows
  «اختر مجلد الأرشيف نفسه لإعادة ربط الملفات». The doctor re-chooses the folder, and the page reads every sidecar:
  - entries whose id and SHA-256 match a record are proposed for reconnection, under the device label that held them;
  - on confirmation the server moves that device row to the new key. The label and the entries stay as they were, and
    the change is audited;
  - each file is re-hashed when it is next opened, not all at once: a full re-hash of a large archive takes minutes.

## 4. Tables

| Table | Columns | Rules |
|---|---|---|
| `archive_devices` (new) | tenant_id, key_hash (sha256 hex), label, created_by_membership_id, created_at, last_seen_at, retired_at | unique (tenant_id, key_hash); label trimmed, 1–60 chars; never deleted, retired |
| `archive_entries` (new) | tenant_id, patient_id, visit_id (nullable), membership_id, device_id, study_type, kind (`FILE`, `FOLDER`), file_name, size_bytes (**bigint**), file_count, sha256 (64 hex), report_attachment_id (nullable), created_at, archived_at, archive_reason | unique (tenant_id, patient_id, sha256) while not archived; never hard-deleted |
| `tenants` | + local_archive_threshold_bytes (bigint, default 10 MB, §10.1) | CHECK between 1 MB and 10 MB, the attachment cap |
| enum `ArchiveStudyType` (new) | `MRI`, `CT`, `XRAY`, `ULTRASOUND`, `MAMMOGRAPHY`, `ECHO`, `OTHER` | |

- Both new tables are audited, so their migration binds the system actor like every other.
- Both are tenant-scoped through the extension, and both are covered by RLS and the tenant guards.
- Moving a device to a new key is an update to `key_hash` alone, audited.
- `cloud_*` columns are **not** added now. §8 needs them only when it is built.

## 5. Permissions

No new capability. Each route reuses one that already means the same thing:

| Route | Capability | Who, by default |
|---|---|---|
| register this device, rename it | `visits.write` | DOCTOR (and a practising owner or admin, through the doctor record) |
| record an entry, link its report, archive an entry with a reason | `visits.write` | same |
| list a patient's entries: file name, size, hash, device, `onThisDevice` | `visits.readContent` | same |
| reconnect after clearing site data | `visits.write`, and only for devices where all the matched entries were recorded by the caller's own membership | same |
| that a patient has archived studies: count, study type, date, device label | `visits.readIndex` | also RECEPTIONIST and ADMIN, and OWNER |
| the clinic's size | `clinicSettings.manage` | OWNER, ADMIN |

- **The admin sees that the record exists, never the file.** The file is never on the server, and the admin's route
  carries no file name, hash or open action. The file name stays doctor-only because a name like
  `brain tumour follow-up.dcm` is clinical content.
- **A cross-tenant id is a 404,** as everywhere.

## 6. The five limits, on screen, in Arabic

The first-time card and the archive panel's footer state:
1. «النظام لا يحتفظ بنسخة احتياطية من هذه الملفات. احتفظ بنسخة بنفسك.»
2. «يعمل على Chrome أو Edge على الكمبيوتر فقط.»
3. «إذا مسحت بيانات المتصفح، اختر مجلد الأرشيف نفسه مرة أخرى لإعادة ربط الملفات.»
4. «تقرير الأشعة يُرفع منفصلًا كمرفق عادي.»
5. «زر «فتح» يفتح المجلد لبرنامج عرض الأشعة المثبّت على هذا الجهاز؛ المتصفح لا يعرض ملفات DICOM.»

## 7. Screens

1. **The visit screen's attachments section:**
   - a large file or a folder goes to the archive;
   - archived entries are listed in the same list, with their own mark and «محفوظة على جهاز: <label>»;
   - «فتح» is enabled only on the holding device;
   - the report prompt is shown until a report is linked.
2. **The first-time card:** the five limits, «اختر مجلد الأرشيف», then the device name.
3. **The reconnect banner,** shown when this membership holds entries but this browser has no handle, and its
   confirmation list.
4. **The unsupported-browser message,** in place of the archive action.
5. **Clinic settings:** the size, in MB, with the five limits beneath it, and the devices list: label, entry count and
   last seen, never a file (§10.5).
6. **The patient page, for admin and reception:** one metadata line, «دراسات محفوظة على أجهزة: 2», with study type, date
   and device label, under `visits.readIndex` (§10.5).
7. **«ارفع للسحابة», designed and not built (§8):** no button is shown until it is built. A disabled «قريبًا» button
   is not added: Q27's placeholder was just retired.

## 8. «ارفع للسحابة», designed only

- **Upload.** A later action uploads an archived study to server storage, through a resumable, chunked upload, since a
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

**API:**
- unit: DTOs (sha256 is 64 lowercase hex, size is a positive integer up to 2^53, the study type is in the enum, the
  label is trimmed);
- integration over HTTP:
  - a doctor records, lists and archives an entry;
  - the admin, reception and owner get 403 on the list and 200 on the summary, which carries no file name or hash;
  - another clinic gets 404;
  - a duplicate hash for the same patient is refused;
  - `onThisDevice` follows the key's hash;
  - a reconnect refused for entries another membership recorded, and one accepted that keeps the label;
  - an entry is never deleted;
- guards: the migration binds the system actor; RLS and the tenant guards cover both tables; the capability manifest
  names every new route.

**Web, against a stand-in for the File System Access API** (`test/fake-file-system.ts`, in memory, no dependency):
- `showDirectoryPicker`, directory and file handles, `createWritable` with chunked writes, `getFile`;
- `queryPermission` and `requestPermission` with scripted `granted`, `prompt` and `denied`;
- a picker the user cancels;
- handle storage behind a small interface, so the tests use a map and need no IndexedDB fake.

Cases:
- the folder is asked for once on the first large file, and not on the second;
- `NOMED Archive` is created inside a folder with another name;
- a `prompt` permission asks once inside the click; `denied` writes nothing and records nothing;
- the written bytes equal the source;
- the streamed SHA-256 equals Web Crypto's on files split across chunk boundaries, and a folder's manifest hash is
  stable under reordering;
- the sidecar is written before the record is sent;
- a failed record leaves the sidecar marked unsent;
- «فتح» is disabled on another device, with the label;
- a changed byte says «الملف تغيّر منذ حفظه»;
- after the key and the handle are cleared, re-choosing the folder reconnects by id and hash;
- an unsupported browser sees the message and no picker;
- the five limits render word for word;
- sizes and dates show Latin digits.

**By hand, on real Chrome and Edge on Windows, on day one:** the persistent-permission prompt, Documents as the start
folder, a 2 GB file and a 1,000-file DICOM folder written and hashed, and the time each takes. The stand-in proves the
page's logic, not the browser's behaviour, so the preview check list repeats these.

## 10. The founder's rulings on this design (2026-11-25)

1. **The size defaults to 10 MB, equal to the attachment cap.** A clinic may lower it, and never raise it above the cap,
   so no file falls between the two. The 50 MB first proposed is withdrawn.
2. **One click per session is accepted** until the doctor picks «السماح في كل زيارة», and the screen tells the doctor
   to pick it. Day one is the check on real Chrome and Edge, recorded in §12.
3. **A fifth limit is stated in Arabic** (§6): «فتح» opens the folder for the radiology viewer installed on the device;
   the browser does not display DICOM.
4. **Another doctor on the same device may open an entry,** as attachments allow. The record keeps the membership that
   saved it.
5. **The admin sees one metadata line on the patient page,** under `visits.readIndex`, and a devices list under clinic
   settings with label, entry count and last seen. Never a file.
6. **SHA-256 over chunks is written in the project.** No new dependency.
7. **One archive folder, with a subfolder per clinic.**

**Rejected alternatives:**
- *Re-hash the whole archive on reconnect*: minutes for a large archive, and every file read. Sidecars give the id and
  hash at once, and each file is verified when opened.
- *A browser fingerprint as the device*: it changes with browser updates and costs privacy. The attendance key was
  chosen for the same reasons (ATTENDANCE-DESIGN §10.1).
- *The Origin Private File System*: invisible to the doctor, so their own backup and their DICOM viewer cannot reach it.

## 11. Estimate

| Part | Working days |
|---|---|
| Day-one check on real Chrome and Edge: permission persistence, Documents, a 2 GB file, a DICOM folder | 1 |
| Migration, the two tables, enum, tenant column, RLS and guards | 1.5 |
| API: devices, entries, summary, reconnect, report link, with integration specs | 2.5 |
| The archive layer: picker, handle store, streaming copy, worker SHA-256, sidecars, folder manifests | 3.5 |
| Reconnect after cleared site data | 1.5 |
| Screens: the attachments section, first-time card, reconnect banner, settings, admin line, devices list | 3 |
| The File System Access stand-in and the web specs | 2 |
| Preview with real large files, docs | 1 |
| **Total** | **16 working days**, with a range of 14–19 |

The range is wide for one reason. The browser's persistent permission and its handling of multi-GB writes are known
from documentation, not from this machine, and day one may change step 4 of §2.

## 12. The day-one check on real Chrome and Edge

Not yet run. It is recorded here, by the build's first commit, before any archive code is written.
