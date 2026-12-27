/**
 * Poznámka nad seznamy z katalogu po prvním spuštění: zatím je tu jen startovní výběr
 * z instalátoru, celý katalog se doplní sám (services/catalog.ts). Ukáže se až po chvíli –
 * na běžném připojení je celý katalog do pár sekund a poznámka by jen problikla.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCatalogPartial } from "@/hooks/usePackages";

const DELAY = 3000;

export function PartialCatalogNote() {
  const { t } = useTranslation();
  const partial = useCatalogPartial();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!partial) return;
    const timer = setTimeout(() => setShown(true), DELAY);
    return () => clearTimeout(timer);
  }, [partial]);
  if (!partial || !shown) return null;
  return (
    <p role="status" className="mb-4 text-sm text-muted">
      {t("catalog.partial")}
    </p>
  );
}
