// ATTENDANCE-DESIGN v2 §3-4: the staff page at /w/<token>: consent, one face photo, then two buttons only. Each press takes a selfie and
// the location; the server refuses with the exact reason, and records a face that does not match without refusing it.
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../../design-system/Button.tsx";
import { Card } from "../../../design-system/display.tsx";
import { Spinner } from "../../../design-system/Spinner.tsx";
import { useLocale } from "../../../i18n/locale-context.tsx";
import type { TranslationKey } from "../../../i18n/strings.ts";
import { formatDate, formatTime, NUMERIC_DATE } from "../../../i18n/time.ts";
import { clinicToday } from "../../../lib/clinic-clock.ts";
import { refusalText } from "../../platform/refusal-text.ts";
import { locate as locateDevice, type Located } from "../attendance-api.ts";
import { CameraPanel, type Shot } from "./CameraPanel.tsx";
import { faceApiEngine, faceDistance, openCamera, type CameraResult, type FaceEngine } from "./device-capture.ts";
import { RequestForm } from "./RequestForm.tsx";
import { enrolFace, giveConsent, loadHome, pressButton, type StaffHome } from "./staff-link-api.ts";

interface Props {
  token: string; engine?: FaceEngine; camera?: () => Promise<CameraResult>; locate?: () => Promise<Located>;
  capture?: (video: HTMLVideoElement) => { canvas: HTMLCanvasElement; jpeg: string };
}
type Stage = { kind: "home" } | { kind: "camera"; purpose: "ENROL" | "IN" | "OUT" } | { kind: "request" };

