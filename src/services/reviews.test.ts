import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./supabase", () => ({ supabase: null }));
import { mockReviewsService, supabaseReviewsService } from "./reviews";

describe("hodnocení kliknutím nesáhne na text recenze", () => {
  beforeEach(() => localStorage.clear());

  it("ukázková služba: nadpis i text zůstanou", async () => {
    await mockReviewsService.submit("app", { rating: 5, title: "Skvělé", body: "Používám denně" });
    await mockReviewsService.rate("app", 3);
    expect(await mockReviewsService.getMine("app")).toEqual({ rating: 3, title: "Skvělé", body: "Používám denně" });
    await mockReviewsService.rate("nova", 4);
    expect(await mockReviewsService.getMine("nova")).toEqual({ rating: 4, title: "", body: "" });
  });

  /** Klient, který jen zapíše, co by se poslalo databázi. */
  function fakeClient(user: string | null) {
    const upsert = vi.fn(async (_row: Record<string, unknown>, _options: unknown) => ({ error: null }));
    const client = {
      auth: { getSession: async () => ({ data: { session: user ? { user: { id: user } } : null } }) },
      from: (table: string) => {
        expect(table).toBe("ratings");
        return { upsert };
      },
    } as unknown as SupabaseClient;
    return { upsert, service: supabaseReviewsService(client) };
  }

  it("Supabase: posílá jen hvězdičky – sloupce, které v požadavku nejsou, databáze nemění", async () => {
    const { upsert, service } = fakeClient("u1");
    await service.rate("app", 2);
    expect(upsert).toHaveBeenCalledWith({ app_id: "app", user_id: "u1", rating: 2 }, { onConflict: "app_id,user_id" });
  });

  it("vypršelé přihlášení bez připojení není „žádná recenze“", async () => {
    const client = { auth: { getSession: async () => ({ data: { session: null }, error: new Error("offline") }) } } as unknown as SupabaseClient;
    await expect(supabaseReviewsService(client).getMine("app")).rejects.toThrow("offline");
    const signedOut = { auth: { getSession: async () => ({ data: { session: null }, error: null }) } } as unknown as SupabaseClient;
    expect(await supabaseReviewsService(signedOut).getMine("app")).toBeNull();
  });

  it("smazání textu recenze funguje dál a bez přihlášení se nic nepošle", async () => {
    const { upsert, service } = fakeClient("u1");
    await service.submit("app", { rating: 2, title: "", body: "" });
    expect(upsert.mock.calls[0][0]).toMatchObject({ title: null, body: null });
    const signedOut = fakeClient(null);
    await expect(signedOut.service.rate("app", 2)).rejects.toThrow();
    expect(signedOut.upsert).not.toHaveBeenCalled();
  });
});
