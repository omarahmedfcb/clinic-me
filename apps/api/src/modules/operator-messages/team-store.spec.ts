import { resolve } from "node:path";
import { teamStoreRoot } from "./team-store.ts";

const ROOT = resolve("/srv/clinic-os/attachments");

describe("the team store is apart from patient attachments (Q13)", () => {
  test("by default it sits beside the attachments root, never inside it", () => {
    expect(teamStoreRoot({ ATTACHMENTS_STORAGE_ROOT: ROOT })).toBe(resolve(`${ROOT}-team-messages`));
  });

  test("an explicit root elsewhere is used as given", () => {
    expect(teamStoreRoot({ ATTACHMENTS_STORAGE_ROOT: ROOT, TEAM_MESSAGES_STORAGE_ROOT: resolve("/srv/clinic-os/team") })).toBe(resolve("/srv/clinic-os/team"));
  });

  test.each([
    ["the same directory", ROOT],
    ["a directory inside it", resolve(ROOT, "team")],
    ["a directory holding it", resolve("/srv/clinic-os")],
  ])("refuses %s", (_label, team) => {
    expect(() => teamStoreRoot({ ATTACHMENTS_STORAGE_ROOT: ROOT, TEAM_MESSAGES_STORAGE_ROOT: team })).toThrow(/apart from ATTACHMENTS_STORAGE_ROOT/);
  });

  test("in production there is no default: a sibling there is the container's own disk", () => {
    expect(() => teamStoreRoot({ NODE_ENV: "production", ATTACHMENTS_STORAGE_ROOT: ROOT })).toThrow(/required in production/);
    expect(teamStoreRoot({ NODE_ENV: "production", ATTACHMENTS_STORAGE_ROOT: ROOT, TEAM_MESSAGES_STORAGE_ROOT: resolve("/srv/clinic-os/team-messages") })).toBe(resolve("/srv/clinic-os/team-messages"));
  });

  test("refuses a relative root, and no root at all", () => {
    expect(() => teamStoreRoot({ TEAM_MESSAGES_STORAGE_ROOT: "uploads/team" })).toThrow(/absolute path/);
    expect(() => teamStoreRoot({})).toThrow(/is not set/);
  });
});
