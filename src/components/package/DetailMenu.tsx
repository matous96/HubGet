/**
 * Nabídka „⋯“ v záhlaví detailu aplikace (vedle Oblíbených a Sdílet): sada balíčků, hlídání
 * nové verze, podpora vývojáře a nahlášení problému – méně časté akce, které by vedle hlavního
 * tlačítka tvořily řadu stejných ikon.
 */
import { BellPlus, BellRing, Check, Flag, HandHeart, PackagePlus } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MoreItem, MoreMenu } from "@/components/ui/MoreMenu";
import { useFunding } from "@/services/funding";
import type { CatalogEntry, PackageSource } from "@/types";
import { FundingDialog } from "./FundingDialog";
import { useBundleToggle } from "./QuickActions";
import { ReportDialog } from "./ReportDialog";
import { useWatchToggle } from "./WatchlistWatcher";

interface DetailMenuProps {
  entry: CatalogEntry;
  /** Zdroj pro sadu a hlášení (zvolený / nainstalovaný); aplikace jen z webu výrobce žádný nemá. */
  pkg: PackageSource | undefined;
  installedVersion?: string;
}

export function DetailMenu({ entry, pkg, installedVersion }: DetailMenuProps) {
  const { t } = useTranslation();
  const [dialog, setDialog] = useState<"report" | "funding" | null>(null);
  const bundle = useBundleToggle(entry, pkg);
  const watch = useWatchToggle(entry);
  const funding = useFunding(entry);
  const close = () => setDialog(null);

  return (
    <>
      <MoreMenu solid>
        {pkg && <MoreItem icon={bundle.active ? Check : PackagePlus} label={bundle.label} onClick={bundle.toggle} />}
        {watch.available && <MoreItem icon={watch.watched ? BellRing : BellPlus} label={watch.label} onClick={watch.toggle} />}
        {funding.length > 0 && <MoreItem icon={HandHeart} label={t("funding.button")} onClick={() => setDialog("funding")} />}
        <MoreItem icon={Flag} label={t("report.button")} onClick={() => setDialog("report")} />
      </MoreMenu>
      <FundingDialog open={dialog === "funding"} onClose={close} entry={entry} links={funding} />
      <ReportDialog open={dialog === "report"} onClose={close} entry={entry} pkg={pkg} installedVersion={installedVersion} />
    </>
  );
}
