import { beforeEach, describe, expect, it, vi } from "vitest";

// Nikdy skutečný server: „účet“ je jen ukázka v localStorage
vi.mock("@/services/supabase", () => ({ supabase: null }));
vi.hoisted(() => {
  // store/sync poslouchá návrat do okna – v Node okno není
  Object.assign(globalThis, { window: Object.assign(globalThis, { addEventListener: () => undefined, removeEventListener: () => undefined }) });
});

import { syncBackend, type SyncKindId } from "@/services/sync";
import type { User } from "@/services/auth";
import { useAppLooks } from "./appLooks";
import { useAuth } from "./auth";
import { useBundle } from "./bundle";
import { useDevices, type DeviceRecord } from "./devices";
import { useFavorites } from "./favorites";
import { useSettings } from "./settings";
import { useSync } from "./sync";
import { SYNC_KIND_LIST } from "./syncKinds";
import { useToasts } from "./toasts";

const ACCOUNTS = "unibox-sync-accounts";
const user = (id: string) => ({ id, name: id, email: "", avatarUrl: null, provider: "github" }) as User;
const ANNA = user("anna");
const BOB = user("bob");

const favorite = (appId: string) => ({ appId, name: appId, version: "1", addedAt: "2026-01-01T00:00:00Z" });
const bundleItem = (appId: string, preCommand?: string) => ({ appId, name: appId, source: "winget" as const, packageId: `X.${appId}`, ...(preCommand && { options: { preCommand } }) });
const device = (name: string, app: string): DeviceRecord => ({ name, seen: new Date().toISOString(), apps: [["winget", app, app, "1", null]] });

const names = () => useFavorites.getState().items.map((i) => i.appId).sort();
/** Data oblasti v účtu („server“). */
const inAccount = (id: string, kind: SyncKindId): Record<string, unknown> => JSON.parse(localStorage.getItem(`unibox-sync-sample:${id}`) ?? "{}")[kind]?.data ?? {};
const setAccount = (id: string, kinds: Record<string, Record<string, unknown>>) =>
  localStorage.setItem(`unibox-sync-sample:${id}`, JSON.stringify(Object.fromEntries(Object.entries(kinds).map(([kind, data]) => [kind, { data, revision: 1 }]))));

const sync = () => useSync.getState().syncNow();
async function signIn(who: User) {
  useAuth.setState({ user: who });
  await sync();
}
const signOut = () => useAuth.setState({ user: null });
const thisPc = () => useDevices.getState().deviceId;

beforeEach(() => {
  signOut();
  useFavorites.setState({ items: [] });
  useBundle.getState().reset();
  useAppLooks.setState({ looks: {} });
  useDevices.setState({ devices: { [thisPc()]: device("TENTO-PC", "Tady") }, commands: [] });
  useSettings.setState({ theme: "dark" });
  useToasts.setState({ toasts: [] });
  useSync.setState({ enabled: true, kinds: { favorites: true, bundle: true, settings: true, notifications: true, looks: true, devices: true } });
  localStorage.clear();
});

