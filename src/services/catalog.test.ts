/**
 * První spuštění z malého instalátoru: hned startovní výběr, celý katalog na pozadí co nejdřív
 * a po neúspěchu znovu. Uložený celý katalog má přednost a běžná obnova čeká na klid jako dřív.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const REMOTE = "https://katalog.test/catalog.json";
const app = (id: string) => ({ id, name: id, popularity: 1, categories: [], sources: [] });
const starter = { schemaVersion: 2, generatedAt: "2026-11-19", partial: true, packages: [app("vlc")] };
const full = { schemaVersion: 2, generatedAt: "2026-11-19", packages: [app("vlc"), app("neznama")] };

let remote: unknown;
let stored: string | null;
let requests: string[];
let events: EventTarget;

const load = async () => {
  vi.resetModules();
  return (await import("./catalog")).loadCatalog;
};
const ids = (loaded: { catalog: { packages: { id: string }[] } }) => loaded.catalog.packages.map((p) => p.id);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("VITE_CATALOG_URL", REMOTE);
  remote = full;
  stored = null;
  requests = [];
  events = new EventTarget();
  const page = Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true });
  vi.stubGlobal("window", Object.assign(events, { setTimeout, clearTimeout }));
  vi.stubGlobal("document", page);
  vi.stubGlobal("fetch", async (url: string) => {
    requests.push(url);
    const data = url === REMOTE ? remote : starter;
    if (!data) throw new TypeError("offline");
    return new Response(JSON.stringify(data));
  });
  vi.stubGlobal("caches", {
    open: async () => ({
      match: async () => (stored === null ? undefined : new Response(stored)),
      put: async (_: string, response: Response) => void (stored = await response.text()),
    }),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("první spuštění se startovním katalogem", () => {
  it("ukáže ho hned a do pár sekund ho nahradí celým, i se stejným datem", async () => {
    const onFresh = vi.fn();
    const shown = await (await load())(onFresh);
    expect(shown.source).toBe("packaged");
    expect(shown.catalog.partial).toBe(true);
    expect(ids(shown)).toEqual(["vlc"]);

    await vi.advanceTimersByTimeAsync(1000);
    expect(onFresh).toHaveBeenCalledTimes(1);
    expect(ids(onFresh.mock.calls[0][0])).toEqual(["vlc", "neznama"]);
    expect(onFresh.mock.calls[0][0].catalog.partial).toBeUndefined();
    expect(JSON.parse(stored!).packages).toHaveLength(2);
  });

  it("nečeká na klid donekonečna, když uživatel s oknem pracuje", async () => {
    const onFresh = vi.fn();
    await (await load())(onFresh);
    for (let i = 0; i < 12; i++) {
      events.dispatchEvent(new Event("pointermove"));
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(onFresh).toHaveBeenCalledTimes(1);
  });

  it("bez internetu zkouší dál a po připojení hned", async () => {
    remote = null;
    const onFresh = vi.fn();
    await (await load())(onFresh);
    const tries = () => requests.filter((url) => url === REMOTE).length;
    await vi.advanceTimersByTimeAsync(1000);
    expect(tries()).toBe(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(tries()).toBe(2);
    expect(onFresh).not.toHaveBeenCalled();
    expect(stored).toBeNull();

    remote = full;
    events.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(onFresh).toHaveBeenCalledTimes(1);
    // S celým katalogem už žádné časté pokusy
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    events.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(tries()).toBe(3);
  });

  it("pauza mezi neúspěšnými pokusy roste – špatná odpověď se nestahuje pořád dokola", async () => {
    remote = { schemaVersion: 99, packages: [] };
    const onFresh = vi.fn();
    await (await load())(onFresh);
    const tries = () => requests.filter((url) => url === REMOTE).length;
    // 0 s, 30 s, 90 s, 210 s, 450 s (každý pokus navíc chvíli čeká na klid)
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(tries()).toBe(5);
    events.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(1000);
    expect(tries()).toBe(5);
    // Později nejvýš jednou za půl hodiny
    await vi.advanceTimersByTimeAsync(5 * 3600_000);
    const before = tries();
    await vi.advanceTimersByTimeAsync(3600_000);
    expect(tries() - before).toBeLessThanOrEqual(2);
    expect(stored).toBeNull();
  });

  it("katalog, který aplikace neumí zpracovat, neuloží a další pokusy nezablokuje", async () => {
    remote = { ...full, packages: [{ id: "bez-zdroju" }] };
    const onFresh = vi.fn();
    await (await load())(onFresh);
    await vi.advanceTimersByTimeAsync(1000);
    expect(onFresh).not.toHaveBeenCalled();
    expect(stored).toBeNull();

    remote = full;
    await vi.advanceTimersByTimeAsync(31_000);
    expect(onFresh).toHaveBeenCalledTimes(1);
    expect(JSON.parse(stored!).packages).toHaveLength(2);
  });
});

describe("další spuštění s uloženým celým katalogem", () => {
  it("startovní výběr nepoužije a stejný katalog znovu nepředá", async () => {
    stored = JSON.stringify(full);
    const onFresh = vi.fn();
    const shown = await (await load())(onFresh);
    expect(shown.source).toBe("cache");
    expect(ids(shown)).toEqual(["vlc", "neznama"]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(requests).toEqual([REMOTE]);
    expect(onFresh).not.toHaveBeenCalled();
  });

  it("novější katalog předá až v klidu", async () => {
    stored = JSON.stringify({ ...full, generatedAt: "2026-11-18" });
    const onFresh = vi.fn();
    await (await load())(onFresh);
    await vi.advanceTimersByTimeAsync(2000);
    expect(onFresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3000);
    expect(onFresh).toHaveBeenCalledTimes(1);
  });

  it("po načtení z Nastavení už čekající pokus nic znovu nestahuje", async () => {
    remote = null;
    const loadCatalog = await load();
    const onFresh = vi.fn();
    await loadCatalog(onFresh);
    await vi.advanceTimersByTimeAsync(1000);
    remote = full;
    expect((await loadCatalog(vi.fn())).source).toBe("remote");
    const before = requests.length;
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(requests).toHaveLength(before);
    expect(onFresh).not.toHaveBeenCalled();
  });

  it("katalog, který aplikace neumí zpracovat, neuloží ani načtení z Nastavení", async () => {
    stored = JSON.stringify(full);
    const loadCatalog = await load();
    await loadCatalog(vi.fn());
    await vi.advanceTimersByTimeAsync(10_000);
    remote = { ...full, generatedAt: "2026-11-20", packages: [{ id: "bez-zdroju" }] };
    await expect(loadCatalog(vi.fn())).rejects.toThrow();
    expect(JSON.parse(stored).generatedAt).toBe("2026-11-19");
  });

  it("nové načtení bez internetu a uložené kopie nespustí časté pokusy jako po instalaci", async () => {
    stored = JSON.stringify(full);
    const loadCatalog = await load();
    await loadCatalog(vi.fn());
    await vi.advanceTimersByTimeAsync(10_000);
    remote = null;
    stored = null;
    expect((await loadCatalog(vi.fn())).catalog.partial).toBe(true);
    const before = requests.length;
    events.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(requests).toHaveLength(before);
  });
});
