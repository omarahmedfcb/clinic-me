// QA 2026-11-28 P15: a cell starting with =, +, - or @ (or a tab or carriage return) runs as a formula in Excel, so every text cell the
// app writes is prefixed with an apostrophe (OWASP) and an import refuses such a name or note. A dash then a space is a bullet (#327).
const FORMULA_START = /^(?:[=+@\t\r]|-(?! ))/;

export const looksLikeFormula = (value: string): boolean => FORMULA_START.test(value);

export const spreadsheetText = (value: string): string => (looksLikeFormula(value) ? `'${value}` : value);
