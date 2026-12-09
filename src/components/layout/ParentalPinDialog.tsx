/**
 * Dotaz na PIN rodičovského zámku (store/parentalLock.ts) před instalací nebo odinstalací.
 * U instalace jde zaškrtnout „Příště tuhle aplikaci bez PINu“ (schválená aplikace).
 */
import { Lock } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useParentalLock, usePinPrompt } from "@/store/parentalLock";

export function ParentalPinDialog() {
  const request = usePinPrompt((s) => s.queue[0]);
  if (!request) return null;
  // Nový dialog (prázdné pole, bez chyby) pro každý další dotaz ve frontě
  return <PinDialog key={request.id} />;
}

function PinDialog() {
  const { t } = useTranslation();
  const request = usePinPrompt((s) => s.queue[0]);
  const finish = usePinPrompt((s) => s.finish);
  const check = useParentalLock((s) => s.check);
  const approve = useParentalLock((s) => s.approve);
  const [pin, setPin] = useState("");
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!request) return null;

  const submit = async () => {
    if (await check(pin)) {
      if (remember && request.kind === "install") for (const app of request.apps) approve(app.appId);
      finish(true);
      return;
    }
    setPin("");
    const waiting = useParentalLock.getState().waitUntil > Date.now();
    setError(t(waiting ? "parental.wait" : "parental.wrong"));
  };

  return (
    <Modal
      open
      onClose={() => finish(false)}
      title={t("parental.askTitle")}
      footer={
        <>
          <Button variant="secondary" onClick={() => finish(false)}>
            {t("package.cancel")}
          </Button>
          <Button onClick={() => void submit()} disabled={pin.length < 4}>
            <Lock className="size-4" />
            {t("parental.unlock")}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm">{t(`parental.ask_${request.kind}`, { name: request.apps.map((a) => a.appName).join(", ") })}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <input
          type="password"
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          maxLength={8}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
          aria-label={t("parental.pin")}
          placeholder={t("parental.pin")}
          className="h-10 w-40 rounded-lg border border-line bg-surface-2 px-3 text-center text-lg tracking-[0.4em] outline-none focus:border-accent/50"
        />
      </form>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
      {request.kind === "install" && (
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="size-4 accent-[var(--color-accent)]" />
          {t("parental.remember")}
        </label>
      )}
    </Modal>
  );
}
