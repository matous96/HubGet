import { describe, expect, it } from "vitest";
import { bloatRule } from "@/data/bloatware";
import { forPhone, newPhoneTopic, phoneMessage, phoneTopicUrl, validPhoneServer, validPhoneTopic } from "@/services/phoneNotify";
import { hashPin, needsPin, validPin } from "@/store/parentalLock";
import { languageVariant } from "./installerLanguage";

describe("jazyk instalovaných aplikací", () => {
  const variants = [
    { packageId: "Mozilla.Firefox.cs", code: "cs" },
    { packageId: "Mozilla.Firefox.de", code: "de" },
    { packageId: "Mozilla.Firefox.pt-BR", code: "pt-BR" },
    { packageId: "Mozilla.Firefox.MSIX", code: "MSIX" },
  ];

  it("vybere jazykovou variantu podle jazyka HubGetu", () => {
    expect(languageVariant(variants, "cs")).toBe("Mozilla.Firefox.cs");
    expect(languageVariant(variants, "pt")).toBe("Mozilla.Firefox.pt-BR");
    // Angličtina je základní balíček; jazyk bez varianty a balíček bez variant – nic
    expect(languageVariant(variants, "en")).toBeNull();
    expect(languageVariant(variants, "fr")).toBeNull();
    expect(languageVariant(undefined, "cs")).toBeNull();
  });

});

describe("oznámení na telefon (ntfy)", () => {
  const prefs = { phone: true, phoneServer: "https://ntfy.sh", phoneTopic: "hubget-abc123", phoneFailures: true, phoneFinished: true, phoneUpdates: false };

  it("kontroluje server a kanál", () => {
    expect(validPhoneServer("https://ntfy.sh") && validPhoneServer("https://ntfy.example.cz/sub")).toBe(true);
    expect(validPhoneServer("http://ntfy.sh") || validPhoneServer("https://ntfy.sh?x=1") || validPhoneServer("ftp://x")).toBe(false);
    expect(validPhoneTopic("hubget-abc_1")).toBe(true);
    expect(validPhoneTopic("a/b") || validPhoneTopic("") || validPhoneTopic("abc") || validPhoneTopic("x".repeat(65))).toBe(false);
    expect(validPhoneTopic(newPhoneTopic())).toBe(true);
    expect(phoneTopicUrl("https://ntfy.sh/", "hubget-x")).toBe("https://ntfy.sh/hubget-x");
  });

  it("posílá jen zvolené události, ne jednotlivé výsledky dávky ani tichá selhání", () => {
    expect(forPhone({ type: "failure" }, prefs)).toBe(true);
    expect(forPhone({ type: "failure", popup: false }, prefs)).toBe(false);
    expect(forPhone({ type: "summary" }, prefs)).toBe(true);
    expect(forPhone({ type: "success", popup: false }, prefs)).toBe(false);
    expect(forPhone({ type: "updates" }, prefs)).toBe(false);
    expect(forPhone({ type: "progress" }, prefs)).toBe(false);
    expect(forPhone({ type: "failure" }, { ...prefs, phone: false })).toBe(false);
    expect(forPhone({ type: "test" }, { ...prefs, phoneTopic: "špatný kanál" })).toBe(false);
  });

  it("chyba a bezpečnostní aktualizace s vyšší prioritou", () => {
    expect(phoneMessage({ type: "failure", tone: "error", title: "OBS Studio", message: "Selhalo" }, "t")).toMatchObject({ topic: "t", title: "OBS Studio", priority: 4, tags: ["warning"] });
    expect(phoneMessage({ type: "summary", tone: "success", title: null, message: "Hotovo" }, "t")).toMatchObject({ title: "HubGet", priority: 3 });
  });
});

describe("nevyžádané programy", () => {
  it("pozná zkušební verze, lišty a pochybné optimalizátory", () => {
    expect(bloatRule("McAfee LiveSafe")?.kind).toBe("antivirus");
    expect(bloatRule("Norton 360")?.kind).toBe("antivirus");
    expect(bloatRule("WildTangent Games App")?.kind).toBe("trial");
    expect(bloatRule("Ask Toolbar")?.kind).toBe("adware");
    expect(bloatRule("Wave Browser")?.kind).toBe("pup");
    expect(bloatRule("Restoro")?.kind).toBe("pup");
  });

  it("nechá užitečné nástroje výrobce a běžné aplikace", () => {
    for (const name of ["HP Smart", "HP Sure Click Pro", "Dell SupportAssist", "Lenovo Vantage", "McAfee", "Norton Ghost Fan", "Microsoft Edge", "Brave", "Aloha Browser", "Shift Browser", "Avast Free Antivirus"]) {
      expect(bloatRule(name), name).toBeNull();
    }
  });
});

describe("rodičovský zámek", () => {
  const locked = { enabled: true, pinHash: "x", approved: ["gimp"], unlockedUntil: 0 };

  it("PIN 4–8 číslic a hash se solí", async () => {
    expect(validPin("1234") && validPin("12345678")).toBe(true);
    expect(validPin("123") || validPin("123456789") || validPin("12a4")).toBe(false);
    expect(await hashPin("1234", "sul")).toBe(await hashPin("1234", "sul"));
    expect(await hashPin("1234", "sul")).not.toBe(await hashPin("1234", "jina"));
  });

  it("hlídá instalaci a odinstalaci, ne aktualizace; schválená aplikace a odemčení bez PINu", () => {
    expect(needsPin("install", "vlc", locked, 1000)).toBe(true);
    expect(needsPin("uninstall", "gimp", locked, 1000)).toBe(true);
    expect(needsPin("install", "gimp", locked, 1000)).toBe(false);
    expect(needsPin("update", "vlc", locked, 1000)).toBe(false);
    expect(needsPin("install", "vlc", { ...locked, unlockedUntil: 2000 }, 1000)).toBe(false);
    expect(needsPin("install", "vlc", { ...locked, enabled: false }, 1000)).toBe(false);
  });
});