export function StaffLinkPage({ token, engine = faceApiEngine, camera = openCamera, locate = locateDevice, capture }: Props) {
  const { t, locale } = useLocale();
  const [home, setHome] = useState<StaffHome | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>({ kind: "home" });
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const where = useRef<Promise<Located>>(Promise.resolve({ kind: "UNAVAILABLE" }));
  const begin = (purpose: "IN" | "OUT") => { setMessage(null); where.current = locate(); setStage({ kind: "camera", purpose }); };

  const load = useCallback(async () => {
    const outcome = await loadHome(token);
    if (outcome.ok) setHome(outcome.value);
    else setBlocked(refusalText(t, outcome.code, outcome.params));
  }, [token, t]);
  useEffect(() => { void load(); }, [load]);

  async function agree(): Promise<void> {
    setBusy(true);
    await giveConsent(token);
    setBusy(false);
    void load();
  }

  async function shot(purpose: "ENROL" | "IN" | "OUT", taken: Shot): Promise<void> {
    setStage({ kind: "home" });
    setBusy(true);
    if (purpose === "ENROL") {
      const outcome = taken.camera === "REFUSED" ? { ok: false as const, code: "PRESS_CAMERA_REFUSED", params: {} }
        : taken.descriptor === null ? { ok: false as const, code: "PRESS_NO_FACE", params: {} } : await enrolFace(token, taken.jpeg, taken.descriptor);
      setMessage(outcome.ok ? { tone: "ok", text: t("staffPage.enrolled") } : { tone: "error", text: refusalText(t, outcome.code, outcome.params) });
    } else {
      const location = await where.current;
      const distance = taken.camera === "GRANTED" && taken.descriptor !== null && home?.descriptor ? faceDistance(taken.descriptor, home.descriptor) : null;
      const outcome = await pressButton(token, { direction: purpose, location, camera: taken.camera,
        face: { found: taken.camera === "GRANTED" && taken.descriptor !== null, distance }, selfie: taken.camera === "GRANTED" ? taken.jpeg : null });
      setMessage(outcome.ok
        ? { tone: "ok", text: t(purpose === "IN" ? "staffPage.doneIn" : "staffPage.doneOut").replace("{time}", formatTime(outcome.value.at, locale)) }
        : { tone: "error", text: refusalText(t, outcome.code, outcome.params) });
    }
    setBusy(false);
    void load();
  }

  if (blocked !== null) {
    return <div className="bg-surface-page"><main className="mx-auto flex min-h-dvh max-w-md items-center p-4" dir="rtl"><Card title={t("staffPage.title")}><p role="alert" data-testid="staff-blocked">{blocked}</p></Card></main></div>;
  }
  if (home === null) return <main className="flex min-h-dvh items-center justify-center bg-surface-page"><Spinner /></main>;

  return (
    <div className="bg-surface-page">
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 p-4" data-testid="staff-page">
      <header className="rounded-card bg-surface-raised px-card-x py-card-y shadow-card">
        <h1 className="font-heading text-xl font-bold text-ink">{home.fullName}</h1>
        <p className="text-sm text-ink-muted">{home.branchName} · <span className="numeric" dir="ltr">{home.shift.start} – {home.shift.end}</span></p>
      </header>
      {message !== null ? (
        <p role={message.tone === "ok" ? "status" : "alert"} data-testid="staff-message"
          className={`rounded-lg px-3 py-2 text-sm ${message.tone === "ok" ? "bg-success-soft text-success" : "bg-danger-soft text-danger"}`}>{message.text}</p>
      ) : null}
      {!home.consented ? (
        <Card title={t("staffPage.consentTitle")}>
          <div className="flex flex-col gap-3" data-testid="consent">
            <p className="text-sm leading-7">{t("staffPage.consentBody")}</p>
            <Button size="lg" loading={busy} onClick={() => void agree()} data-testid="consent-agree">{t("staffPage.consentAgree")}</Button>
          </div>
        </Card>
      ) : stage.kind === "camera" ? (
        <Card title="">
          <CameraPanel title={t(stage.purpose === "ENROL" ? "staffPage.enrolTitle" : stage.purpose === "IN" ? "staffPage.checkIn" : "staffPage.checkOut")}
            captureLabel={t("staffPage.capture")} open={camera} engine={engine} capture={capture} onCancel={() => setStage({ kind: "home" })}
            onShot={(taken) => void shot(stage.purpose, taken)} />
        </Card>
      ) : !home.enrolled ? (
        <Card title={t("staffPage.enrolTitle")}>
          <div className="flex flex-col gap-3" data-testid="enrol">
            <p className="text-sm">{t("staffPage.enrolBody")}</p>
            <Button size="lg" loading={busy} onClick={() => setStage({ kind: "camera", purpose: "ENROL" })} data-testid="enrol-start">{t("staffPage.enrolStart")}</Button>
          </div>
        </Card>
      ) : stage.kind === "request" ? (
        <Card title={t("staffPage.request")}>
          <RequestForm token={token} today={clinicToday()} onCancel={() => setStage({ kind: "home" })}
            onDone={() => { setStage({ kind: "home" }); setMessage({ tone: "ok", text: t("staffPage.requestSent") }); void load(); }} />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Button size="lg" disabled={home.open || busy} onClick={() => begin("IN")} data-testid="press-in">{t("staffPage.checkIn")}</Button>
            <Button size="lg" variant="secondary" disabled={!home.open || busy} onClick={() => begin("OUT")} data-testid="press-out">{t("staffPage.checkOut")}</Button>
          </div>
          <ul className="flex flex-col gap-1 text-sm" data-testid="staff-today">
            {home.sessions.map((s) => (
              <li key={s.inAt} className="numeric flex justify-between">
                <span>{t("staffPage.in")} {formatTime(s.inAt, locale)}</span>
                <span>{s.outAt === null ? t("staffPage.stillIn") : `${t("staffPage.out")} ${formatTime(s.outAt, locale)}`}</span>
              </li>
            ))}
          </ul>
          <Button variant="ghost" onClick={() => setStage({ kind: "request" })} data-testid="request-open">{t("staffPage.request")}</Button>
        </>
      )}
      {home.requests.length > 0 ? (
        <Card title={t("staffPage.myRequests")}>
          <ul className="flex flex-col gap-2 text-sm" data-testid="staff-requests">
            {home.requests.map((r) => (
              <li key={r.id} className="flex flex-col" data-testid={`request-${r.status}`}>
                <span>{t(`staffPage.request.${r.kind}` as TranslationKey)} · <span className="numeric">{formatDate(r.clinicDate, locale, NUMERIC_DATE)}{r.expectedTime ? ` ${r.expectedTime}` : ""}</span>
                  {" — "}<strong>{t(`staffPage.status.${r.status}` as TranslationKey)}</strong></span>
                {r.decisionNote ? <span className="text-xs text-ink-muted">{r.decisionNote}</span> : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      {home.history.length > 0 ? (
        <Card title={t("staffPage.history")}>
          <ul className="flex flex-col gap-1 text-xs" data-testid="staff-history">
            {home.history.map((m) => (
              <li key={m.id} className="numeric">
                {formatDate(m.clinicDate, locale, NUMERIC_DATE)} · {t(`attendance.mark.${m.kind}` as TranslationKey)}{m.state ? ` (${t(`attendance.state.${m.state}` as TranslationKey)})` : ""} · {m.by}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </main>
    </div>
  );
}
