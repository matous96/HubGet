/**
 * Správci, kteří při posledním načtení nevrátili seznam nainstalovaných aplikací
 * (services/managers – getAllInstalled). Stránka Nainstalované podle toho upozorní,
 * že seznam není úplný – jinak by vypadalo, že jejich aplikace nainstalované nejsou.
 * `registryOnly`: výpis wingetu selhal a programy jsou jen podle registru, pod jinými id – že v něm
 * aplikace není, nic neznamená.
 */
import { create } from "zustand";
import type { SourceId } from "@/types";

export const useListFailures = create<{ sources: SourceId[]; registryOnly: boolean }>(() => ({ sources: [], registryOnly: false }));
