/**
 * Posílá nastavení z Nastavení → Oprávnění správce do backendu (po startu
 * a při každé změně) – podle něj backend řídí UAC, vlastní argumenty,
 * příkazy před / po instalaci a cesty ke správcům balíčků (security.rs).
 *
 * Uvolnění ochrany si backend nechá potvrdit vlastním dialogem Windows – skript v okně by si
 * ji jinak mohl vypnout sám. Vrátí, co opravdu platí; odmítnutá volba se tu vypne zpátky.
 */
import { invoke } from "@tauri-apps/api/core";
import { useEffect } from "react";
import { isTauri } from "@/lib/tauri";
import { backendPolicy, declinedChanges, useSecurity, type BackendPolicy } from "@/store/security";

export function useSecurityPolicySync() {
  const security = useSecurity();
  const policy = JSON.stringify(backendPolicy(security));

  useEffect(() => {
    if (!isTauri()) return;
    const sent = JSON.parse(policy) as BackendPolicy;
    invoke<BackendPolicy>("set_security_policy", { policy: sent }).then(
      (effective) => {
        const changes = declinedChanges(sent, effective);
        if (Object.keys(changes).length) useSecurity.getState().set(changes);
      },
      () => undefined,
    );
  }, [policy]);
}
