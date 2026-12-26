import { expect, test } from "vitest";
import { useNewPcChoice } from "./newPc";

test("výběr na Novém počítači: přidat, odebrat, vymazat po zařazení k instalaci", () => {
  const { toggle, clear } = useNewPcChoice.getState();
  toggle("mozilla-firefox");
  toggle("7zip-7zip");
  expect(useNewPcChoice.getState().selected).toEqual(["mozilla-firefox", "7zip-7zip"]);
  toggle("mozilla-firefox");
  expect(useNewPcChoice.getState().selected).toEqual(["7zip-7zip"]);
  clear();
  expect(useNewPcChoice.getState().selected).toEqual([]);
});
