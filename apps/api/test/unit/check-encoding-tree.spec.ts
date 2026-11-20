// The verify-time encoding check (ruled 2026-11-20): every tracked file, through the pre-push hook's own rules.
// It refuses U+FFFD, and a run of three question marks in a quoted string — what a fully mangled Arabic literal leaves; false positives below.
type Finding = { file: string; line: string; reason: string };

describe("the verify-time encoding check over the tree", () => {
  let scan: (files: { path: string; content: string }[]) => Finding[];

  beforeAll(async () => {
    const { treeAsDiff } = await import("../../../../scripts/check-encoding-tree.mjs");
    const { findEncodingDamage } = await import("../../../../scripts/check-encoding.mjs");
    scan = (files) => findEncodingDamage(treeAsDiff(files));
  });

  test("a clean Arabic string literal passes", () => {
    expect(scan([{ path: "apps/web/src/i18n/strings.ts", content: '  "a.b": "مريض",' }])).toEqual([]);
  });

  test("an Arabic literal mangled to question marks is refused, file named", () => {
    const found = scan([{ path: "apps/web/src/i18n/strings.ts", content: 'const ok = 1;\n  "a.b": "???? ??? ??????",' }]);
    expect(found).toHaveLength(1);
    expect(found[0]?.file).toBe("apps/web/src/i18n/strings.ts");
  });

  test("a literal half-mangled, Arabic beside the question marks, is refused", () => {
    expect(scan([{ path: "x.ts", content: 'const n = "أحمد ??? الشناوي";' }])).toHaveLength(1);
  });

  test("U+FFFD anywhere in a tracked file is refused", () => {
    expect(scan([{ path: "x.sql", content: "INSERT INTO t VALUES ('م�ر');" }])[0]?.reason).toContain("U+FFFD");
  });

  test("false positives, refused on purpose: any quoted ??? with no Arabic, such as a placeholder or a regex", () => {
    expect(scan([{ path: "x.ts", content: 'const placeholder = "???";' }])).toHaveLength(1);
  });

  test("a deliberate quotation is excused by an allow comment on the line, as in CLAUDE.md", () => {
    expect(scan([{ path: "CLAUDE.md", content: 'stored `"???? ???"` as the name <!-- encoding-check: allow -->' }])).toEqual([]);
  });
});
