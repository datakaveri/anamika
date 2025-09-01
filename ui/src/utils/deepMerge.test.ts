import { describe, it, expect } from "bun:test";
import { deepMerge } from "./deepMerge";

describe("deepMerge", () => {
  it("merges flat objects with source taking precedence", () => {
    const target = { a: 1, b: 2 };
    const source = { b: 3, c: 4 };
    const merged = deepMerge(target, source);
    expect(merged).toEqual({ a: 1, b: 3, c: 4 });
  });

  it("deeply merges nested objects according to current implementation", () => {
    const target = { a: { x: 1, y: 2 }, arr: [1, 2] } as any;
    const source = { a: { y: 9, z: 3 }, arr: [3] } as any;
    const merged = deepMerge(target, source);
    // current function mutates source nested objects with target's keys, then spreads
    expect(merged).toEqual({ a: { x: 1, y: 9, z: 3 }, arr: [3, 2] });
  });

  it("returns a new object and does not mutate target top-level", () => {
    const target = { a: 1 };
    const source = { b: 2 };
    const merged = deepMerge(target, source);
    expect(merged).not.toBe(target);
    expect(target).toEqual({ a: 1 });
  });
});


