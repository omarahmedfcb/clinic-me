// One person's photo as an object URL, revoked on unmount; a hook rather than part of <Avatar>, so the design system stays session-free.
// `hasPhoto` false skips a request that can only 404; an upload or removal announces itself, so every avatar of that user refetches.
import { useEffect, useState } from "react";
import { useSession } from "../auth/session.tsx";
import { loadUserPhoto } from "./staff-api.ts";

const PHOTO_CHANGED = "clinic-os:user-photo-changed";

export function announcePhotoChanged(membershipId: string): void {
  window.dispatchEvent(new CustomEvent<string>(PHOTO_CHANGED, { detail: membershipId }));
}

export function useUserPhoto(membershipId: string, hasPhoto?: boolean): string | null {
  const { authFetch } = useSession();
  const [url, setUrl] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const changed = (event: Event): void => { if ((event as CustomEvent<string>).detail === membershipId) setVersion((n) => n + 1); };
    window.addEventListener(PHOTO_CHANGED, changed);
    return () => window.removeEventListener(PHOTO_CHANGED, changed);
  }, [membershipId]);

  useEffect(() => {
    if (hasPhoto === false && version === 0) {
      setUrl(null);
      return;
    }
    let cancelled = false;
    let created: string | null = null;
    void loadUserPhoto(authFetch, membershipId).then((value) => {
      created = value;
      if (cancelled) {
        if (value !== null) URL.revokeObjectURL(value);
        return;
      }
      setUrl(value);
    });
    return () => {
      cancelled = true;
      if (created !== null) URL.revokeObjectURL(created);
    };
  }, [authFetch, membershipId, hasPhoto, version]);

  return url;
}