describe("dva účty v jednom počítači", () => {
  it("test nepoužívá skutečný server", () => {
    expect(syncBackend.isSample).toBe(true);
  });

  it("druhý účet nedostane data prvního a první po návratu o nic nepřijde", async () => {
    setAccount("anna", { devices: { "anna-notebook": device("ANNA-NOTEBOOK", "Tajna.Aplikace") } });
    setAccount("bob", { favorites: { "bob-app": favorite("bob-app") }, settings: { theme: "light" } });
    useFavorites.setState({ items: [favorite("anna-1"), favorite("anna-2")] });
    useBundle.setState({ name: "Annina sada", items: [bundleItem("anna-bundle", "echo anna")], selected: ["anna-bundle"] });
    useAppLooks.setState({ looks: { "anna-1": { color: "#112233" } } });
    await signIn(ANNA);
    expect(Object.keys(inAccount("anna", "favorites")).sort()).toEqual(["anna-1", "anna-2"]);

    signOut();
    await signIn(BOB);
    expect(names()).toEqual(["bob-app"]);
    expect(useBundle.getState().items).toEqual([]);
    expect(useAppLooks.getState().looks).toEqual({});
    expect(Object.keys(useDevices.getState().devices)).toEqual([thisPc()]);
    expect(useSettings.getState().theme).toBe("light");
    // Nic z Annina účtu ani v Bobově účtu
    expect(localStorage.getItem("unibox-sync-sample:bob")).not.toMatch(/anna|Tajna|ANNA/i);
    expect(useToasts.getState().toasts).toHaveLength(1);

    // Bob si uklidí a něco přidá
    useFavorites.setState({ items: [favorite("bob-2")] });
    await sync();
    expect(Object.keys(inAccount("bob", "favorites"))).toEqual(["bob-2"]);

    signOut();
    await signIn(ANNA);
    expect(names()).toEqual(["anna-1", "anna-2"]);
    expect(Object.keys(inAccount("anna", "favorites")).sort()).toEqual(["anna-1", "anna-2"]);
    expect(useSettings.getState().theme).toBe("dark");
    expect(useAppLooks.getState().looks).toEqual({ "anna-1": { color: "#112233" } });
    // I s vlastním příkazem, který se do účtu nikdy nezapisuje
    expect(useBundle.getState()).toMatchObject({ name: "Annina sada", selected: ["anna-bundle"], items: [bundleItem("anna-bundle", "echo anna")] });
    expect(localStorage.getItem("unibox-sync-sample:anna")).not.toContain("echo anna");
    expect(useDevices.getState().devices["anna-notebook"]?.name).toBe("ANNA-NOTEBOOK");
    // … a Bobovi zůstalo jeho
    await signIn(BOB);
    expect(names()).toEqual(["bob-2"]);
  });

  it("změny, které se nestihly odeslat, se po návratu neztratí", async () => {
    useFavorites.setState({ items: [favorite("a"), favorite("b")] });
    await signIn(ANNA);
    // Těsně před odhlášením: jedna přidaná, jedna smazaná
    useFavorites.setState({ items: [favorite("a"), favorite("c")] });
    signOut();
    await signIn(BOB);
    expect(names()).toEqual([]);
    signOut();
    await signIn(ANNA);
    expect(names()).toEqual(["a", "c"]);
    expect(Object.keys(inAccount("anna", "favorites")).sort()).toEqual(["a", "c"]);
  });

  it("žádost pro jiný počítač jde jen na účtu, kde vznikla", async () => {
    setAccount("anna", { devices: { "anna-notebook": device("ANNA-NOTEBOOK", "X") } });
    await signIn(ANNA);
    useDevices.getState().request("anna-notebook");
    signOut();
    await signIn(BOB);
    expect(useDevices.getState().commands).toEqual([]);
    expect(localStorage.getItem("unibox-sync-sample:bob")).not.toContain("anna-notebook");
    signOut();
    await signIn(ANNA);
    expect((inAccount("anna", "devices")[thisPc()] as DeviceRecord).commands).toMatchObject([{ target: "anna-notebook", kind: "updateAll" }]);
  });

  it("data z doby před prvním přihlášením se k účtu přidají", async () => {
    setAccount("anna", { favorites: { "z-uctu": favorite("z-uctu") } });
    useFavorites.setState({ items: [favorite("bez-uctu")] });
    await signIn(ANNA);
    expect(names()).toEqual(["bez-uctu", "z-uctu"]);
    expect(useToasts.getState().toasts).toEqual([]);
    // Odhlášení a návrat stejného účtu nic nemění ani nehlásí
    signOut();
    useFavorites.setState({ items: [...useFavorites.getState().items, favorite("po-odhlaseni")] });
    await signIn(ANNA);
    expect(names()).toEqual(["bez-uctu", "po-odhlaseni", "z-uctu"]);
    expect(useToasts.getState().toasts).toEqual([]);
  });

  it.each(["synchronizaci", "oblast"])("účet, který měl %s vypnutou, svá data dalšímu nepředá", async (off) => {
    const all = useSync.getState().kinds;
    useSync.setState(off === "oblast" ? { kinds: { ...all, favorites: false } } : { enabled: false });
    useFavorites.setState({ items: [favorite("anna-app")] });
    await signIn(ANNA);
    expect(names()).toEqual(["anna-app"]);
    expect(inAccount("anna", "favorites")).toEqual({});
    signOut();
    useSync.setState({ enabled: true, kinds: all });
    await signIn(BOB);
    expect(names()).toEqual([]);
    expect(inAccount("bob", "favorites")).toEqual({});
    signOut();
    await signIn(ANNA);
    expect(names()).toEqual(["anna-app"]);
  });

  it("po aktualizaci ze starší verze patří data účtu, který synchronizoval naposledy", async () => {
    const old = (at: string, appId: string) => JSON.stringify({ kinds: { favorites: { [appId]: { name: appId, version: "1", addedAt: "2026-01-01T00:00:00Z" } } }, lastSyncedAt: at });
    localStorage.setItem("unibox-sync-base:bob", old("2026-12-01T00:00:00Z", "bob-app"));
    localStorage.setItem("unibox-sync-base:anna", old("2026-12-20T00:00:00Z", "anna-app"));
    setAccount("bob", { favorites: { "bob-app": favorite("bob-app") } });
    useFavorites.setState({ items: [favorite("anna-app")] });
    await signIn(BOB);
    expect(names()).toEqual(["bob-app"]);
    expect(Object.keys(inAccount("bob", "favorites"))).toEqual(["bob-app"]);
  });

  it("starší verze: vlastník se určí pro každou oblast zvlášť", async () => {
    const looks = { "anna-app": { color: "#112233" } };
    localStorage.setItem("unibox-sync-base:anna", JSON.stringify({ kinds: { looks }, lastSyncedAt: "2026-12-01T00:00:00Z" }));
    localStorage.setItem("unibox-sync-base:bob", JSON.stringify({ kinds: { favorites: {} }, lastSyncedAt: "2026-12-20T00:00:00Z" }));
    useAppLooks.setState({ looks });
    await signIn(BOB);
    expect(useAppLooks.getState().looks).toEqual({});
    expect(inAccount("bob", "looks")).toEqual({});
  });

  it("vypnutá oblast zůstane být, vyprázdní se až při zapnutí", async () => {
    useFavorites.setState({ items: [favorite("anna-app")] });
    await signIn(ANNA);
    signOut();
    useSync.setState({ kinds: { ...useSync.getState().kinds, favorites: false } });
    await signIn(BOB);
    expect(names()).toEqual(["anna-app"]);
    expect(inAccount("bob", "favorites")).toEqual({});
    useSync.setState({ kinds: { ...useSync.getState().kinds, favorites: true } });
    await sync();
    expect(names()).toEqual([]);
    expect(inAccount("bob", "favorites")).toEqual({});
  });
});

