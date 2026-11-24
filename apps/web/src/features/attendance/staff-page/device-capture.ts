// ATTENDANCE-DESIGN v2 §3: the front camera and the face, on the device. A frame is drawn small and sent as JPEG under the server's cap;
// the face is found and described by @vladmandic/face-api, loaded only on this page, with its models served from /face-models.
export type CameraResult = { ok: true; stream: MediaStream } | { ok: false };
export interface FaceEngine { describe(source: HTMLCanvasElement): Promise<number[] | null> }

export async function openCamera(): Promise<CameraResult> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    return { ok: true, stream };
  } catch {
    return { ok: false };
  }
}

export const closeCamera = (stream: MediaStream | null): void => stream?.getTracks().forEach((track) => track.stop());

const MAX_BASE64 = 78_000;

export function captureFrame(video: HTMLVideoElement, width = 360): { canvas: HTMLCanvasElement; jpeg: string } {
  const canvas = document.createElement("canvas");
  const scale = width / Math.max(1, video.videoWidth || width);
  canvas.width = width;
  canvas.height = Math.round((video.videoHeight || width * 0.75) * scale);
  canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
  let quality = 0.8;
  let data = canvas.toDataURL("image/jpeg", quality);
  while (data.length > MAX_BASE64 && quality > 0.3) {
    quality -= 0.15;
    data = canvas.toDataURL("image/jpeg", quality);
  }
  return { canvas, jpeg: data.slice(data.indexOf(",") + 1) };
}

export const faceDistance = (a: readonly number[], b: readonly number[]): number => Math.sqrt(a.reduce((sum, value, i) => sum + (value - (b[i] ?? 0)) ** 2, 0));

let loaded: Promise<typeof import("@vladmandic/face-api")> | null = null;

export const faceApiEngine: FaceEngine = {
  async describe(source) {
    loaded ??= import("@vladmandic/face-api").then(async (api) => {
      await Promise.all([api.nets.tinyFaceDetector.loadFromUri("/face-models"), api.nets.faceLandmark68Net.loadFromUri("/face-models"),
        api.nets.faceRecognitionNet.loadFromUri("/face-models")]);
      return api;
    });
    const api = await loaded;
    const found = await api.detectSingleFace(source, new api.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 })).withFaceLandmarks().withFaceDescriptor();
    return found === undefined ? null : Array.from(found.descriptor);
  },
};
