import { describe, expect, it } from "vitest";
import { jobsToStart, startVerdict } from "./jobConcurrency";
import type { SourceId } from "@/types";

interface TestJob {
  id: string;
  source: SourceId;
  alone?: boolean;
}

const job = (id: string, source: SourceId = "winget", alone = false): TestJob => ({ id, source, alone });
const alone = (j: TestJob) => !!j.alone;
const ids = (jobs: TestJob[]) => jobs.map((j) => j.id);

describe("souběžné operace ve frontě", () => {
  it("spustí najednou nejvýš nastavený počet úloh wingetu", () => {
    const queued = [job("a"), job("b"), job("c"), job("d")];
    expect(ids(jobsToStart(queued, [], 3, alone))).toEqual(["a", "b", "c"]);
    expect(ids(jobsToStart(queued, [job("x")], 3, alone))).toEqual(["a", "b"]);
    // 1 = jako dřív, jedna po druhé
    expect(ids(jobsToStart(queued, [], 1, alone))).toEqual(["a"]);
    expect(ids(jobsToStart(queued, [job("x")], 1, alone))).toEqual([]);
  });

  it("od Chocolatey a Scoopu jedna operace najednou, další ve frontě ji smí předběhnout", () => {
    const queued = [job("choco1", "chocolatey"), job("choco2", "chocolatey"), job("w1"), job("scoop1", "scoop")];
    expect(ids(jobsToStart(queued, [], 4, alone))).toEqual(["choco1", "w1", "scoop1"]);
    expect(startVerdict(job("choco3", "chocolatey"), [job("choco1", "chocolatey")], 4, alone)).toBe("skip");
  });

  it("úloha, která musí běžet sama, počká na ostatní a nic ji nepředběhne", () => {
    const tracked = job("tracked", "winget", true);
    expect(startVerdict(tracked, [job("x")], 3, alone)).toBe("block");
    expect(ids(jobsToStart([tracked, job("b")], [job("x")], 3, alone))).toEqual([]);
    // Na prázdné frontě začne – a dokud běží, nic dalšího
    expect(ids(jobsToStart([tracked, job("b")], [], 3, alone))).toEqual(["tracked"]);
    expect(ids(jobsToStart([job("b")], [tracked], 3, alone))).toEqual([]);
  });
});
