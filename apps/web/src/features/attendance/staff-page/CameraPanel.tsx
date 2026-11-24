// ATTENDANCE-DESIGN v2 §3: the camera as a live preview and one capture. A refused camera is reported as such, and a frame with no face
// is still handed back, so the server records that exact reason.
import { useEffect, useRef, useState } from "react";
import { Button } from "../../../design-system/Button.tsx";
import { useLocale } from "../../../i18n/locale-context.tsx";
import { captureFrame, closeCamera, type CameraResult, type FaceEngine } from "./device-capture.ts";

export type Shot = { camera: "REFUSED" } | { camera: "GRANTED"; jpeg: string; descriptor: number[] | null };

interface Props {
  title: string; captureLabel: string; open: () => Promise<CameraResult>; engine: FaceEngine; onShot: (shot: Shot) => void; onCancel: () => void;
  capture?: (video: HTMLVideoElement) => { canvas: HTMLCanvasElement; jpeg: string };
}

export function CameraPanel({ title, captureLabel, open, engine, onShot, onCancel, capture: grab = captureFrame }: Props) {
  const { t } = useLocale();
  const video = useRef<HTMLVideoElement | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void open().then((result) => {
      if (!live) return result.ok ? closeCamera(result.stream) : undefined;
      if (!result.ok) return onShot({ camera: "REFUSED" });
      stream.current = result.stream;
      if (video.current !== null) {
        video.current.srcObject = result.stream;
        try { void Promise.resolve(video.current.play()).catch(() => undefined); } catch { /* a preview that will not play still captures */ }
      }
      setReady(true);
    });
    return () => { live = false; closeCamera(stream.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function capture(): Promise<void> {
    if (video.current === null) return;
    setBusy(true);
    const { canvas, jpeg } = grab(video.current);
    const descriptor = await engine.describe(canvas).catch(() => null);
    closeCamera(stream.current);
    onShot({ camera: "GRANTED", jpeg, descriptor });
  }

  return (
    <div className="flex flex-col items-center gap-3" data-testid="camera-panel">
      <p className="text-base font-semibold">{title}</p>
      <video ref={video} playsInline muted className="aspect-[4/3] w-full max-w-sm rounded-xl bg-ink object-cover" style={{ transform: "scaleX(-1)" }} data-testid="camera-video" />
      <p className="text-xs text-ink-muted">{t("staffPage.faceHint")}</p>
      <div className="flex gap-2">
        <Button size="lg" disabled={!ready} loading={busy} onClick={() => void capture()} data-testid="camera-capture">{captureLabel}</Button>
        <Button variant="ghost" onClick={onCancel}>{t("staffPage.cancel")}</Button>
      </div>
    </div>
  );
}
