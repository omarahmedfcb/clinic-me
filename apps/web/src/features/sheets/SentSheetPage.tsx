// CHARTS-DESIGN §17.3: `/s/<token>`, the sheet a doctor sent on WhatsApp. No login: the address is the credential. `?render=1` is the
// server's browser making the PDF, which gets the sheet alone and a flag once it is laid out, as the visit papers' page does.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Spinner } from "../../design-system/Spinner.tsx";
import { usePrintHost } from "../visits/PrintDocuments.tsx";
import { PRINT_STYLESHEET } from "../visits/print-styles.ts";
import { PRINTED_AS, SentSheet } from "./SentSheet.tsx";
import { loadSentSheet, sheetPdfUrl, type PublicSentSheet } from "./sheets-api.ts";

const COPY = {
  loading: "جارٍ تحميل المستند",
  unavailable: "هذا الرابط غير صالح أو انتهت صلاحيته. يرجى التواصل مع العيادة للحصول على نسخة من المستند.",
  private: "هذا المستند خاص بك. لا تشارك هذا الرابط مع أحد.",
  download: "تحميل PDF",
  downloadHint: "قد يستغرق التحميل بضع ثوانٍ.",
} as const;

export const isSentSheetPath = (): boolean => window.location.pathname.startsWith("/s/");
const tokenFromPath = (): string => window.location.pathname.split("/")[2] ?? "";

export function SentSheetPage() {
  const token = tokenFromPath();
  const renderMode = new URLSearchParams(window.location.search).get("render") === "1";
  const [state, setState] = useState<{ kind: "loading" } | { kind: "gone" } | { kind: "ready"; sheet: PublicSentSheet }>({ kind: "loading" });

  useEffect(() => {
    const meta = Object.assign(document.createElement("meta"), { name: "referrer", content: "no-referrer" });
    const robots = Object.assign(document.createElement("meta"), { name: "robots", content: "noindex, nofollow" });
    document.head.append(meta, robots);
    return () => { meta.remove(); robots.remove(); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void loadSentSheet(token, renderMode).then((sheet) => { if (!cancelled) setState(sheet === null ? { kind: "gone" } : { kind: "ready", sheet }); });
    return () => { cancelled = true; };
  }, [token, renderMode]);

  if (state.kind === "loading") {
    return <main dir="rtl" lang="ar" className="flex min-h-screen items-center justify-center gap-3 bg-neutral-50 p-6 text-neutral-700"><Spinner /><span>{COPY.loading}</span></main>;
  }
  if (state.kind === "gone") {
    return <main dir="rtl" lang="ar" className="flex min-h-screen items-center justify-center bg-neutral-50 p-6"><p className="max-w-md text-center text-neutral-800" data-testid="sheet-gone">{COPY.unavailable}</p></main>;
  }
  if (renderMode) return <PrintMode sheet={state.sheet} />;

  return (
    <main dir="rtl" lang="ar" className="min-h-screen bg-neutral-50 px-4 py-6 text-neutral-900">
      <div className="mx-auto max-w-3xl">
        <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold">{state.sheet.clinic.name}</h1>
            <p className="mt-1 text-sm text-neutral-600">{COPY.private}</p>
          </div>
          <a href={sheetPdfUrl(token)} rel="noreferrer" className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-semibold text-white" data-testid="sheet-pdf">{COPY.download}</a>
        </header>
        <div className="overflow-x-auto rounded-lg border border-neutral-300 bg-white"><div className="min-w-[640px]"><SentSheet sheet={state.sheet} /></div></div>
        <p className="mt-4 text-center text-xs text-neutral-500">{COPY.downloadHint}</p>
      </div>
    </main>
  );
}

function PrintMode({ sheet }: { sheet: PublicSentSheet }) {
  const host = usePrintHost();
  useEffect(() => {
    if (host === null) return;
    let cancelled = false;
    document.body.dataset["printSheet"] = PRINTED_AS[sheet.kind];
    const images = Array.from(host.querySelectorAll("img"));
    void Promise.all([document.fonts?.ready, ...images.map((image) => (image.complete ? Promise.resolve() : image.decode().catch(() => undefined)))])
      .then(() => requestAnimationFrame(() => requestAnimationFrame(() => { if (!cancelled) window.__DOCUMENT_READY__ = true; })));
    return () => { cancelled = true; };
  }, [host, sheet.kind]);
  if (host === null) return null;
  return createPortal(<><style>{PRINT_STYLESHEET}</style><SentSheet sheet={sheet} /></>, host);
}
