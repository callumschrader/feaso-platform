import { describe, expect, it } from "vitest";
import { canEdit, editProblem, mayEdit, ARCHIVED, NOT_ALLOWED, type Actor } from "./save";
import { canShare, creatorName, FORMER, shareView, viewOnlyText, type Member } from "./shares";
import type { SiteRow, SiteShare } from "./types";

const who = (userId: string, role: Actor["role"]): Actor => ({ userId, orgId: "o", role });
const at = (shares: SiteShare[] = [], status = "full") => ({ site: { org_id: "o", created_by: "ana", status } as SiteRow, shares });
const share = (user_id: string, access: "view" | "edit"): SiteShare => ({ user_id, access });

describe("who may change a site", () => {
  it("Admins, its creator and an Analyst with edit access; never a Viewer", () => {
    expect(mayEdit(who("adm", "admin"), at())).toBe(true);
    expect(mayEdit(who("ana", "analyst"), at())).toBe(true);
    expect(mayEdit(who("ben", "analyst"), at())).toBe(false);
    expect(mayEdit(who("ben", "analyst"), at([share("ben", "view")]))).toBe(false);
    expect(mayEdit(who("ben", "analyst"), at([share("ben", "edit")]))).toBe(true);
    expect(mayEdit(who("ben", "analyst"), at([share("cat", "edit")]))).toBe(false);
    expect(mayEdit(who("vic", "viewer"), at([share("vic", "edit")]))).toBe(false);
    expect(mayEdit({ ...who("adm", "admin"), orgId: "other" }, at())).toBe(false);
  });

  it("nobody changes an archived site, Admins included", () => {
    expect(canEdit(who("adm", "admin"), at([], "not_proceeding"))).toBe(false);
    expect(editProblem(who("adm", "admin"), at([], "not_proceeding"))).toBe(ARCHIVED);
    expect(editProblem(who("ben", "analyst"), at([], "not_proceeding"))).toBe(NOT_ALLOWED);
    expect(editProblem(who("ana", "analyst"), at())).toBeNull();
  });

  it("only Admins and the creator share", () => {
    expect([who("adm", "admin"), who("ana", "analyst"), who("ben", "analyst"), who("ana", "viewer")].map((a) => canShare(a, at().site))).toEqual([true, true, false, false]);
  });
});

it("the Share list leaves out Admins and the creator, and a Viewer only views", () => {
  const members: Member[] = [
    { id: "adm", name: "Adam", role: "admin" },
    { id: "ana", name: "Ana", role: "analyst" },
    { id: "ben", name: "Ben", role: "analyst" },
    { id: "vic", name: "Vic", role: "viewer" },
  ];
  const v = shareView(at([share("vic", "edit"), share("adm", "view")]), members);
  expect(v.shared).toEqual([{ id: "vic", name: "Vic", role: "viewer", access: "view" }]);
  expect(v.others.map((m) => m.id)).toEqual(["ben"]);
  expect([creatorName(members, "ana"), creatorName(members, "gone"), creatorName(members, null), creatorName(null, "ana")]).toEqual(["Ana", FORMER, FORMER, null]);
});

it("the view-only line", () => {
  const t = (mayEdit: boolean, archived: boolean) => viewOnlyText({ mayEdit, archived, owner: "Ana" });
  expect(t(true, false)).toBeNull();
  expect(t(false, false)).toBe("View only — this site belongs to Ana");
  expect(t(true, true)).toBe("View only — archived");
  expect(t(false, true)).toBe("View only — archived, and this site belongs to Ana");
});
