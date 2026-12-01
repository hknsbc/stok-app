import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { STOK_PRO_TOTAL, formatPrice, signRequest } from "@/lib/iyzico";

describe("iyzico", () => {
  it("Stok Pro tutarı KDV dahil 3588.00 TL", () => {
    expect(STOK_PRO_TOTAL).toBe(3588);
    expect(formatPrice(STOK_PRO_TOTAL)).toBe("3588.00");
  });

  it("IYZWSv2 imzası randomKey + path + body üzerinden HMAC-SHA256 hex", () => {
    const header = signRequest("/p", '{"a":1}', "rnd", "key", "secret");
    expect(header.startsWith("IYZWSv2 ")).toBe(true);
    const decoded = Buffer.from(header.slice("IYZWSv2 ".length), "base64").toString();
    const sig = createHmac("sha256", "secret").update('rnd/p{"a":1}').digest("hex");
    expect(decoded).toBe(`apiKey:key&randomKey:rnd&signature:${sig}`);
  });
});
