# Staff accounts: a clinic owns its staff accounts

Ruled by the founder 2026-11-02. Built as **step 9b**, after step 9 and before the security review and
the rollout (`BRANCHES-DESIGN.md` §8). No code yet; this file is the design.

## Why (the code as of 2026-11-02, `develop` at `bcbd9ea`)

A person is one `users` row with one password, shared by every clinic they belong to:

- Clinic B's admin adding a phone that clinic A already holds attaches the existing person to B with
  no password of B's own (`createStaff`); the person's single password opens B.
- Clinic B's admin can reset that single password (`resetStaffPassword`), which changes the person's
  login to clinic A too, and can change a shared non-doctor's phone (`updateStaff`), which is their
  login everywhere.
- Changing a password revokes the person's sessions in every clinic (`revokeAllForUser`).
- Login signs into the first membership by clinic name; the others are reached through the switcher.

## Rulings (2026-11-02)

1. **A clinic owns its staff accounts.** Identity inside the system is (clinic, phone). The phone
   stays unique per person; the credential is per membership.
2. **Passwords are issued, never chosen.** The clinic admin creates a user or doctor; the system
   generates an 8-character password of letters and digits. No one can change it: no own password
   change, no SMS reset, no self-service of any kind.
3. **Showing the password.** The generated password is shown to the admin at creation and stays
   retrievable by that clinic's admin **only until the person's first successful login to that
   clinic**; at first login it is erased permanently and only the hash remains. After that, "forgot"
   means **Regenerate**: a new password, shown once. A retrievable password is never stored beyond
   first login; the security review checks this.
4. **Login stays phone + password**, no clinic field, no clinic switcher (`POST /auth/switch-tenant`
   and the web switcher go). The password that matches decides the clinic; issued passwords are
   random, so two never match. A **constant number of hash checks per attempt**, so timing does not
   reveal how many clinics a phone belongs to.
5. **Lock, must-change, last-login and session revocation live on the membership.** A clinic's admin
   cannot change the phone of a person who belongs to another clinic; the person's own account screen
   (with SMS confirmation) or an operator does.
6. **Rollout.** People with one clinic: nothing changes that day. Shared people: each of their
   clinics' admins regenerates and hands them that clinic's password; until then they can enter only
   the first clinic that matches. They are listed before rollout so Omar's checklist names them.
7. **Known limit, stated as such.** The admin knows a person's password until first login and can
   regenerate it at any time, so the audit trail attributes an action to the **account**, not provably
   to the person. Accepted for the clinic sizes served; the trail still records every regeneration and
   who did it.

## What it touches

| Area | Change |
|---|---|
| Credentials | Hash, must-change, lock and last-login move from `users` to the membership. Operators keep the person-level password and TOTP: they hold no membership, so that is a second, separate path |
| Login | Verify the attempt against a constant number of hashes for that phone, padding with dummy hashes; the match decides the clinic. Rate limit unchanged: 10 failures per phone per window, plus per IP |
| Sessions | Refresh tokens already carry `membership_id`; revocation becomes per membership |
| Admin create | Always a new issued password, shown once and retrievable until first login, for an existing person too |
| Admin regenerate | Replaces the old reset; that membership only, recorded with who did it |
| Own password change | Removed (`POST /auth/password`), with its screen |
| Phone change | Refused to a clinic admin when the person belongs to another clinic |
| Switcher | `POST /auth/switch-tenant`, `switchTenant` in `session.tsx` and the shell's clinic switcher go; `/auth/me` lists the current clinic only |
| Other writers of passwords | `platform-clinics.ts` (operator creates or resets a clinic admin) and `whatsapp-signup.ts` (signup creates the owner) issue per membership |
| Seed and tests | The seed's doctor-shared gets a credential per clinic; auth, refresh-token, staff and platform specs rewritten around per-clinic passwords |

## Build: three pull requests

1. **Schema and backfill.** Per-membership credential columns and the retrievable-until-first-login
   password; the backfill copies each person's current hash into every membership, so nobody's login
   changes that day; operators stay on `users`. Guards proven by breaking, including that a retrievable
   password cannot outlive the first login.
2. **Auth.** Login by match with constant hash checks; per-membership lock, must-change and session
   revocation; admin create, retrieve-until-first-login and regenerate; the own-change route removed;
   the cross-clinic phone-change refusal; the operator and signup paths.
3. **Web and seed.** Remove the switcher and the own-change screen; the admin's show and regenerate;
   `/auth/me` trimmed; seed credentials per clinic; the pre-rollout list of shared people.

## Open for the build (not ruled)

- **How the retrievable password is held until first login**: plaintext in its own column, or
  encrypted under a key outside the database. Ruling 3 fixes when it must be gone, not how it is kept
  until then; PR 1 proposes and the founder decides.
- **The length.** Today's temporary passwords are 12 characters. Eight characters of letters and digits
  is about 47.6 bits of randomness, enough against online guessing under the login rate limit; the
  security review should state what it relies on for offline guessing of a leaked hash.
