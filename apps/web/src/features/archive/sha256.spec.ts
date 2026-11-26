// LOCAL-ARCHIVE-DESIGN §9: the SHA-256 written here agrees with Web Crypto's on the standard vectors, and on data fed in chunks that
// straddle every block boundary.
import { expect, test } from "vitest";
import { Sha256 } from "./sha256.ts";

const webCrypto = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes))), (b) => b.toString(16).padStart(2, "0")).join("");
const bytesOf = (length: number) => Uint8Array.from({ length }, (_, i) => (i * 31 + 7) & 0xff);

test("the FIPS 180-4 vectors: the empty string and abc", () => {
  expect(new Sha256().hex()).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  expect(new Sha256().update(new TextEncoder().encode("abc")).hex()).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test.each([0, 1, 55, 56, 63, 64, 65, 127, 128, 1000, 70_001])("%i bytes in uneven chunks hash as Web Crypto hashes them whole", async (length) => {
  const data = bytesOf(length);
  const hasher = new Sha256();
  for (let at = 0, step = 1; at < data.length; at += step, step = (step * 7 + 3) % 97 + 1) hasher.update(data.subarray(at, at + step));
  expect(hasher.hex()).toBe(await webCrypto(data));
});
