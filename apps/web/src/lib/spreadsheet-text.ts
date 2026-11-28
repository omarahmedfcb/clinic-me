// QA 2026-11-28 P15: a CSV text cell starting with =, +, - or @ (or a tab or carriage return) is prefixed with an apostrophe, OWASP's
// neutralisation, as the API's exports are (apps/api/src/common/spreadsheet-text.ts). A dash then a space is a bullet (ruled on #327).
export const spreadsheetText = (value: string): string => (/^(?:[=+@\t\r]|-(?! ))/.test(value) ? `'${value}` : value);
