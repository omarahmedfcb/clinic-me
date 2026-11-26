// LOCAL-ARCHIVE-DESIGN §2: the slice of the File System Access API the archive uses, behind interfaces so the specs stand it in from
// memory; the real one is desktop Chrome or Edge only, and the chosen folder's handle is kept in IndexedDB, as a path cannot be.
export type Permission = "granted" | "prompt" | "denied";

export interface WritableLike { write(data: Uint8Array | string): Promise<void>; close(): Promise<void> }
export interface FileHandleLike { kind: "file"; name: string; getFile(): Promise<File>; createWritable(): Promise<WritableLike> }
export interface DirHandleLike {
  kind: "directory";
  name: string;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirHandleLike>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike>;
  values(): AsyncIterable<DirHandleLike | FileHandleLike>;
  queryPermission(options: { mode: "read" | "readwrite" }): Promise<Permission>;
  requestPermission(options: { mode: "read" | "readwrite" }): Promise<Permission>;
}

export interface HandleStore { load(): Promise<DirHandleLike | null>; save(handle: DirHandleLike): Promise<void> }
export interface FileSystemAccess {
  supported: boolean;
  pickArchiveRoot(): Promise<DirHandleLike | null>;
  store: HandleStore;
}

type Picker = (options: Record<string, unknown>) => Promise<DirHandleLike>;
const picker = (): Picker | undefined => (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker;

async function pick(options: Record<string, unknown>): Promise<DirHandleLike | null> {
  try {
    return await picker()!(options);
  } catch (error) {
    if ((error as { name?: string }).name === "AbortError") return null;
    throw error;
  }
}

function indexedDbStore(): HandleStore {
  const open = () => new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("nomed-archive", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("handles");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const run = async <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) => {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const request = work(db.transaction("handles", mode).objectStore("handles"));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  };
  return {
    load: async () => { try { return ((await run("readonly", (s) => s.get("root"))) as DirHandleLike | undefined) ?? null; } catch { return null; } },
    save: async (handle) => { await run("readwrite", (s) => s.put(handle, "root")); },
  };
}

export function browserFileSystem(): FileSystemAccess {
  const desktop = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(pointer: fine)").matches && !/Mobi|Android/i.test(navigator.userAgent);
  return {
    supported: picker() !== undefined && desktop && typeof indexedDB !== "undefined",
    pickArchiveRoot: () => pick({ id: "nomed-archive", mode: "readwrite", startIn: "documents" }),
    store: indexedDbStore(),
  };
}
