import { describe, expect, it } from "vitest";
import type { CatalogEntry, InstalledPackage } from "@/types";
import { otherCopy } from "./otherCopy";

const pkg = (source: InstalledPackage["source"], packageId: string, name: string, more: Partial<InstalledPackage> = {}): InstalledPackage => ({
  source,
  packageId,
  name,
  installedVersion: "1.0",
  availableVersion: null,
  origin: source,
  ...more,
});
const telegram = {
  id: "telegram-desktop",
  name: "Telegram Desktop",
  sources: [
    { source: "winget", packageId: "Telegram.TelegramDesktop" },
    { source: "scoop", packageId: "extras/telegram" },
  ],
} as unknown as CatalogEntry;
const job = { appName: "Telegram Desktop", source: "winget" as const, packageId: "Telegram.TelegramDesktop" };

describe("druhá kopie odinstalované aplikace", () => {
  it("jiný správce, i když se balíček jmenuje jinak", () => {
    const scoop = pkg("scoop", "extras/telegram", "telegram");
    expect(otherCopy([pkg("winget", "Mozilla.Firefox", "Mozilla Firefox"), scoop], telegram, job)).toBe(scoop);
    expect(otherCopy([scoop], telegram, { ...job, source: "scoop", packageId: "extras/telegram" })).toBeUndefined();
  });

  it("Microsoft Store a balíček mimo katalog podle názvu", () => {
    const store = pkg("winget", "9NZTWSQNTD0S", "Telegram Desktop", { origin: "msstore" });
    expect(otherCopy([store], telegram, job)).toBe(store);
    expect(otherCopy([store], undefined, job)).toBe(store);
  });

  it("jiná varianta balíčku wingetu", () => {
    const beta = pkg("winget", "Telegram.TelegramDesktop.MSIX", "Telegram");
    expect(otherCopy([beta], telegram, job)).toBe(beta);
  });

  it("odinstalovaná aplikace sama, záznam v registru ani složka na disku kopie nejsou", () => {
    const rest = [
      pkg("winget", "telegram.telegramdesktop", "Telegram Desktop"),
      pkg("winget", "ARP\\User\\X64\\{53F49750}_is1", "Telegram Desktop", { origin: "local" }),
      pkg("winget", "DISK\\D:\\Telegram Desktop", "Telegram Desktop", { origin: "local", diskLocation: "D:\\Telegram Desktop" }),
      pkg("winget", "Discord.Discord", "Discord"),
    ];
    expect(otherCopy(rest, telegram, job)).toBeUndefined();
  });

  it("program rozbalený na ploše (backend uvádí i složku) kopie je", () => {
    const portable = pkg("winget", "DISK\\C:\\Users\\x\\Desktop\\Telegram", "Telegram Desktop", {
      origin: "local",
      portable: true,
      diskLocation: "C:\\Users\\x\\Desktop\\Telegram",
    });
    expect(otherCopy([portable], telegram, job)).toBe(portable);
  });

  it("knihovna se stejným názvem kopie není, stejný balíček z katalogu ano", () => {
    const library = pkg("npm", "telegram-desktop", "Telegram Desktop");
    expect(otherCopy([library], telegram, job)).toBeUndefined();
    const listed = { ...telegram, sources: [...telegram.sources, { source: "npm", packageId: "telegram-desktop" }] } as CatalogEntry;
    expect(otherCopy([library], listed, job)).toBe(library);
  });
});
