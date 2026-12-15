import { AccountButton } from "@/components/auth/AccountButton";
import { NotificationCenter } from "./NotificationCenter";
import { ThemeToggle } from "./ThemeToggle";

/**
 * Pravá část horní lišty: oznámení (zvoneček), tmavý / světlý režim a přihlášení / účet.
 * Publikovat, GitHub, kontakt, jazyk a O HubGetu jsou v nabídce „⋯“ vedle Nastavení (AppMenu).
 */
export function CommunityBar() {
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {/* Historie oznámení a chyb (odznak s počtem nových chyb) */}
      <NotificationCenter />
      <ThemeToggle />
      <AccountButton />
    </div>
  );
}
