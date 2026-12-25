/**
 * Nastavení → Oznámení (po vzoru UniGetUI): hlavní vypínač vyskakovacích
 * oznámení, souhrn po dávce operací a typy oznámení. Předvolby uplatňuje
 * services/notify.ts – vyskakovací oznámení ve Windows i v okně a záznamy
 * v historii oznámení (zvoneček).
 */
import { openUrl } from "@tauri-apps/plugin-opener";
import { BellRing, ExternalLink, RefreshCw, Smartphone } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { isTauri } from "@/lib/tauri";
import { cn } from "@/lib/utils";
import { SOURCES } from "@/services/managers";
import { notifyEvent } from "@/services/notify";
import { newPhoneTopic, phoneMessage, phoneTopicUrl, postToPhone, validPhoneServer, validPhoneTopic } from "@/services/phoneNotify";
import { useToasts } from "@/store/toasts";
import { useNotificationPrefs } from "@/store/notificationPrefs";
import { activeSources, useSettings } from "@/store/settings";
import { Card, Row, SwitchRow } from "./SettingsUi";

export function NotificationsSection() {
  const { t } = useTranslation();
  const prefs = useNotificationPrefs();
  const enabled = useSettings((s) => s.enabledSources);
  const userMode = useSettings((s) => s.userMode);
  const sources = SOURCES.filter((s) => activeSources(enabled, userMode).includes(s.id));

  return (
    <>
      <Card title={t("notifPrefs.main")}>
        <SwitchRow
          label={t("notifPrefs.enabled")}
          hint={t("notifPrefs.enabledHint")}
          checked={prefs.enabled}
          onChange={(enabled) => prefs.set({ enabled })}
        />
        <SwitchRow
          label={t("notifPrefs.batchSummary")}
          hint={t("notifPrefs.batchSummaryHint")}
          checked={prefs.batchSummary}
          onChange={(batchSummary) => prefs.set({ batchSummary })}
          disabled={!prefs.enabled}
        />
        <SwitchRow
          label={t("notifPrefs.weeklySummary")}
          hint={t("notifPrefs.weeklySummaryHint")}
          checked={prefs.weeklySummary}
          onChange={(weeklySummary) => prefs.set({ weeklySummary })}
        />
      </Card>

      <Card title={t("notifPrefs.types")}>
        <SwitchRow
          label={t("notifPrefs.updatesAvailable")}
          hint={t("notifPrefs.updatesAvailableHint")}
          checked={prefs.updatesAvailable}
          onChange={(updatesAvailable) => prefs.set({ updatesAvailable })}
        />
        {/* Správci, jejichž aktualizace se v oznámení vynechají (po vzoru UniGetUI) */}
        <div className={cn("px-4 py-3.5", !prefs.updatesAvailable && "opacity-50")}>
          <p className="text-sm font-medium">{t("notifPrefs.ignoreSources")}</p>
          <p className="mt-0.5 text-xs text-muted">{t("notifPrefs.ignoreSourcesHint")}</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {sources.map((s) => {
              const ignored = prefs.updatesIgnoredSources.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={ignored}
                  disabled={!prefs.updatesAvailable}
                  onClick={() =>
                    prefs.set({
                      updatesIgnoredSources: ignored ? prefs.updatesIgnoredSources.filter((id) => id !== s.id) : [...prefs.updatesIgnoredSources, s.id],
                    })
                  }
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-default",
                    ignored ? "border-danger/30 bg-danger/10 text-danger line-through" : "border-line text-fg hover:bg-surface-2",
                  )}
                >
                  <span className={cn("size-2 rounded-full", s.dot)} />
                  {s.label}
                </button>
              );
            })}
          </div>
        </div>
        <SwitchRow
          label={t("notifPrefs.progress")}
          hint={t("notifPrefs.progressHint")}
          checked={prefs.progress}
          onChange={(progress) => prefs.set({ progress })}
        />
        <SwitchRow
          label={t("notifPrefs.failure")}
          hint={t("notifPrefs.failureHint")}
          checked={prefs.failure}
          onChange={(failure) => prefs.set({ failure })}
        />
        <SwitchRow
          label={t("notifPrefs.success")}
          hint={t("notifPrefs.successHint")}
          checked={prefs.success}
          onChange={(success) => prefs.set({ success })}
        />
        <p className="px-4 py-3 text-xs text-muted">{t("notifPrefs.historyNote")}</p>
      </Card>

      <PhoneCard />

      {isTauri() && (
        <Card>
          <Row label={t("notifPrefs.test")} hint={t("notifPrefs.testHint")}>
            <Button
              variant="secondary"
              size="sm"
              disabled={!prefs.enabled}
              onClick={() => notifyEvent({ type: "test", tone: "info", title: "HubGet", message: t("notifPrefs.testMessage") })}
            >
              <BellRing className="size-3.5" />
              {t("notifPrefs.testButton")}
            </Button>
          </Row>
        </Card>
      )}
    </>
  );
}

