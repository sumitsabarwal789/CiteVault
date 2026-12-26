import { describe, expect, it } from "vitest";
import { claimBefore, closestSentence, matchRuns } from "./highlight";

describe("claimBefore", () => {
  it("returns the sentence the marker is attached to", () => {
    const answer = "Remote work is allowed [1]. Staff get twenty vacation days [2][3].";
    expect(claimBefore(answer, answer.indexOf("[1]"))).toBe("Remote work is allowed");
    expect(claimBefore(answer, answer.indexOf("[3]"))).toBe("Staff get twenty vacation days");
  });

  it("handles a marker placed after the full stop", () => {
    const answer = "First point.[1] Second point.[2]";
    expect(claimBefore(answer, answer.indexOf("[2]"))).toBe("Second point.");
  });

  it("is empty when nothing comes before the marker", () => {
    expect(claimBefore("[1] text", 0)).toBe("");
  });
});

describe("closestSentence", () => {
  const passage = "Expense reports are due in thirty days. Employees accrue twenty vacation days per year.\n\nThe office closes at six.";

  it("picks the sentence with the most words in common", () => {
    expect(closestSentence(passage, "Employees get twenty vacation days")).toBe("Employees accrue twenty vacation days per year.");
  });

  it("keeps a sentence that wraps onto the next line whole", () => {
    expect(closestSentence("Staff accrue twenty days of paid\nvacation per year. Unused days expire.", "twenty days of vacation")).toBe(
      "Staff accrue twenty days of paid vacation per year.",
    );
  });

  it("returns null rather than guess from one shared word", () => {
    expect(closestSentence(passage, "The parking garage")).toBeNull();
    expect(closestSentence(passage, "")).toBeNull();
  });
});

describe("matchRuns", () => {
  const runs = ["Page title", "", "Employees accrue twenty", " ", "vacation days per year.", "Footer"];

  it("matches across runs whatever the whitespace, skipping blank runs", () => {
    expect(matchRuns(runs, "Employees  accrue twenty\nvacation days per year.")).toEqual([2, 4]);
  });

  it("includes a run that is only partly covered", () => {
    expect(matchRuns(runs, "twenty vacation")).toEqual([2, 4]);
  });

  it("returns nothing for text that isn't on the page", () => {
    expect(matchRuns(runs, "not here")).toEqual([]);
    expect(matchRuns(runs, "  ")).toEqual([]);
  });
});
