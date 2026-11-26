// LOCAL-ARCHIVE-DESIGN §12: a patient's device attachments, this browser's archive folder and its permission, and the clinic its
// subfolder is named after; shared by the visit's attachments and the patient's history so both show one list.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useOptionalSession } from "../auth/session.tsx";
import { rootState, type RootState } from "./archive-disk.ts";
import { loadArchive, type ArchiveView } from "./archive-api.ts";
import { browserFileSystem, type FileSystemAccess } from "./file-system.ts";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;
export interface Clinic { tenantId: string; name: string }

export function useArchive(authFetch: AuthFetch, patientId: string | null, given?: FileSystemAccess, givenClinic?: Clinic) {
  const session = useOptionalSession();
  const fs = useMemo(() => given ?? browserFileSystem(), [given]);
  const clinic = givenClinic ?? { tenantId: session?.me.tenantId ?? "clinic", name: session?.me.memberships.find((m) => m.tenantId === session.me.tenantId)?.tenantName ?? "Clinic" };
  const [view, setView] = useState<ArchiveView | null>(null);
  const [state, setState] = useState<RootState>("none");

  const reload = useCallback(async () => {
    if (patientId === null) return;
    const [loaded, disk] = await Promise.all([loadArchive(authFetch, patientId), rootState(fs)]);
    if (loaded.ok && Array.isArray(loaded.value.entries)) setView(loaded.value);
    setState(disk);
  }, [authFetch, patientId, fs]);
  useEffect(() => { void reload(); }, [reload]);

  const unreachable = fs.supported && (state === "none" || state === "denied") && (view?.entries.some((e) => e.onThisDevice) ?? false);
  return { fs, clinic, view, state, reload, unreachable };
}
