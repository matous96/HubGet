/**
 * Aktualizace s právy správce bez ptaní: volba se do backendu dostane jen bez zákazu povýšení,
 * pomocník ze starší verze HubGetu se pozná.
 */
import { describe, expect, it } from "vitest";
import { helperOutdated } from "@/components/settings/AdminUpdatesCard";
import { backendPolicy, type SecurityPolicy } from "@/store/security";

const policy = (changes: Partial<SecurityPolicy>): SecurityPolicy => ({
  elevateAlways: false,
  elevateOnce: false,
  adminUpdates: false,
  elevationProhibited: false,
  devolutionsBroker: false,
  allowCustomArgs: false,
  allowPrePostCommands: false,
  allowCustomManagerPaths: false,
  managerPaths: {},
  allowImportCustomArgs: false,
  allowImportPrePostCommands: false,
  ...changes,
});

describe("aktualizace s právy správce bez ptaní", () => {
  it("do backendu jen bez zákazu povýšení", () => {
    expect(backendPolicy(policy({})).adminTask).toBe(false);
    expect(backendPolicy(policy({ adminUpdates: true })).adminTask).toBe(true);
    expect(backendPolicy(policy({ adminUpdates: true, elevationProhibited: true })).adminTask).toBe(false);
  });

  it("pomocník z jiné verze HubGetu", () => {
    expect(helperOutdated("0.3.6", "0.3.6")).toBe(false);
    expect(helperOutdated("0.3.6.0", "0.3.6")).toBe(false);
    expect(helperOutdated("0.3.5", "0.3.6")).toBe(true);
    expect(helperOutdated("0.3.7", "0.3.6")).toBe(true);
    expect(helperOutdated(null, "0.3.6")).toBe(false);
  });
});
