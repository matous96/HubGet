/** Položka, na kterou klávesa přesune fokus (dokola); null = klávesa nabídce nepatří. */
export function nextIndex(key: string, current: number, count: number): number | null {
  if (!count) return null;
  if (key === "ArrowDown") return (current + 1) % count;
  if (key === "ArrowUp") return current <= 0 ? count - 1 : current - 1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}
