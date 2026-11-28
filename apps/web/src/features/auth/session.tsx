import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { clearCachedLocale } from "../../i18n/locale-store.ts";
import { refreshAccessToken } from "./refresh-session.ts";
import { sendResiliently, WRITE_METHODS, withIdempotencyKey } from "../../lib/connection.ts";

/**
 * The signed-in session: the access token, who it belongs to, and the one fetch wrapper everything
 * else uses.
 *
 * ## The access token lives in memory, not in storage
 *
 * Not `localStorage`, not a readable cookie. A token in storage survives the tab, is readable by
 * any script on the origin, and on a shared reception workstation outlives the person who signed
 * in. Fifteen minutes of exposure in a closure is the trade the short TTL exists to make. The
 * consequence — a page refresh drops the session and silently refreshes from the httpOnly cookie —
 * is the behaviour we want anyway.
 *
 * ## Expiry is handled by retrying, not by watching a clock
 *
 * The access token lasts fifteen minutes, and a receptionist on a quiet morning will cross that
 * boundary mid-session. Nothing here tracks the expiry: a timer drifts, sleeps with the laptop, and
 * is wrong the moment the server disagrees. Instead `authFetch` treats a 401 as "the token expired,
 * probably" and does exactly one refresh-and-retry.
 *
 * **Exactly one.** A second failure means the refresh token is gone too — revoked, expired, or the
 * family was killed by a reuse elsewhere — and retrying again would be a loop that hammers the
 * endpoint while the user watches a spinner. The session ends and the login screen returns.
 *
 * Concurrent 401s share one refresh. Without that, a screen firing three requests as the token
 * expires would rotate the refresh token three times; rotation is single-use, so two of those would
 * be *replays* and the family-reuse detection would revoke the whole session — logging the user out
 * for the crime of having a page with three panels on it.
 */

export interface Membership {
  membershipId: string;
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  role: string;
}

export interface CurrentUser {
  user: {
    id: string;
    fullName: string;
    phoneE164: string;
    email: string | null;
    locale: string | null;
  };
  membershipId: string;
  tenantId: string;
  /** ISO 4217 code from `tenants.currency`. Never assume EGP — `formatMinor` takes it as input. */
  currency: string;
  role: string;
  memberships: Membership[];
  /** DISPLAY HINT ONLY (see permissions.ts). Hides controls; authorises nothing. */
  permissions: Record<string, "full" | "own" | "none">;
  /** The branches this membership may select; the API checks `X-Branch-Id` against them on every request. */
  branches?: BranchSummary[];
  /** The clinic has ever had a second branch (Q9, ruled 2026-11-01). Every branch element renders only when this is true. */
  isMultiBranch?: boolean;
  /** The selected branch is suspended: its records read, and no screen offers a write in it (Q9). */
  branchReadOnly?: boolean;
  /** The membership holds an active doctor record, whatever its role: what addresses a person as «د.». A display hint. */
  holdsDoctorRecord?: boolean;
  /** From #204: an ADMIN or OWNER in the last 14 days of the subscription; null for everyone else. A display hint. */
  subscriptionNotice?: { endsOn: string; daysLeft: number } | null;
}

export interface BranchSummary {
  id: string;
  name: string;
  nameEn: string | null;
  isDefault: boolean;
  status?: "ACTIVE" | "SUSPENDED";
}

interface SessionValue {
  me: CurrentUser;
  /** Fetch with the access token attached, refreshing once on expiry. */
  authFetch: (path: string, init?: RequestInit) => Promise<Response>;
  /** Re-reads `/auth/me`. Called after switching tenant, so the header shows the new clinic. */
  reload: () => Promise<void>;
  logout: () => Promise<void>;
  switchTenant: (membershipId: string) => Promise<boolean>;
  /** The branch every request names in `X-Branch-Id`; null in a single-branch clinic, where nothing is sent. */
  selectedBranchId: string | null;
  selectBranch: (branchId: string) => void;
}

const SessionContext = createContext<SessionValue | undefined>(undefined);

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (value === undefined)
    throw new Error("useSession() outside a <SessionProvider>.");
  return value;
}

/** For a part of a shared header that has nothing to show without a signed-in caller (the specialty records). */
export function useOptionalSession(): SessionValue | undefined {
  return useContext(SessionContext);
}

const branchStorageKey = (membershipId: string): string => `clinic-os.branch.${membershipId}`;

/** The remembered branch if it is still allowed, else the default branch, else the first; null unless multi-branch. */
export function initialBranch(me: CurrentUser): string | null {
  const branches = me.branches ?? [];
  if (me.isMultiBranch !== true || branches.length === 0) return null;
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(branchStorageKey(me.membershipId));
  } catch {
    stored = null;
  }
  if (stored !== null && branches.some((b) => b.id === stored)) return stored;
  return (branches.find((b) => b.isDefault) ?? branches[0]!).id;
}