describe("když se něco pokazí", () => {
  it("plné úložiště: data předchozího účtu zůstanou a do nového se nezapíšou", async () => {
    useFavorites.setState({ items: [favorite("anna-app")] });
    await signIn(ANNA);
    useFavorites.setState({ items: [favorite("anna-app"), favorite("anna-nova")] });
    signOut();
    const setItem = localStorage.setItem.bind(localStorage);
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const full = vi.spyOn(localStorage, "setItem").mockImplementation((key, value) => {
      if (key === ACCOUNTS) throw new Error("QuotaExceededError");
      setItem(key, value);
    });
    await signIn(BOB);
    full.mockRestore();
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
    expect(names()).toEqual(["anna-app", "anna-nova"]);
    expect(localStorage.getItem("unibox-sync-sample:bob") ?? "").not.toContain("anna");
    expect(useSync.getState().status).toBe("error");
    // Jakmile je místo, přepne se normálně
    await sync();
    expect(names()).toEqual([]);
  });

  it("přerušené přepnutí nepřepíše odložená data", async () => {
    useFavorites.setState({ items: [favorite("anna-app")] });
    await signIn(ANNA);
    signOut();
    // Spadlo mezi odložením a předáním: vlastník je pořád Anna, tady už je ale prázdno
    const accounts = JSON.parse(localStorage.getItem(ACCOUNTS)!);
    localStorage.setItem(ACCOUNTS, JSON.stringify({ ...accounts, parked: { anna: { favorites: null } } }));
    useFavorites.setState({ items: [] });
    await signIn(BOB);
    signOut();
    await signIn(ANNA);
    expect(names()).toEqual(["anna-app"]);
  });

  it("přerušené přepnutí a návrat prvního účtu: jeho data se vrátí, cizí se do něj nezapíšou", async () => {
    useFavorites.setState({ items: [favorite("anna-app")] });
    await signIn(ANNA);
    useFavorites.setState({ items: [favorite("anna-app"), favorite("anna-nova")] });
    signOut();
    // Místo dojde až po odložení: Bobova data už tu jsou, vlastník je pořád Anna
    setAccount("bob", { favorites: { "bob-app": favorite("bob-app") } });
    localStorage.setItem("unibox-sync-base:bob", JSON.stringify({ kinds: { favorites: { "bob-app": favorite("bob-app") } }, lastSyncedAt: "2026-01-01T00:00:00Z" }));
    const setItem = localStorage.setItem.bind(localStorage);
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let writes = 0;
    const full = vi.spyOn(localStorage, "setItem").mockImplementation((key, value) => {
      if (key === ACCOUNTS && ++writes > 1) throw new Error("QuotaExceededError");
      setItem(key, value);
    });
    await signIn(BOB);
    full.mockRestore();
    errors.mockRestore();
    signOut();
    await signIn(ANNA);
    expect(names()).toEqual(["anna-app", "anna-nova"]);
    expect(Object.keys(inAccount("anna", "favorites")).sort()).toEqual(["anna-app", "anna-nova"]);
    // Vrácení vlastních dat není odložení cizích
    expect(useToasts.getState().toasts).toEqual([]);
  });

  it("smazání dat z účtu nechá odložená data v počítači", async () => {
    useFavorites.setState({ items: [favorite("anna-app")] });
    useAppLooks.setState({ looks: { "anna-app": { color: "#112233" } } });
    await signIn(ANNA);
    signOut();
    await signIn(BOB);
    signOut();
    useSync.setState({ enabled: false });
    useAuth.setState({ user: ANNA });
    await useSync.getState().clearAccount();
    expect(inAccount("anna", "looks")).toEqual({});
    useSync.setState({ enabled: true });
    await sync();
    expect(names()).toEqual(["anna-app"]);
    expect(useAppLooks.getState().looks).toEqual({ "anna-app": { color: "#112233" } });
  });

  it("jiný účet se přihlásí během mazání dat z účtu: data v počítači zůstanou", async () => {
    useFavorites.setState({ items: [favorite("anna-app")] });
    useAppLooks.setState({ looks: { "anna-app": { color: "#112233" } } });
    await signIn(ANNA);
    const clear = syncBackend.clear.bind(syncBackend);
    const spy = vi.spyOn(syncBackend, "clear").mockImplementation(async (userId) => {
      await signIn(BOB);
      await clear(userId);
    });
    await useSync.getState().clearAccount();
    spy.mockRestore();
    signOut();
    useSync.setState({ enabled: true });
    await signIn(ANNA);
    expect(names()).toEqual(["anna-app"]);
    expect(useAppLooks.getState().looks).toEqual({ "anna-app": { color: "#112233" } });
  });

  it("nepovedená první synchronizace: data patří účtu, který se přihlásil", async () => {
    useFavorites.setState({ items: [favorite("anna-app")] });
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const offline = vi.spyOn(syncBackend, "revisions").mockRejectedValue(new Error("offline"));
    await signIn(ANNA);
    offline.mockRestore();
    errors.mockRestore();
    signOut();
    await signIn(BOB);
    expect(names()).toEqual([]);
    expect(localStorage.getItem("unibox-sync-sample:bob") ?? "").not.toContain("anna");
    signOut();
    await signIn(ANNA);
    expect(names()).toEqual(["anna-app"]);
  });

  it("odhlášení na konci synchronizace neuloží její výsledek", async () => {
    useFavorites.setState({ items: [favorite("anna-app")] });
    useAppLooks.setState({ looks: { "anna-app": { color: "#112233" } } });
    const push = syncBackend.push.bind(syncBackend);
    // Po poslední oblasti se účet kontroluje už jen před uložením základu
    const last = SYNC_KIND_LIST[SYNC_KIND_LIST.length - 1].id;
    const spy = vi.spyOn(syncBackend, "push").mockImplementation(async (userId, kind, data, revision) => {
      const result = await push(userId, kind, data, revision);
      if (kind === last) signOut();
      return result;
    });
    await signIn(ANNA);
    spy.mockRestore();
    expect(Object.keys(inAccount("anna", last))).not.toEqual([]);
    expect(localStorage.getItem("unibox-sync-base:anna")).toBeNull();
  });

  it("přepnutí účtu uprostřed synchronizace nezapíše data do cizího účtu", async () => {
    useFavorites.setState({ items: [favorite("anna-app")] });
    const pushed: string[] = [];
    const push = syncBackend.push.bind(syncBackend);
    const spy = vi.spyOn(syncBackend, "push").mockImplementation(async (userId, kind, data, revision) => {
      pushed.push(`${useAuth.getState().user?.id}:${userId}`);
      const result = await push(userId, kind, data, revision);
      // Hned po prvním zápisu se přihlásí někdo jiný
      if (pushed.length === 1) useAuth.setState({ user: BOB });
      return result;
    });
    useAuth.setState({ user: ANNA });
    await sync();
    await vi.waitFor(() => expect(useSync.getState().status).toBe("idle"));
    await sync();
    spy.mockRestore();
    // Každý zápis patří právě přihlášenému účtu
    expect(pushed.every((p) => p === "anna:anna" || p === "bob:bob")).toBe(true);
    expect(localStorage.getItem("unibox-sync-sample:bob")).not.toContain("anna-app");
    expect(names()).toEqual([]);
  });
});
