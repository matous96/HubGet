/**
 * Kanály aplikace v detailu (lib/channels – jako TestFlight). Předběžná verze je samostatný
 * balíček – instaluje se vedle stabilní.
 *  - ChannelNotice: u předběžné verze upozornění, že jde o nestabilní kanál, s odkazem na stabilní,
 *  - ChannelVariants: u stabilní aplikace „Vyzkoušet předběžnou verzi: Beta · Insiders“.
 */
import { FlaskConical } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useCatalog } from "@/hooks/usePackages";
import { channelsOf, type Channels } from "@/lib/channels";
import type { CatalogEntry } from "@/types";

const detailUrl = (id: string) => `/package/${encodeURIComponent(id)}`;
const chip = "inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface px-3 text-xs font-semibold transition-colors hover:bg-surface-2";

function useChannels(entry: CatalogEntry) {
  const { data } = useCatalog();
  return useMemo(() => (data ? channelsOf(entry, data.catalog.packages) : null), [entry, data]);
}

export function ChannelNotice({ entry }: { entry: CatalogEntry }) {
  const { t } = useTranslation();
  const channels = useChannels(entry);
  if (!channels?.channel) return null;
  return (
    <p className="flex max-w-2xl flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-line bg-surface px-4 py-3 text-sm">
      <FlaskConical className="size-4 shrink-0 text-warning" />
      <span className="min-w-0 flex-1">{t("channels.prerelease", { channel: t(`channels.name.${channels.channel}`) })}</span>
      {channels.stable && (
        <Link to={detailUrl(channels.stable.id)} className={chip}>
          {t("channels.stable", { name: channels.stable.name })}
        </Link>
      )}
    </p>
  );
}

/** Předběžné verze (Beta, Insiders…), které jde nabídnout u stabilní aplikace. */
export function useChannelVariants(entry: CatalogEntry): Channels["variants"] {
  const channels = useChannels(entry);
  return channels && !channels.channel ? channels.variants : [];
}

export function ChannelVariants({ variants }: { variants: Channels["variants"] }) {
  const { t } = useTranslation();
  if (!variants.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="mr-1 inline-flex items-center gap-1.5 text-muted">
        <FlaskConical className="size-3.5" />
        {t("channels.try")}
      </span>
      {variants.map(({ channel, entry: variant }) => (
        <Link key={variant.id} to={detailUrl(variant.id)} className={chip} title={variant.name}>
          {t(`channels.name.${channel}`)}
          <span className="font-normal text-muted tabular-nums">{variant.latestVersion}</span>
        </Link>
      ))}
    </div>
  );
}
