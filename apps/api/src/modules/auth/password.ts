import { Algorithm, hash, verify } from "@node-rs/argon2";

/**
 * Argon2id per docs/PHASE-1.md's authentication requirement and OWASP's password-storage
 * recommendation. Explicit even though Argon2id is @node-rs/argon2's own default -- a reader
 * should not have to check the library's docs to know this is a deliberate security choice, not
 * an incidental one. memoryCost/timeCost/parallelism are left at the library's defaults (19 MiB,
 * 2 iterations, 1 thread), which already sit at OWASP's current baseline recommendation.
 */
export async function hashPassword(plain: string): Promise<string> {
  return hash(plain, { algorithm: Algorithm.Argon2id });
}

/**
 * Argon2 hash strings are self-describing (algorithm, version, memory/time cost, and salt are
 * all encoded in the string itself), so verification needs no options to match against whatever
 * hashPassword() was called with -- including if those parameters change in the future for newly
 * hashed passwords while old hashes stay verifiable.
 */
export async function verifyPasswordHash(passwordHash: string, plain: string): Promise<boolean> {
  return verify(passwordHash, plain);
}
