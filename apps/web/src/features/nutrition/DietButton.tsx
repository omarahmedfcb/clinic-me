// CHARTS-DESIGN §13.6: «الدايت» beside the prescription in the visit, for a doctor assigned NUTRITION; it opens the nutrition record of
// this visit. Anyone else sees nothing, and the API refuses them the record anyway (§11.0).
import { useEffect, useState } from "react";
import { useOptionalSession } from "../auth/session.tsx";
import { ownDoctorId } from "../auth/own-doctor.ts";
import { loadDoctors } from "../doctors/doctors-api.ts";
import { NutritionButton } from "./NutritionButton.tsx";

type AuthFetch = (path: string, init?: RequestInit) => Promise<Response>;

export function DietButton({ authFetch, appointmentId }: { authFetch: AuthFetch; appointmentId: string }) {
  const me = useOptionalSession()?.me;
  const [assigned, setAssigned] = useState(false);
  useEffect(() => {
    if (me === undefined || me.permissions["visits.readContent"] !== "full") return;
    let cancelled = false;
    void loadDoctors(authFetch).catch(() => []).then((doctors) => {
      if (!cancelled) setAssigned((doctors.find((doctor) => doctor.id === ownDoctorId(me, doctors))?.specialties ?? []).includes("NUTRITION"));
    });
    return () => { cancelled = true; };
  }, [authFetch, me]);
  if (!assigned) return null;
  return <div className="flex justify-end"><NutritionButton authFetch={authFetch} appointmentId={appointmentId} label="nutrition.diet" testId="diet" /></div>;
}