/** The branch list, the selection and the switch, from one place: every branch element renders only when `isMultiBranch`. */
export function useBranches() {
  const { me, selectedBranchId, selectBranch } = useSession();
  return {
    branches: me.branches ?? [],
    selected: selectedBranchId,
    setSelected: selectBranch,
    isMultiBranch: me.isMultiBranch === true,
    readOnly: me.branchReadOnly === true,
  };
}

/** Reads `/auth/me` with a token. Exported so the login screen can establish a session. */
export async function fetchMe(
  accessToken: string,
): Promise<CurrentUser | null> {
  const response = await fetch("/api/auth/me", {
    headers: { authorization: `Bearer ${accessToken}` },
    credentials: "include",
  });
  return response.ok ? ((await response.json()) as CurrentUser) : null;
}

export function SessionProvider({
  initialToken,
  initialMe,
  onSignedOut,
  children,
}: {
  initialToken: string;
  initialMe: CurrentUser;
  onSignedOut: (expired: boolean) => void;
  children: ReactNode;
}) {
  const token = useRef(initialToken);
  const [me, setMe] = useState<CurrentUser>(initialMe);
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(() => initialBranch(initialMe));
  const branch = useRef(selectedBranchId);
  useEffect(() => {
    const next = initialBranch(me);
    branch.current = next;
    setSelectedBranchId(next);
  }, [me]);
  const selectBranch = useCallback(
    (branchId: string) => {
      if (!(me.branches ?? []).some((b) => b.id === branchId)) return;
      branch.current = branchId;
      setSelectedBranchId(branchId);
      try {
        window.localStorage.setItem(branchStorageKey(me.membershipId), branchId);
      } catch {
        // Storage unavailable: the choice holds for this tab only.
      }
    },
    [me],
  );
  /** The in-flight refresh, shared by every caller that hits a 401 at the same moment. */

  /**
   * Ends the session locally and returns to the login screen.
   *
   * **Clears the cached locale**, and does so by calling the same `clearCachedLocale` the D20 tests
   * cover rather than removing the key by hand. Reception shares one workstation and one browser
   * profile: without this, a doctor's English preference persists into whoever signs in next. A
   * second implementation here would be a second thing to keep correct, and the one nobody tests.
   */
  const endSession = useCallback((expired = false) => {
    token.current = "";
    try {
      clearCachedLocale(window.localStorage);
    } catch {
      // Storage unavailable. Nothing cached means nothing to leak.
    }
    onSignedOut(expired);
  }, [onSignedOut]);

  const refresh = useCallback(async (): Promise<boolean> => {
    const accessToken = await refreshAccessToken();
    if (accessToken === null) return false;
    token.current = accessToken;
    return true;
  }, []);

  const authFetch = useCallback(
    async (path: string, requested: RequestInit = {}): Promise<Response> => {
      const isWrite = WRITE_METHODS.has((requested.method ?? "GET").toUpperCase());
      const init = isWrite ? withIdempotencyKey(requested) : requested;
      const send = (): Promise<Response> =>
        fetch(path, {
          ...init,
          credentials: "include",
          headers: {
            ...(init.headers ?? {}),
            ...(branch.current === null ? {} : { "x-branch-id": branch.current }),
            authorization: `Bearer ${token.current}`,
          },
        });

      return sendResiliently(async () => {
        const first = await send();
        if (first.status !== 401) return first;

        if (!(await refresh())) {
          endSession(true);
          return first;
        }
        return send();
      }, isWrite);
    },
    [refresh, endSession],
  );

  // Through authFetch, so /auth/me sees the selected branch: a suspended one comes back read-only (Q9).
  const reloadMe = useCallback(async (): Promise<boolean> => {
    const response = await authFetch("/api/auth/me");
    if (response.ok) setMe((await response.json()) as CurrentUser);
    return response.ok;
  }, [authFetch]);
  const reload = useCallback(async () => {
    await reloadMe();
  }, [reloadMe]);
  useEffect(() => {
    if (selectedBranchId !== null) void reload();
  }, [selectedBranchId, reload]);

  const logout = useCallback(async () => {
    // Best-effort: the server revokes the family, but a failed network call must not strand the
    // user in a session they asked to leave. The local end happens either way.
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "include",
    }).catch(() => undefined);
    endSession();
  }, [endSession]);

  const switchTenant = useCallback(
    async (membershipId: string): Promise<boolean> => {
      const response = await authFetch("/api/auth/switch-tenant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ membershipId }),
      });
      if (!response.ok) return false;
      const body = (await response.json()) as { accessToken: string };
      token.current = body.accessToken;
      // The previous clinic's branch must not reach the new clinic's /auth/me (QA 2026-11-28 B2); the branch is then
      // chosen from the new clinic's own list, and a screen that cannot follow the token reloads whole.
      branch.current = null;
      setSelectedBranchId(null);
      if (!(await reloadMe())) window.location.reload();
      return true;
    },
    [authFetch, reloadMe],
  );

  const value = useMemo<SessionValue>(
    () => ({ me, authFetch, reload, logout, switchTenant, selectedBranchId, selectBranch }),
    [me, authFetch, reload, logout, switchTenant, selectedBranchId, selectBranch],
  );

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}
