# Demo recordings

Silent takes of the product for marketing, with no captions, music or title cards. The text is added in an editor afterwards, using each scenario's shot list in this folder.

## Recording them again

1. Start a freshly seeded review build of `develop`: `npm run preview -- --reseed`. Every take writes to the review database: it books, checks in, completes visits and takes payments. Reseed again afterwards if the build is then handed over for review.
2. Run `node scripts/demo/record.mjs`. To record some scenarios only, add `--only tour,ent`.
3. The output goes to `../demo-videos/<date>/`, beside the repository. Any `--out` inside the repository is refused, so a video can never be committed.
   - Each scenario is one `<name>.webm`: 1920×1080, 25 fps, one continuous take.
   - `raw/<name>/` holds each role's own segment from Playwright's `recordVideo`.
   - `shots.json` holds each shot's start time in its take.
4. An `.mp4` (H.264, 1920×1080, 25 fps) is written beside each webm only when `ffmpeg` is on the PATH (`winget install Gyan.FFmpeg`, then a new shell). Without it, the takes stay webm.

## How a take is made

- Each role signs in off camera in its own browser context.
  - Reception keeps the Arabic default.
  - The doctor and the owner switch to English with the app's own language toggle.
- The take follows whichever role is acting. Its clock pauses while the next role's page opens, so there is no dead air between roles.
- The cursor is drawn on the page. Typing runs at 60 to 90 ms a key. Every screen that matters holds for 3 s, so a caption fits over it.
- The tour books a walk-in when the family doctor has a free time left today.
  - Record it before 14:00, Cairo time.
  - The doctor then opens that walk-in from the waiting list, so one patient is seen, billed and receipted.
  - With no free time left, reception checks in the doctor's next booking instead, and the doctor takes the home screen's next patient.

## Specialties

They come from the seed (`apps/api/prisma/seed/blueprint.ts`):
- family medicine, paediatrics, obstetrics and gynaecology, ophthalmology, dentistry, clinical nutrition, and ENT, at «عيادة النيل لطب الأسرة»;
- dermatology, at «مركز الشفاء للجلدية والتجميل».
