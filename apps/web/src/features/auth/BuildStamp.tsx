// Shows which commit the reviewed build came from, so stale-build feedback is impossible to give.
// Renders nothing when unstamped, because a footer claiming "dev" would be a claim nobody checked.

const COMMIT = import.meta.env.VITE_BUILD_COMMIT ?? "";
const BUILT_AT = import.meta.env.VITE_BUILD_TIME ?? "";

export function BuildStamp() {
  if (COMMIT === "" && BUILT_AT === "") return null;

  const built = BUILT_AT === "" ? null : new Date(BUILT_AT);
  const when =
    built === null || Number.isNaN(built.getTime())
      ? BUILT_AT
      : built.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

  return (
    <p dir="ltr" className="text-center text-[11px] text-ink-muted/70 tabular-nums">
      {COMMIT}
      {COMMIT !== "" && when !== "" ? " · " : ""}
      {when}
    </p>
  );
}
