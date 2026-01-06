import { describe, it, expect } from "bun:test";
import { convertStringsToNumbers } from "./convertStringsToNumbers";

describe("convertStringsToNumbers", () => {
  it("converts numeric strings to numbers at root level", () => {
    expect(convertStringsToNumbers("42")).toBe(42);
    expect(convertStringsToNumbers("3.14")).toBe(3.14);
  });

  it("leaves non-numeric strings unchanged", () => {
    expect(convertStringsToNumbers("abc")).toBe("abc");
    expect(convertStringsToNumbers("12a")).toBe("12a");
  });

  it("recursively converts inside arrays", () => {
    const input = ["1", "a", "2.5", "0", "-3"]; 
    const output = convertStringsToNumbers(input);
    expect(output).toEqual([1, "a", 2.5, 0, -3]);
  });

  it("recursively converts inside nested objects", () => {
    const input = {
      a: "10",
      b: {
        c: "-2.75",
        d: "xyz",
        e: ["0", "5", { f: "100" }],
      },
    };
    const output = convertStringsToNumbers(input);
    expect(output).toEqual({
      a: 10,
      b: {
        c: -2.75,
        d: "xyz",
        e: [0, 5, { f: 100 }],
      },
    });
  });

  it("returns non-object values as-is (undefined, null, boolean)", () => {
    // @ts-ignore - testing runtime behavior with non-object inputs
    expect(convertStringsToNumbers(undefined)).toBe(undefined);
    // @ts-ignore - testing runtime behavior with non-object inputs
    expect(convertStringsToNumbers(null)).toBe(null);
    // @ts-ignore - testing runtime behavior with non-object inputs
    expect(convertStringsToNumbers(true)).toBe(true);
  });
});


