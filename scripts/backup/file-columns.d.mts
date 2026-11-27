// Types for file-columns.mjs, plain JavaScript because the drill runs with bare node on a server with no build step.
export const FILE_COLUMNS: readonly string[];
export const NOT_FILE_COLUMNS: readonly string[];
export const LOOKS_LIKE_A_FILE_SQL: string;
export function unlistedColumns(candidates: string[]): string[];
export function fileColumnsOrRefusal(candidates: string[]): { columns: string[] } | { refused: string };
