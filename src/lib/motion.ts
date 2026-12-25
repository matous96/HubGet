/** Jednotný pohyb oken a panelů: rychle doběhne na místo, bez pružného zhoupnutí. */
export const SETTLE = { type: "spring", bounce: 0, duration: 0.3 } as const;
