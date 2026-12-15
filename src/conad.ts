// Connettore Conad.
// Fonte: la pagina pubblica di ogni negozio su conad.it, che contiene l'elenco dei suoi volantini
// (titolo, date, PDF). Il robots.txt di conad.it permette tutto tranne /excel-volantini.xlsx, che non usiamo.
// Le offerte si leggono dal PDF ufficiale con Claude. Un volantino già letto non si rilegge:
// si aggiunge solo il negozio all'elenco dei negozi in cui vale.
import { getText, todayRome, type VolantinoRow } from './common.ts';
import { buildPdfRow } from './pdf.ts';

export interface NegozioSeguito { chain: string; chain_store_id: string; nome: string; url: string }

export interface ConadFlyerInfo {
  slug: string;
  title: string;
  pdfUrl: string;
  validFrom: string;
  validTo: string;
  promotions: string;
}

const ms2date = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(ms));

/** Legge dalla pagina del negozio l'elenco dei volantini (è un JSON dentro l'HTML). */
export async function conadFlyersForStore(store: NegozioSeguito): Promise<ConadFlyerInfo[]> {
  const html = (await getText(store.url)).replace(/&#34;/g, '"').replace(/&amp;/g, '&').replace(/&quot;/g, '"');
  const out = new Map<string, ConadFlyerInfo>();
  // Ogni volantino è un oggetto {"name":"x.pdf","pdfPath":"...","title":"...","slug":"...","validFrom":ms,"validTo":ms,...}
  // Leggiamo i campi fino al primo oggetto annidato ("link":{...}), che non ci serve.
  for (const m of html.matchAll(/\{"name":"[^"]*\.pdf","pdfPath":"([^"]+)"[^{}]*/g)) {
    const obj = m[0];
    const pick = (k: string) => obj.match(new RegExp(`"${k}":"([^"]*)"`))?.[1];
    const num = (k: string) => Number(obj.match(new RegExp(`"${k}":(\\d+)`))?.[1]);
    const slug = pick('slug');
    const title = pick('feTitle') ?? pick('title');
    if (!slug || !title || !num('validFrom') || !num('validTo')) continue;
    out.set(slug, {
      slug,
      title,
      pdfUrl: 'https://www.conad.it' + m[1].replace('/content/dam/conad-common/', '/assets/common/'),
      validFrom: ms2date(num('validFrom')),
      validTo: ms2date(num('validTo')),
      promotions: pick('promotions') ?? '',
    });
  }
  return [...out.values()];
}

/** Volantini utili per la spesa: validi oggi, esclusi i cataloghi (giocattoli, regali, premi...). */
export function useful(f: ConadFlyerInfo): boolean {
  const today = todayRome();
  return f.validFrom <= today && f.validTo >= today && f.promotions !== 'catalogo';
}

/** Scarica il PDF, ne fa le immagini delle pagine e legge le offerte (src/pdf.ts). */
export async function buildConadRow(f: ConadFlyerInfo, storeIds: string[], imageBaseUrl: string): Promise<VolantinoRow> {
  return buildPdfRow(
    {
      id: `conad-${f.slug}`,
      chain: 'conad',
      chainLabel: 'Conad',
      title: `Conad · ${f.title.charAt(0)}${f.title.slice(1).toLowerCase()}`,
      validFrom: f.validFrom,
      validTo: f.validTo,
      color: '#E2231A',
      pdfUrl: f.pdfUrl,
      storeIds,
    },
    imageBaseUrl,
  );
}
