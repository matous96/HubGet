import { BookOpen, Bug, Code, Globe, LifeBuoy, type LucideIcon } from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { GitHubIcon } from "@/components/ui/BrandIcons";
import type { CatalogEntry } from "@/types";

interface QuickLink {
  label: string;
  href: string;
  Icon: LucideIcon | ComponentType<{ className?: string }>;
}

/**
 * Rychlé odkazy vývojáře aplikace: web, zdrojový kód (GitHub…), hlášení chyb,
 * dokumentace a podpora. Odkazy, které aplikace nemá, se nezobrazí. `children` = akce
 * na pravém konci řádku (Přidat snímek u aplikace bez snímků).
 */
export function QuickLinks({ entry, children }: { entry: CatalogEntry; children?: ReactNode }) {
  const { t } = useTranslation();
  const isGitHub = entry.repositoryUrl?.startsWith("https://github.com/");

  const links: QuickLink[] = [];
  if (entry.homepage) links.push({ label: t("links.website"), href: entry.homepage, Icon: Globe });
  if (entry.repositoryUrl) {
    links.push({ label: isGitHub ? "GitHub" : t("links.source"), href: entry.repositoryUrl, Icon: isGitHub ? GitHubIcon : Code });
  }
  if (entry.issuesUrl) links.push({ label: t("links.issues"), href: entry.issuesUrl, Icon: Bug });
  if (entry.docsUrl) links.push({ label: t("links.docs"), href: entry.docsUrl, Icon: BookOpen });
  // Podpora jen tehdy, když vede jinam než na web aplikace
  if (entry.supportUrl && entry.supportUrl !== entry.homepage) {
    links.push({ label: t("links.support"), href: entry.supportUrl, Icon: LifeBuoy });
  }

  if (links.length === 0 && !children) return null;

  return (
    <div className="mt-5 flex flex-wrap items-center gap-2">
      {links.length > 0 && (
        <nav aria-label={t("links.title")} className="contents">
          {links.map(({ label, href, Icon }) => (
            <a
              key={label}
              href={href}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center gap-2 rounded-full border border-line bg-surface px-3.5 text-sm font-medium transition-colors hover:bg-surface-2"
            >
              <Icon className="size-4" />
              {label}
            </a>
          ))}
        </nav>
      )}
      {children && <div className="ml-auto">{children}</div>}
    </div>
  );
}
