import { describe, expect, it } from "vitest";
import { isVerified } from "./verified";

describe("isVerified", () => {
  it("fajfku dá jen příznak z katalogu, nikdy jméno vydavatele", () => {
    const app: { publisher: string; verified?: boolean } = { publisher: "Microsoft Corporation" };
    expect(isVerified({ ...app, verified: true })).toBe(true);
    expect(isVerified({ ...app, verified: false })).toBe(false);
    expect(isVerified(app)).toBe(false);
  });
});
