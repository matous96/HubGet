// Testy běží v Node bez okna: úložiště v paměti místo localStorage (stav aplikace se ukládá
// přes zustand persist a odhady průběhu) – bez varování Node o chybějícím souboru úložiště.
class MemoryStorage implements Storage {
  private items = new Map<string, string>();
  get length() {
    return this.items.size;
  }
  clear() {
    this.items.clear();
  }
  getItem(key: string) {
    return this.items.get(key) ?? null;
  }
  key(index: number) {
    return [...this.items.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
  setItem(key: string, value: string) {
    this.items.set(key, String(value));
  }
}

Object.defineProperty(globalThis, "localStorage", { value: new MemoryStorage(), configurable: true });
Object.defineProperty(globalThis, "sessionStorage", { value: new MemoryStorage(), configurable: true });

// Jazyk testů napevno: jinak se vezme z počítače a testy, které hledají české texty hlášek,
// na anglickém (GitHub Actions) neprojdou
Object.defineProperty(globalThis.navigator, "language", { value: "cs-CZ", configurable: true });
