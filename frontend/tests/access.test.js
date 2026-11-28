import { describe, expect, it } from "vitest";
import { canOpen, homeFor, seesEveryFlag } from "../lib/access";

describe("canOpen", () => {
  it("lets a judge open the Judge Panel only", () => {
    expect(canOpen("judge", "/judge-panel")).toBe(true);
    expect(canOpen("judge", "/judging")).toBe(false);
    expect(canOpen("judge", "/")).toBe(false);
  });

  it("lets the head judge open Judging and the Judge Panel", () => {
    expect(canOpen("headJudge", "/judging")).toBe(true);
    expect(canOpen("headJudge", "/judge-panel")).toBe(true);
    expect(canOpen("headJudge", "/events")).toBe(false);
  });

  it("lets an admin open every page, including ones not listed", () => {
    expect(canOpen("admin", "/judge-panel")).toBe(true);
    expect(canOpen("admin", "/format")).toBe(true);
    expect(canOpen("admin", "/some-new-page")).toBe(true);
  });
});

describe("seesEveryFlag", () => {
  it("is the head judge and the admin, not a judge", () => {
    expect(seesEveryFlag("judge")).toBe(false);
    expect(seesEveryFlag("headJudge")).toBe(true);
    expect(seesEveryFlag("admin")).toBe(true);
  });
});

describe("homeFor", () => {
  it("sends each level to its own main page", () => {
    expect(homeFor("judge")).toBe("/judge-panel");
    expect(homeFor("headJudge")).toBe("/judging");
    expect(homeFor("admin")).toBe("/");
  });
});
