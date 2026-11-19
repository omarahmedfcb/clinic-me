// The inbound «إيقاف» (ruled 2026-11-18): the whole message after trimming, tatweel and trailing punctuation, never a word inside a
// sentence. Pure, so the unit project can hold it without a database.
const STOP_WORDS = new Set(["إيقاف", "ايقاف", "أيقاف", "stop"]);

export const isStopRequest = (text: string): boolean =>
  STOP_WORDS.has(text.normalize("NFC").replace(/ـ/g, "").replace(/[\s.!؟?،,]+$/u, "").trim().toLowerCase());
