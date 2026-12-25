import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useDeviceArch } from "@/hooks/useDeviceArch";
import { ARCH_LABEL, ARCHES, compatibility } from "@/lib/arch";
import { cn } from "@/lib/utils";
import type { Arch } from "@/types";

/**
 * Podporované architektury (čipy x64 / ARM64 / x86) a jak aplikace poběží
 * na tomto počítači: nativně, v emulaci, nebo vůbec.
 */
export function ArchitectureInfo({ architectures }: { architectures: Arch[] }) {
  const { t } = useTranslation();
  const device = useDeviceArch();
  const sorted = ARCHES.filter((a) => architectures.includes(a));
  const compat = device ? compatibility(device, sorted) : null;

  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {sorted.map((a) => (
          <span
            key={a}
            title={t(`arch.desc_${a}`)}
            className={cn(
              "rounded-md px-2 py-0.5 font-mono text-xs",
              a === device ? "bg-surface-3 font-semibold" : "bg-surface-2 text-muted",
            )}
          >
            {ARCH_LABEL[a]}
          </span>
        ))}
      </div>

      {device && compat && (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted">
          {compat === "native" && <CheckCircle2 className="size-3.5 shrink-0 text-success" />}
          {compat === "emulated" && <AlertTriangle className="size-3.5 shrink-0 text-warning" />}
          {compat === "unsupported" && <XCircle className="size-3.5 shrink-0 text-danger" />}
          {t(`arch.${compat}`, { device: ARCH_LABEL[device] })}
        </p>
      )}
    </div>
  );
}
