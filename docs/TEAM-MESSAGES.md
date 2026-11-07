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
