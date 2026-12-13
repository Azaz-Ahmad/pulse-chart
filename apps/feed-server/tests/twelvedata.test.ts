import { describe, expect, it } from "vitest";
import { TwelveDataNormalizer } from "../src/twelvedata.js";

describe("Twelve Data normalization", () => {
  it("converts seconds to milliseconds and drops consecutive identical prices", () => {
    const normalizer = new TwelveDataNormalizer();
    const first = normalizer.normalize({ symbol: "BTC/USD", timestamp: 1_797_155_400, price: 48_247.2 }, 1_800_000_000_000);
    const duplicate = normalizer.normalize({ symbol: "BTC/USD", timestamp: 1_797_155_400, price: 48_247.2 }, 1_800_000_001_000);
    expect(first).toMatchObject({ time: 1_797_155_400_000, receivedAt: 1_800_000_000_000 });
    expect(duplicate).toBeNull();
    expect(normalizer.duplicates).toBe(1);
  });

  it("accepts another price with the same upstream timestamp", () => {
    const normalizer = new TwelveDataNormalizer();
    normalizer.normalize({ symbol: "BTC/USD", timestamp: 100, price: 10 }, 1);
    const next = normalizer.normalize({ symbol: "BTC/USD", timestamp: 100, price: 11 }, 2);
    expect(next).toMatchObject({ time: 100_000, price: 11, receivedAt: 2 });
  });
});
