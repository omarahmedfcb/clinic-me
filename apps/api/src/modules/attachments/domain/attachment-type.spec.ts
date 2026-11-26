import { sniff, sniffAttachment } from "./sniff.ts";
import { declaredTypeConflict } from "./declared-type.ts";
import { isSafeStorageKey } from "./storage-key.ts";

// LOCAL-ARCHIVE-DESIGN §12 (#322 ruling): a zip within the cap is a clinical attachment, decided by its bytes as every other type is;
// the shared sniffer behind the logo and expense receipts stays images and PDF only.
const ZIP = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00, ...Array.from({ length: 64 }, (_, i) => i)]);
const EMPTY_ZIP = Uint8Array.from([0x50, 0x4b, 0x05, 0x06, ...Array.from({ length: 18 }, () => 0)]);
const ID = "0193b0c4-1111-7111-8111-111111111111";

test("a zip's bytes are admitted as a clinical attachment, stored under .zip", () => {
  expect(sniffAttachment(ZIP)).toEqual({ ok: true, mimeType: "application/zip", extension: "zip" });
  expect(isSafeStorageKey(`${ID}/${ID}/${ID}.zip`)).toBe(true);
});

test("the shared sniffer behind the logo and expense receipts still refuses a zip", () => {
  expect(sniff(ZIP)).toEqual({ ok: false, reason: "UNSUPPORTED" });
});

test("an empty zip holds no study and is refused", () => {
  expect(sniffAttachment(EMPTY_ZIP)).toEqual({ ok: false, reason: "UNSUPPORTED" });
});

test("a zip named .zip, or declared as Windows declares it, is consistent", () => {
  expect(declaredTypeConflict("application/zip", "ct-chest.zip", "application/zip")).toBeNull();
  expect(declaredTypeConflict("application/zip", "ct-chest.zip", "application/x-zip-compressed")).toBeNull();
  expect(declaredTypeConflict("application/zip", "ct-chest.ZIP", "application/octet-stream")).toBeNull();
});

test("zip bytes under another name are refused, so a document or an installer cannot pass as a study", () => {
  for (const name of ["letter.docx", "sheet.xlsx", "app.apk", "tool.jar", "scan"]) {
    expect(declaredTypeConflict("application/zip", name, "application/octet-stream")).toMatchObject({ actual: "application/zip", source: "extension" });
  }
  expect(declaredTypeConflict("application/pdf", "report.zip", "application/pdf")).toMatchObject({ claimed: ".zip", source: "extension" });
});
