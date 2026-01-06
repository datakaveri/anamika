import { describe, it, expect } from "bun:test";
import { formatEpsilon as format2 } from "./epsTo2Decimals";
import { formatEpsilon as format3 } from "./epsTo3Decimals";

describe("epsilon formatting helpers", () => {
  it("format2: 2 decimals below 0.1, else 1 decimal", () => {
    expect(format2(0.009)).toBe("0.01");
    expect(format2(0.099)).toBe("0.10");
    expect(format2(0.1)).toBe("0.1");
    expect(format2(1)).toBe("1.0");
  });

  it("format3: 3 decimals below 0.01, 2 below 0.1, else 1", () => {
    expect(format3(0.0094)).toBe("0.009");
    expect(format3(0.0096)).toBe("0.010");
    expect(format3(0.055)).toBe("0.06");
    expect(format3(0.1)).toBe("0.1");
    expect(format3(2)).toBe("2.0");
  });
});


