// LOCAL-ARCHIVE-DESIGN §9: an in-memory stand-in for the File System Access API: directories, files written in chunks, a scripted
// permission per folder, a picker that can be cancelled, and a handle store a test can clear the way clearing site data does.
import type { DirHandleLike, FileHandleLike, FileSystemAccess, Permission, WritableLike } from "./file-system.ts";

export class FakeFile implements FileHandleLike {
  readonly kind = "file" as const;
  bytes = new Uint8Array(0);
  constructor(readonly name: string, readonly type = "") {}
  async getFile(): Promise<File> { return new File([this.bytes.slice()], this.name, { type: this.type }); }
  async createWritable(): Promise<WritableLike> {
    const parts: Uint8Array[] = [];
    return {
      write: async (data) => { parts.push(typeof data === "string" ? new TextEncoder().encode(data) : data.slice()); },
      close: async () => {
        const total = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
        let at = 0;
        for (const part of parts) { total.set(part, at); at += part.length; }
        this.bytes = total;
      },
    };
  }
}

export class FakeDir implements DirHandleLike {
  readonly kind = "directory" as const;
  readonly children = new Map<string, FakeDir | FakeFile>();
  permission: Permission = "granted";
  requests = 0;
  constructor(readonly name: string) {}
  async getDirectoryHandle(name: string, options: { create?: boolean } = {}): Promise<DirHandleLike> {
    const found = this.children.get(name);
    if (found instanceof FakeDir) return found;
    if (found !== undefined || !options.create) throw Object.assign(new Error(`${name} not found`), { name: "NotFoundError" });
    const made = new FakeDir(name);
    this.children.set(name, made);
    return made;
  }
  async getFileHandle(name: string, options: { create?: boolean } = {}): Promise<FileHandleLike> {
    const found = this.children.get(name);
    if (found instanceof FakeFile) return found;
    if (found !== undefined || !options.create) throw Object.assign(new Error(`${name} not found`), { name: "NotFoundError" });
    const made = new FakeFile(name, /\.pdf$/.test(name) ? "application/pdf" : /\.png$/.test(name) ? "image/png" : "");
    this.children.set(name, made);
    return made;
  }
  async *values(): AsyncIterable<FakeDir | FakeFile> { yield* this.children.values(); }
  async queryPermission(): Promise<Permission> { return this.permission; }
  async requestPermission(): Promise<Permission> {
    this.requests += 1;
    if (this.permission === "prompt") this.permission = this.answer;
    return this.permission;
  }
  answer: Permission = "granted";
  file(path: string): FakeFile | undefined {
    const [head, ...rest] = path.split("/");
    const child = this.children.get(head!);
    return rest.length === 0 ? (child instanceof FakeFile ? child : undefined) : child instanceof FakeDir ? child.file(rest.join("/")) : undefined;
  }
}

export function fakeComputer(options: { supported?: boolean } = {}) {
  const documents = new FakeDir("Documents");
  let kept: DirHandleLike | null = null;
  const picks: string[] = [];
  let nextPick: () => FakeDir | null = () => documents;
  const fs: FileSystemAccess = {
    supported: options.supported ?? true,
    pickArchiveRoot: async () => { picks.push("archive"); return nextPick(); },
    store: { load: async () => kept, save: async (handle) => { kept = handle; } },
  };
  return {
    fs, documents, picks,
    archive: () => documents.children.get("NOMED Archive") as FakeDir | undefined,
    clearSiteData: () => { kept = null; },
    onPick: (pick: () => FakeDir | null) => { nextPick = pick; },
  };
}
