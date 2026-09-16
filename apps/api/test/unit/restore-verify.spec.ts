/**
 * The restore drill's judgements. Every one of these is a way a backup can restore successfully and
 * still be worthless, so each is asserted in the failing direction as well as the passing one.
 *
 * The case the old §7 procedure passed — every row back, every file gone — is pinned twice: once on
 * the file count against the source, and once on files against the `attachments` rows that point
 * at them.
 */

describe("the restore drill's checks", () => {
  let verify: {
    newestCompletePair: (keys: string[]) => { stamp: string; dump: string; attachments: string } | null;
    compareRowCounts: (source: Record<string, number>, restored: Record<string, number>) => string[];
    compareAttachments: (input: {
      sourceFiles: number;
      restoredFiles: number;
      rowsInRestore: number;
    }) => string[];
    compareDigests: (source: Record<string, string>, restored: Record<string, string>) => string[];
  };

  beforeAll(async () => {
    verify = await import("../../../../scripts/backup/verify.mjs");
  });

  const dump = (stamp: string) => `clinic-os-${stamp}.dump.age`;
  const archive = (stamp: string) => `clinic-os-attachments-${stamp}.tar.gz.age`;

  describe("choosing which backup to restore", () => {
    test("takes the newest stamp that has both artefacts", () => {
      const pair = verify.newestCompletePair([
        dump("20260914T023000Z"),
        archive("20260914T023000Z"),
        dump("20260916T023000Z"),
        archive("20260916T023000Z"),
      ]);
      expect(pair?.stamp).toBe("20260916T023000Z");
    });

    test("skips a night whose archive never uploaded, rather than pairing across nights", () => {
      // The dangerous case: newest-of-each independently would pair the 16th's dump with the 14th's
      // files, and every attachment written on the 15th would be missing without a word.
      const pair = verify.newestCompletePair([
        dump("20260914T023000Z"),
        archive("20260914T023000Z"),
        dump("20260916T023000Z"),
      ]);
      expect(pair?.stamp).toBe("20260914T023000Z");
      expect(pair?.dump).toBe(dump("20260914T023000Z"));
      expect(pair?.attachments).toBe(archive("20260914T023000Z"));
    });

    test("returns null when no night is complete, rather than restoring half a backup", () => {
      expect(verify.newestCompletePair([dump("20260916T023000Z")])).toBeNull();
      expect(verify.newestCompletePair([])).toBeNull();
      expect(verify.newestCompletePair(["someone-elses-file.tar"])).toBeNull();
    });
  });

  describe("row counts", () => {
    test("says nothing when every table matches", () => {
      expect(verify.compareRowCounts({ patients: 120, visits: 340 }, { patients: 120, visits: 340 })).toEqual([]);
    });

    test("names the table and both numbers when a count differs", () => {
      const problems = verify.compareRowCounts({ patients: 120 }, { patients: 119 });
      expect(problems).toEqual(["patients: source 120, restored 119"]);
    });

    test("catches a table that did not restore at all", () => {
      expect(verify.compareRowCounts({ patients: 120, visits: 340 }, { patients: 120 })[0]).toContain(
        "visits: missing from the restore",
      );
    });

    test("catches a table in the restore that is not in the source", () => {
      expect(verify.compareRowCounts({ patients: 120 }, { patients: 120, ghost: 1 })[0]).toContain(
        "ghost: present in the restore and not in the source",
      );
    });

    test("an empty table that is empty in both is not a mismatch", () => {
      expect(verify.compareRowCounts({ audit_logs: 0 }, { audit_logs: 0 })).toEqual([]);
    });
  });

  describe("attachments — the half the old drill could not see", () => {
    test("passes when files match the source and the rows that point at them", () => {
      expect(verify.compareAttachments({ sourceFiles: 42, restoredFiles: 42, rowsInRestore: 42 })).toEqual([]);
    });

    test("fails a restore that brought back every row and not one file", () => {
      // DEPLOY.md §7's stated blind spot, and the reason this script replaces that procedure: the
      // rows are all there, so a count-only drill reports success.
      const problems = verify.compareAttachments({ sourceFiles: 42, restoredFiles: 0, rowsInRestore: 42 });
      expect(problems).toHaveLength(2);
      expect(problems.join(" ")).toContain("downloads fail");
    });

    test("fails when a single file is missing from the archive", () => {
      const problems = verify.compareAttachments({ sourceFiles: 42, restoredFiles: 41, rowsInRestore: 42 });
      expect(problems[0]).toBe("attachment files: source 42, restored 41");
    });

    test("fails when files restored but the rows did not", () => {
      expect(verify.compareAttachments({ sourceFiles: 42, restoredFiles: 42, rowsInRestore: 0 })).toHaveLength(1);
    });
  });

  describe("bytes, not just names", () => {
    test("passes identical digests", () => {
      expect(verify.compareDigests({ "a/scan.pdf": "abc" }, { "a/scan.pdf": "abc" })).toEqual([]);
    });

    test("catches a file restored with different bytes", () => {
      // A truncated or corrupted file has the right name and the wrong contents, which a file count
      // cannot distinguish from a good restore.
      expect(verify.compareDigests({ "a/scan.pdf": "abc" }, { "a/scan.pdf": "def" })[0]).toContain(
        "restored bytes differ",
      );
    });

    test("catches a file that is absent from the archive", () => {
      expect(verify.compareDigests({ "a/scan.pdf": "abc" }, {})[0]).toContain("not in the restored archive");
    });
  });
});
