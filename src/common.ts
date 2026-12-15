// Tipi e utilità condivisi dai connettori. Stesso formato di src/lib/types.ts (Flyer, FlyerPage, FlyerOffer).

export interface BBox { x: number; y: number; w: number; h: number }

export interface FlyerOffer {
  id: string;
  /** Vuoto: lo calcola l'app con il suo dizionario (src/lib/matching.ts → parseProduct). */
  productKey: string;
  variant?: string;
  title: string;
  brand?: string;
  size?: string;
  price: number;
  oldPrice?: number;
  pricePerUnit?: string;
  cardOnly?: boolean;
  /** Vuoto: lo sceglie l'app (src/data/icons.ts → autoIcon). */
  emoji: string;
  bbox: BBox;
  /** Pagina del PDF originale da cui arriva l'offerta (solo Conad). */
  sourcePage?: number;
  imageUrl?: string;
  validTo?: string;
}

export interface FlyerPage {
  number: number;
  imageUrl?: string;
  /** altezza / larghezza dell'immagine della pagina */
  aspect?: number;
  offers: FlyerOffer[];
}

export interface VolantinoRow {
  id: string;
  chain: string;
  title: string;
  valid_from: string;
  valid_to: string;
  color: string;
  source: 'pdf' | 'partner';
  pdf_url?: string | null;
  store_ids: string[];
  pages: FlyerPage[];
  offers_count: number;
}

/** Ci presentiamo in modo chiaro ai siti: niente finti browser. */
export const USER_AGENT = 'AIFattoSpesa/1.0 (app personale per la lista della spesa; 2 controlli al giorno)';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function getText(url: string, accept = 'text/html,application/json'): Promise<string> {
  const res = await fetch(url, { headers: { 'user-agent': USER_AGENT, accept } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return await res.text();
}

/** "1,99€" → 1.99 */
export function euroToNumber(s?: string | null): number | undefined {
  if (!s) return undefined;
  const m = s.replace(/\./g, '').match(/(\d+)(?:,(\d{1,2}))?/);
  if (!m) return undefined;
  return Number(`${m[1]}.${(m[2] ?? '0').padEnd(2, '0')}`);
}

/** "24/12/2026" → "2026-12-24" */
export function itDateToIso(s?: string | null): string | undefined {
  const m = s?.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : undefined;
}

/** Data di oggi a Roma, "YYYY-MM-DD". */
export function todayRome(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date());
}

export function hourRome(): number {
  return Number(new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
}

/** Griglia 2 colonne x 3 righe sotto la testata: la stessa dei volantini demo, così l'app disegna la pagina. */
export function cellBox(i: number): BBox {
  const col = i % 2;
  const row = Math.floor(i / 2);
  const top = 0.14;
  const h = (1 - top - 0.03) / 3;
  return { x: 0.03 + col * 0.475, y: top + row * h, w: 0.45, h: h - 0.02 };
}

/** Divide le offerte in pagine "disegnate" da 6. */
export function toPages(offers: Omit<FlyerOffer, 'bbox'>[]): FlyerPage[] {
  const pages: FlyerPage[] = [];
  for (let p = 0; p * 6 < offers.length; p++) {
    pages.push({
      number: p + 1,
      offers: offers.slice(p * 6, p * 6 + 6).map((o, i) => ({ ...o, bbox: cellBox(i) })),
    });
  }
  return pages;
}
