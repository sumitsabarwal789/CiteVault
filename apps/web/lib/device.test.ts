import { describe, expect, it } from "vitest";
import { createSlowCheck, looksWeak } from "./device";

describe("looksWeak", () => {
  it("treats unknown hardware as capable", () => expect(looksWeak({})).toBe(false));
  it("spots little memory, few cores and slow or metered connections", () => {
    expect(looksWeak({ deviceMemory: 2 })).toBe(true);
    expect(looksWeak({ hardwareConcurrency: 2 })).toBe(true);
    expect(looksWeak({ connection: { saveData: true } })).toBe(true);
    expect(looksWeak({ connection: { effectiveType: "3g" } })).toBe(true);
    expect(looksWeak({ deviceMemory: 8, hardwareConcurrency: 4, connection: { effectiveType: "4g" } })).toBe(false);
  });
});

describe("createSlowCheck", () => {
  const run = (gap: number, frames = 200) => {
    const check = createSlowCheck();
    let slow = false;
    for (let i = 1; i <= frames; i++) slow = check(1000 + i * gap) || slow;
    return slow;
  };
  it("accepts 60 and 30 frames a second", () => {
    expect(run(16.7)).toBe(false);
    expect(run(33.4)).toBe(false);
  });
  it("reports 15 frames a second", () => expect(run(66)).toBe(true));
  it("ignores long gaps", () => expect(run(800)).toBe(false));
});