const field = "h-9 min-w-0 rounded-lg border border-line bg-surface-2 px-3 text-sm outline-none focus:border-accent/50";

/** Oznámení na telefon přes ntfy (services/phoneNotify.ts): kanál, server, co posílat, zkouška. */
function PhoneCard() {
  const { t } = useTranslation();
  const prefs = useNotificationPrefs();
  const [sending, setSending] = useState(false);
  const ready = validPhoneServer(prefs.phoneServer) && validPhoneTopic(prefs.phoneTopic);
  const url = phoneTopicUrl(prefs.phoneServer, prefs.phoneTopic);

  const test = async () => {
    setSending(true);
    const message = phoneMessage({ type: "test", tone: "info", title: "HubGet", message: t("phone.testMessage") }, prefs.phoneTopic);
    const ok = await postToPhone(prefs.phoneServer, message);
    setSending(false);
    useToasts.getState().push(ok ? "success" : "error", t(ok ? "phone.testSent" : "phone.testFailed"));
  };

  return (
    <Card title={t("phone.title")}>
      <SwitchRow
        label={t("phone.enabled")}
        hint={t("phone.hint")}
        checked={prefs.phone}
        // Při zapnutí náhodný kanál (název funguje jako heslo)
        onChange={(phone) => prefs.set({ phone, ...(phone && !prefs.phoneTopic && { phoneTopic: newPhoneTopic() }) })}
      />
      {prefs.phone && (
        <>
          <Row label={t("phone.topic")} hint={t("phone.topicHint")}>
            <div className="flex items-center gap-2">
              <input value={prefs.phoneTopic} onChange={(e) => prefs.set({ phoneTopic: e.target.value.trim() })} aria-label={t("phone.topic")} className={cn(field, "w-56")} />
              <Button variant="secondary" size="sm" onClick={() => prefs.set({ phoneTopic: newPhoneTopic() })} title={t("phone.newTopic")} aria-label={t("phone.newTopic")}>
                <RefreshCw className="size-3.5" />
              </Button>
            </div>
          </Row>
          <Row label={t("phone.server")} hint={t("phone.serverHint")}>
            <input value={prefs.phoneServer} onChange={(e) => prefs.set({ phoneServer: e.target.value })} aria-label={t("phone.server")} className={cn(field, "w-56")} />
          </Row>
          <SwitchRow label={t("phone.failures")} checked={prefs.phoneFailures} onChange={(phoneFailures) => prefs.set({ phoneFailures })} />
          <SwitchRow label={t("phone.finished")} hint={t("phone.finishedHint")} checked={prefs.phoneFinished} onChange={(phoneFinished) => prefs.set({ phoneFinished })} />
          <SwitchRow label={t("phone.updates")} checked={prefs.phoneUpdates} onChange={(phoneUpdates) => prefs.set({ phoneUpdates })} />
          <Row label={t("phone.subscribe")} hint={ready ? url : t("phone.invalid")}>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" size="sm" disabled={!ready} onClick={() => void (isTauri() ? openUrl(url) : window.open(url, "_blank"))}>
                <ExternalLink className="size-3.5" />
                {t("phone.open")}
              </Button>
              <Button variant="secondary" size="sm" disabled={!ready || sending} onClick={() => void test()}>
                <Smartphone className="size-3.5" />
                {t("phone.test")}
              </Button>
            </div>
          </Row>
        </>
      )}
    </Card>
  );
}
