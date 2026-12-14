// Connettore Conad.
// Fonte: la pagina pubblica di ogni negozio su conad.it, che contiene l'elenco dei suoi volantini
// (titolo, date, PDF). Il robots.txt di conad.it permette tutto tranne /excel-volantini.xlsx, che non usiamo.
// Le offerte si leggono dal PDF ufficiale con Claude. Un volantino già letto non si rilegge:
// si aggiunge solo il negozio all'elenco dei negozi in cui vale.
import Anthropic from '@anthropic-ai/sdk';
import { getText, todayRome, toPages, type FlyerOffer, type VolantinoRow } from './common.ts';

const MODEL = process.env.ANTHROPIC_MODEL ?? 'claude-opus-5-5';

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

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['offers'],
  properties: {
    offers: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'brand', 'size', 'price', 'oldPrice', 'pricePerUnit', 'cardOnly', 'page'],
        properties: {
          title: { type: 'string', description: 'Nome del prodotto come nel volantino, senza marca, in minuscolo con iniziale maiuscola' },
          brand: { type: ['string', 'null'] },
          size: { type: ['string', 'null'], description: 'Formato, es. "500 g", "6 x 1,5 L", "al kg"' },
          price: { type: 'number', description: 'Prezzo in offerta in euro' },
          oldPrice: { type: ['number', 'null'], description: 'Prezzo pieno / barrato, se indicato' },
          pricePerUnit: { type: ['string', 'null'], description: 'Prezzo al kg o al litro come scritto, es. "3,98 €/kg"' },
          cardOnly: { type: 'boolean', description: 'true se il prezzo vale solo con la carta fedeltà (Carta Insieme)' },
          page: { type: 'integer', description: 'Numero della pagina del PDF (la prima è 1)' },
        },
      },
    },
  },
} as const;

const PROMPT = `Questo è un volantino di un supermercato Conad.
Elenca TUTTE le offerte di prodotti alimentari e per la casa con un prezzo in euro.
Ignora concorsi, raccolte punti, servizi, viaggi, assicurazioni e prodotti senza prezzo.
Per le offerte "3x2", "1+1" o simili usa il prezzo di un pezzo come scritto e mettilo nel titolo (es. "Yogurt bianco (3x2)").
Non inventare: se un dato non c'è, usa null.`;

interface Extracted {
  title: string; brand: string | null; size: string | null; price: number; oldPrice: number | null;
  pricePerUnit: string | null; cardOnly: boolean; page: number;
}

/** Fa leggere il PDF a Claude e restituisce le offerte. */
export async function extractOffers(pdfUrl: string, flyerId: string): Promise<Omit<FlyerOffer, 'bbox'>[]> {
  const client = new Anthropic(); // legge ANTHROPIC_API_KEY dai segreti del repository GitHub
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: 64000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default', // se il modello rifiuta, la richiesta passa da sola a un altro modello
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [
      {
        role: 'user',
        content: [
          { type: 'document', source: { type: 'url', url: pdfUrl } },
          { type: 'text', text: PROMPT },
        ],
      },
    ],
  } as never);
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') throw new Error('Claude ha rifiutato la lettura del volantino');
  if (msg.stop_reason === 'max_tokens') console.warn(`volantino ${flyerId}: risposta tagliata, alcune offerte mancano`);
  const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  const parsed = JSON.parse(text) as { offers: Extracted[] };
  return parsed.offers
    .filter((o) => o.title && o.price > 0)
    .map((o, i) => ({
      id: `${flyerId}-${i}`,
      productKey: '',
      emoji: '',
      title: o.title,
      brand: o.brand ?? undefined,
      size: o.size ?? undefined,
      price: o.price,
      oldPrice: o.oldPrice && o.oldPrice > o.price ? o.oldPrice : undefined,
      pricePerUnit: o.pricePerUnit ?? undefined,
      cardOnly: o.cardOnly,
      sourcePage: o.page,
    }));
}

export async function buildConadRow(f: ConadFlyerInfo, storeIds: string[]): Promise<VolantinoRow> {
  const id = `conad-${f.slug}`;
  const offers = await extractOffers(f.pdfUrl, id);
  return {
    id,
    chain: 'conad',
    title: `Conad · ${f.title.charAt(0)}${f.title.slice(1).toLowerCase()}`,
    valid_from: f.validFrom,
    valid_to: f.validTo,
    color: '#E2231A',
    source: 'pdf',
    pdf_url: f.pdfUrl,
    store_ids: storeIds,
    pages: toPages(offers),
    offers_count: offers.length,
  };
}
