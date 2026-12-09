/**
 * Souběžné operace ve frontě (store/jobs.ts): které úlohy smí běžet najednou.
 *  - nejvýš `max` úloh (Nastavení → Aktualizace balíčků → Souběžné operace),
 *  - souběžně jen winget – Chocolatey, Scoop a správci pro vývojáře mají vlastní zámek, od každého
 *    tedy jedna operace najednou (jiná úloha za ní ve frontě ji smí předběhnout),
 *  - úloha „sama“ (sledovaná instalace se snímkem systému, interaktivní instalace, opakování po
 *    souběžné instalaci MSI) počká, až doběhnou ostatní, a dokud běží, nic dalšího nezačne;
 *    úlohy za ní ve frontě ji nepředbíhají, jinak by se na řadu nedostala.
 */
import type { SourceId } from "@/types";

export interface ConcurrentJob {
  source: SourceId;
}

/** start = spustit teď; skip = počkat, ale další ve frontě smí začít; block = počkat a nic za ní. */
export type StartVerdict = "start" | "skip" | "block";

/** Správci, kterým nevadí víc operací najednou. */
const PARALLEL_SOURCES = new Set<SourceId>(["winget"]);

export function startVerdict<J extends ConcurrentJob>(job: J, running: J[], max: number, alone: (job: J) => boolean): StartVerdict {
  if (running.length === 0) return "start";
  if (alone(job) || running.some(alone) || running.length >= Math.max(1, max)) return "block";
  if (!PARALLEL_SOURCES.has(job.source) && running.some((r) => r.source === job.source)) return "skip";
  return "start";
}

/** Úlohy z fronty (v pořadí), které teď začnou – podle běžících a pravidel startVerdict. */
export function jobsToStart<J extends ConcurrentJob>(queued: J[], running: J[], max: number, alone: (job: J) => boolean): J[] {
  const started: J[] = [];
  const now = [...running];
  for (const job of queued) {
    const verdict = startVerdict(job, now, max, alone);
    if (verdict === "block") break;
    if (verdict === "skip") continue;
    started.push(job);
    now.push(job);
  }
  return started;
}
