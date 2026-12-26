import { useDeviceArch } from "@/hooks/useDeviceArch";
import { useSystemInfo } from "@/hooks/useSystemInfo";
import { allArchitectures, compatibility } from "@/lib/arch";
import type { CatalogEntry, PackageSource } from "@/types";

/** Požadavky balíčku proti tomuto počítači: architektura a sestavení Windows (dokud nejsou známé, bere se, že vyhovují). */
export function useRequirements(entry: CatalogEntry, pkg: PackageSource | undefined) {
  const device = useDeviceArch();
  const system = useSystemInfo();
  // Minimální sestavení Windows z manifestu („10.0.17763.0“ → 17763)
  const requiredBuild = Number(pkg?.minOsVersion?.split(".")[2] ?? 0);
  const architectures = pkg?.architectures?.length ? pkg.architectures : allArchitectures(entry.sources);
  const osOk = !system || system.osBuild === 0 || system.osBuild >= requiredBuild;
  const compat = device && architectures.length ? compatibility(device, architectures) : null;
  return {
    device,
    system,
    requiredBuild,
    architectures,
    osOk,
    compat,
    // Architektury převzaté z jiných zdrojů jsou jen odhad – na varování u tlačítka Instalovat nestačí
    wontRun: !osOk || (compat === "unsupported" && !!pkg?.architectures?.length),
  };
}
