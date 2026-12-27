/**
 * Podpořit vývojáře (nabídka v detailu aplikace): odkazy z FUNDING.yml repozitáře na GitHubu
 * (services/funding.ts) – GitHub Sponsors, Open Collective, Ko-fi… HubGet z darů nic nebere,
 * odkazy vedou přímo k vývojářům. Bez odkazů položka v nabídce není.
 */
import { ExternalLink } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Modal } from "@/components/ui/Modal";
import { fundingLabel } from "@/lib/funding";
import type { CatalogEntry, FundingLink } from "@/types";

export function FundingDialog({ open, onClose, entry, links }: { open: boolean; onClose: () => void; entry: CatalogEntry; links: FundingLink[] }) {
  const { t } = useTranslation();
  return (
    <Modal open={open} onClose={onClose} title={t("funding.title", { name: entry.name })} className="max-w-md">
      <p className="mb-3 text-sm text-muted">{t("funding.hint")}</p>
      <ul className="-mx-3">
        {links.map((link) => (
          <li key={link.url}>
            <a
              href={link.url}
              target="_blank"
              rel="noreferrer"
              onClick={onClose}
              className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors hover:bg-surface-2"
            >
              <span className="truncate">{fundingLabel(link)}</span>
              <ExternalLink className="size-4 shrink-0 text-muted" />
            </a>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
