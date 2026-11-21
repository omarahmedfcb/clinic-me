// OFFLINE-ASSESSMENT §6 (ruled 2026-11-21): a request that fails at the network level marks the line down; a write then waits, in memory
// and in order, under the Idempotency-Key it was first sent with, and is resent when /api/health answers again. Nothing is written to disk.
export interface ConnectionState { online: boolean; waiting: number }

let state: ConnectionState = { online: true, waiting: 0 };
const listeners = new Set<() => void>();
let probe: ReturnType<typeof setInterval> | null = null;
let lineBack: { promise: Promise<void>; resolve: () => void } | null = null;
let chain: Promise<unknown> = Promise.resolve();

export const PROBE_MS = 5_000;
export const IN_PROGRESS_RETRY_MS = 1_000;

function set(next: Partial<ConnectionState>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

export const connectionState = (): ConnectionState => state;
export function subscribeToConnection(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const isNetworkError = (error: unknown): boolean => error instanceof TypeError;

export function markOnline(): void {
  if (probe !== null) clearInterval(probe);
  probe = null;
  if (!state.online) set({ online: true });
  lineBack?.resolve();
  lineBack = null;
}

export function markOffline(): void {
  if (state.online) set({ online: false });
  if (probe === null) probe = setInterval(() => void checkLine(), PROBE_MS);
}

export async function checkLine(): Promise<void> {
  try {
    const response = await fetch("/api/health", { cache: "no-store" });
    if (response.ok) markOnline();
  } catch {
    markOffline();
  }
}

const waitForLine = (): Promise<void> => {
  if (state.online) return Promise.resolve();
  if (lineBack === null) {
    let resolve = (): void => {};
    const promise = new Promise<void>((done) => { resolve = done; });
    lineBack = { promise, resolve };
  }
  return lineBack.promise;
};

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

async function inProgress(response: Response): Promise<boolean> {
  if (response.status !== 409) return false;
  const body = (await response.clone().json().catch(() => null)) as { code?: string } | null;
  return body?.code === "IDEMPOTENT_IN_PROGRESS";
}

async function untilAnswered(send: () => Promise<Response>): Promise<Response> {
  for (;;) {
    try {
      const response = await send();
      markOnline();
      if (!(await inProgress(response))) return response;
      await sleep(IN_PROGRESS_RETRY_MS);
    } catch (error) {
      if (!isNetworkError(error)) throw error;
      markOffline();
      await waitForLine();
    }
  }
}

export async function sendResiliently(send: () => Promise<Response>, isWrite: boolean): Promise<Response> {
  if (!isWrite) {
    try {
      const response = await send();
      markOnline();
      return response;
    } catch (error) {
      if (isNetworkError(error)) markOffline();
      throw error;
    }
  }
  if (state.online && state.waiting === 0) {
    try {
      const response = await send();
      markOnline();
      if (!(await inProgress(response))) return response;
    } catch (error) {
      if (!isNetworkError(error)) throw error;
      markOffline();
    }
  }
  set({ waiting: state.waiting + 1 });
  const turn = chain.then(() => untilAnswered(send));
  chain = turn.catch(() => undefined);
  try {
    return await turn;
  } finally {
    set({ waiting: state.waiting - 1 });
  }
}

export const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function withIdempotencyKey(init: RequestInit): RequestInit {
  const headers: Record<string, string> = Object.fromEntries(new Headers(init.headers ?? {}).entries());
  if (headers["idempotency-key"] === undefined) headers["idempotency-key"] = crypto.randomUUID();
  return { ...init, headers };
}

if (typeof window !== "undefined") {
  window.addEventListener("offline", () => markOffline());
  window.addEventListener("online", () => void checkLine());
}

export function resetConnection(): void {
  if (probe !== null) clearInterval(probe);
  probe = null;
  lineBack = null;
  chain = Promise.resolve();
  state = { online: true, waiting: 0 };
  for (const listener of listeners) listener();
}
