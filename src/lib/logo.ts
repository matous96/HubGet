/** Kresba loga HubGet na mřížce 64 × 64: písmeno H, v jehož horní mezeře je šipka stahování. */
export const LOGO_PATH =
  "M14 12h11.5a1.5 1.5 0 0 1 1.5 1.5V21h-3.8a1.6 1.6 0 0 0-1.15 2.7l8.8 9.2a1.6 1.6 0 0 0 2.3 0l8.8-9.2A1.6 1.6 0 0 0 40.8 21H37v-7.5a1.5 1.5 0 0 1 1.5-1.5H50a2 2 0 0 1 2 2v36a2 2 0 0 1-2 2H40a2 2 0 0 1-2-2v-8H26v8a2 2 0 0 1-2 2H14a2 2 0 0 1-2-2V14a2 2 0 0 1 2-2Z";

/** Totéž pro velikosti pod 24 px: hrany na mřížce 16 × 16 a větší šipka, aby zůstala ostrá. */
export const LOGO_MARK_PATH =
  "M13 12h15v12h-8l12 12 12-12h-8V12h15a1 1 0 0 1 1 1v38a1 1 0 0 1-1 1H40v-8H24v8H13a1 1 0 0 1-1-1V13a1 1 0 0 1 1-1Z";

/** Zaoblení podkladu na mřížce 64 × 64. */
export const LOGO_RADIUS = 15;

export const LOGO_COLORS = { background: "#c5f04a", glyph: "#12150f" };

/** Testovací verze: jiný podklad i opačný jas písmene, ať ji nejde zaměnit s nainstalovaným HubGetem. */
export const LOGO_TEST_COLORS = { background: "#ea580c", glyph: "#ffffff" };
