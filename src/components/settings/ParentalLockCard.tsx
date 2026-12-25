/**
 * Nastavení → Oprávnění správce a nebezpečná nastavení → Rodičovský zámek (store/parentalLock.ts):
 * zapnutí s novým PINem, změna PINu a vypnutí (obojí jen se současným PINem), schválené aplikace.
 */
import { Lock, LockOpen } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useParentalLock, usePinPrompt, validPin } from "@/store/parentalLock";
import { Card, Row } from "./SettingsUi";

const pinField = "h-10 w-40 rounded-lg border border-line bg-surface-2 px-3 text-center text-lg tracking-[0.4em] outline-none focus:border-accent/50";

export function ParentalLockCard() {
  const { t } = useTranslation();
  const { enabled, approved, disable, clearApproved } = useParentalLock();
  const [setting, setSetting] = useState(false);

  /** Změna zámku jen se současným PINem (odemčený HubGet se neptá). */
  const withPin = async (action: () => void) => {
    const { unlockedUntil } = useParentalLock.getState();
    if (Date.now() < unlockedUntil || (await usePinPrompt.getState().ask("settings"))) action();
  };

  return (
    <Card title={t("parental.title")}>
      <Row label={t("parental.label")} hint={t("parental.hint")}>
        {enabled ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => void withPin(() => setSetting(true))}>
              {t("parental.change")}
            </Button>
            <Button variant="danger" size="sm" onClick={() => void withPin(disable)}>
              <LockOpen className="size-3.5" />
              {t("parental.disable")}
            </Button>
          </div>
        ) : (
          <Button variant="secondary" size="sm" onClick={() => setSetting(true)}>
            <Lock className="size-3.5" />
            {t("parental.enable")}
          </Button>
        )}
      </Row>
      {enabled && approved.length > 0 && (
        <Row label={t("parental.approved", { count: approved.length })} hint={t("parental.approvedHint")}>
          <Button variant="secondary" size="sm" onClick={clearApproved}>
            {t("parental.clearApproved")}
          </Button>
        </Row>
      )}
      {setting && <SetPinDialog onClose={() => setSetting(false)} />}
    </Card>
  );
}

/** Nový PIN – dvakrát pro kontrolu. */
function SetPinDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const setPin = useParentalLock((s) => s.setPin);
  const [pin, setPinValue] = useState("");
  const [again, setAgain] = useState("");
  const error = pin.length >= 4 && !validPin(pin) ? t("parental.invalid") : again.length >= pin.length && again !== pin && again ? t("parental.mismatch") : null;
  const ready = validPin(pin) && pin === again;

  const save = async () => {
    if (!ready) return;
    await setPin(pin);
    onClose();
  };

  const input = (value: string, onChange: (v: string) => void, label: string, autoFocus = false) => (
    <input
      type="password"
      inputMode="numeric"
      autoComplete="new-password"
      autoFocus={autoFocus}
      maxLength={8}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
      aria-label={label}
      placeholder={label}
      className={pinField}
    />
  );

  return (
    <Modal
      open
      onClose={onClose}
      title={t("parental.setTitle")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("package.cancel")}
          </Button>
          <Button onClick={() => void save()} disabled={!ready}>
            <Lock className="size-4" />
            {t("parental.save")}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-muted">{t("parental.setHint")}</p>
      <form
        className="flex flex-wrap gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {input(pin, setPinValue, t("parental.newPin"), true)}
        {input(again, setAgain, t("parental.repeatPin"))}
        <button type="submit" hidden />
      </form>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </Modal>
  );
}
