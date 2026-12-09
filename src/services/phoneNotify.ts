/**
 * Oznámení na telefon přes ntfy (Nastavení → Oznámení → Na telefon; ntfy.sh – open source, zdarma,
 * bez účtu, jde i vlastní server). Výchozí vypnuto. Telefon odebírá kanál v aplikaci ntfy; HubGet
 * do něj pošle chyby operací, dokončené operace (u dávky souhrn) a nalezené aktualizace – podle
 * voleb. Zpráva obsahuje názvy aplikací; kanál zná jen ten, kdo zná jeho (náhodný) název.
 * Posílá se JSON na kořen serveru (diakritika by v hlavičkách HTTP neprošla).
 */
import { useNotificationPrefs, type NotificationPrefs } from "@/store/notificationPrefs";
import type { NotifyEvent } from "./notify";

/** Adresa serveru ntfy: jen https (CSP aplikace i bezpečnost), bez dotazu a kotvy. */
export const validPhoneServer = (server: string) => /^https:\/\/[^\s/?#]+(?:\/[^\s?#]*)?$/.test(server.trim());

/** Název kanálu podle pravidel ntfy (písmena, číslice, - a _, nejvýš 64 znaků) – aspoň 6 znaků, krátký by šel uhodnout. */
export const validPhoneTopic = (topic: string) => /^[A-Za-z0-9_-]{6,64}$/.test(topic);

/** Nový náhodný kanál – nedá se uhodnout. */
export const newPhoneTopic = () => `hubget-${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;

/** Adresa kanálu (k odběru v prohlížeči nebo v aplikaci ntfy). */
export const phoneTopicUrl = (server: string, topic: string) => `${server.trim().replace(/\/+$/, "")}/${topic}`;

type PhonePrefs = Pick<NotificationPrefs, "phone" | "phoneServer" | "phoneTopic" | "phoneFailures" | "phoneFinished" | "phoneUpdates">;

/** Patří událost na telefon? Jednotlivé výsledky během dávky ne (přijde souhrn), tiché selhání na pozadí ne. */
export function forPhone(event: Pick<NotifyEvent, "type" | "popup">, prefs: PhonePrefs): boolean {
  if (!prefs.phone || !validPhoneServer(prefs.phoneServer) || !validPhoneTopic(prefs.phoneTopic)) return false;
  switch (event.type) {
    case "test":
      return true;
    case "failure":
      return prefs.phoneFailures && event.popup !== false;
    case "summary":
      return prefs.phoneFinished;
    case "success":
      return prefs.phoneFinished && event.popup !== false;
    case "updates":
      return prefs.phoneUpdates;
    default:
      return false;
  }
}

export interface PhoneMessage {
  topic: string;
  title: string;
  message: string;
  tags: string[];
  priority: number;
}

/** Zpráva pro ntfy: chyba a bezpečnostní aktualizace s vyšší prioritou a ikonou. */
export function phoneMessage(event: Pick<NotifyEvent, "type" | "tone" | "title" | "message">, topic: string): PhoneMessage {
  const urgent = event.tone === "error";
  const tags = event.type === "failure" ? ["warning"] : event.type === "updates" ? [urgent ? "rotating_light" : "arrows_counterclockwise"] : ["white_check_mark"];
  return { topic, title: event.title ?? "HubGet", message: event.message, tags, priority: urgent ? 4 : 3 };
}

/** Pošle zprávu na server ntfy; chyba (bez připojení, špatný server) se jen vrátí. */
export async function postToPhone(server: string, body: PhoneMessage): Promise<boolean> {
  try {
    const response = await fetch(server.trim().replace(/\/+$/, ""), { method: "POST", body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
    return response.ok;
  } catch {
    return false;
  }
}

/** Z notifyEvent: událost podle předvoleb pošle na telefon (na pozadí, chyba nic nezastaví). */
export function sendToPhone(event: NotifyEvent) {
  const prefs = useNotificationPrefs.getState();
  if (!forPhone(event, prefs)) return;
  void postToPhone(prefs.phoneServer, phoneMessage(event, prefs.phoneTopic)).then((ok) => {
    if (!ok) console.warn("[HubGet] Oznámení na telefon se nepodařilo odeslat");
  });
}
