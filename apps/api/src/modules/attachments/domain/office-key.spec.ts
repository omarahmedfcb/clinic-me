// The office's bill keys: tenant first, its own shape, and nothing a path can escape through or another key shape can pass as.
import { isSafeOfficeKey, officeKeyFor } from "./office-key.ts";
import { isSafePhotoKey } from "./photo-key.ts";

const TENANT = "01a09199-9d9e-7322-a6b3-c092e5d9b924";
const FILE = "01a091ea-238b-7065-8c82-8fc9e94bed0f";

describe("office file storage keys", () => {
  test("a key this system produced is accepted, tenant first, for every accepted extension", () => {
    for (const extension of ["png", "jpg", "webp", "gif", "pdf"]) {
      const key = officeKeyFor({ tenantId: TENANT, fileId: FILE, extension });
      expect(key).toBe(`${TENANT}/office/${FILE}.${extension}`);
      expect(isSafeOfficeKey(key)).toBe(true);
    }
  });

  test("traversal, absolute paths, other extensions and other key shapes are refused", () => {
    expect(isSafeOfficeKey(`${TENANT}/office/../../etc/passwd`)).toBe(false);
    expect(isSafeOfficeKey(`${TENANT}/office/${FILE}.png/../x.png`)).toBe(false);
    expect(isSafeOfficeKey(`/${TENANT}/office/${FILE}.png`)).toBe(false);
    expect(isSafeOfficeKey(`${TENANT}/office/${FILE}.exe`)).toBe(false);
    expect(isSafeOfficeKey(`${TENANT}/photos/${FILE}/${FILE}.png`)).toBe(false);
    expect(isSafePhotoKey(officeKeyFor({ tenantId: TENANT, fileId: FILE, extension: "png" }))).toBe(false);
  });
});
