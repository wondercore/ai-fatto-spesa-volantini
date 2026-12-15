// Lettura generica di un volantino PDF: pagine in JPEG (pagine/<id>/) e offerte lette da Claude con il riquadro.
// Usato da Conad, Carrefour, Coop, Aldi, Iper.
import Anthropic from '@anthropic-ai/sdk';
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { USER_AGENT, type FlyerPage, type VolantinoRow } from './common.ts';

const MODEL = process.env.ANTHROPIC_MODEL ?? 'claude-opus-5-5';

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
        required: ['title', 'brand', 'size', 'price', 'oldPrice', 'pricePerUnit', 'cardOnly', 'page', 'box'],
        properties: {
          title: { type: 'string', description: 'Nome del prodotto come nel volantino, senza marca, in minuscolo con iniziale maiuscola' },
          brand: { type: ['string', 'null'] },
          size: { type: ['string', 'null'], description: 'Formato, es. "500 g", "6 x 1,5 L", "al kg"' },
          price: { type: 'number', description: 'Prezzo in offerta in euro' },
          oldPrice: { type: ['number', 'null'], description: 'Prezzo pieno / barrato, se indicato' },
          pricePerUnit: { type: ['string', 'null'], description: 'Prezzo al kg o al litro come scritto, es. "3,98 €/kg"' },
          cardOnly: { type: 'boolean', description: 'true se il prezzo vale solo con la carta fedeltà o l\'app della catena' },
          page: { type: 'integer', description: 'Numero della pagina, come indicato prima della sua immagine' },
          box: {
            type: 'object',
            additionalProperties: false,
            required: ['x', 'y', 'w', 'h'],
            description: "Riquadro dell'offerta (foto + nome + prezzo) in pixel dell'immagine della pagina: angolo in alto a sinistra, larghezza, altezza",
            properties: { x: { type: 'integer' }, y: { type: 'integer' }, w: { type: 'integer' }, h: { type: 'integer' } },
          },
        },
      },
    },
  },
} as const;

const prompt = (chain: string) => `Queste sono pagine di un volantino di un supermercato ${chain}.
Elenca TUTTE le offerte di prodotti alimentari e per la casa con un prezzo in euro, pagina per pagina.
Per ogni offerta indica il numero di pagina e il riquadro in pixel nell'immagine di quella pagina
(che comprenda foto, nome e prezzo del prodotto).
Ignora concorsi, raccolte punti, servizi, viaggi, assicurazioni e prodotti senza prezzo.
Per le offerte "3x2", "1+1" o simili usa il prezzo di un pezzo come scritto e mettilo nel titolo (es. "Yogurt bianco (3x2)").
Non inventare: se un dato non c'è, usa null.`;

interface Extracted {
  title: string; brand: string | null; size: string | null; price: number; oldPrice: number | null;
  pricePerUnit: string | null; cardOnly: boolean; page: number; box: { x: number; y: number; w: number; h: number };
}

export interface PageImage { number: number; file: string; width: number; height: number }

const PAGES_PER_REQUEST = 8;

/** Fa leggere a Claude le immagini delle pagine (a gruppi) e restituisce le offerte con il riquadro. */
async function extractFromPages(pages: PageImage[], chain: string): Promise<Extracted[]> {
  const client = new Anthropic(); // legge ANTHROPIC_API_KEY dai segreti del repository GitHub
  const out: Extracted[] = [];
  for (let i = 0; i < pages.length; i += PAGES_PER_REQUEST) {
    const group = pages.slice(i, i + PAGES_PER_REQUEST);
    const content: unknown[] = [];
    for (const p of group) {
      content.push({ type: 'text', text: `Pagina ${p.number} (immagine larga ${p.width} e alta ${p.height} pixel):` });
      content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: (await readFile(p.file)).toString('base64') } });
    }
    content.push({ type: 'text', text: prompt(chain) });
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 64000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default', // se il modello rifiuta, la richiesta passa da sola a un altro modello
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content }],
    } as never);
    const msg = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') throw new Error('Claude ha rifiutato la lettura del volantino');
    if (msg.stop_reason === 'max_tokens') console.warn(`pagine ${group[0].number}-${group.at(-1)!.number}: risposta tagliata`);
    const text = msg.content.flatMap((b: { type: string; text?: string }) => (b.type === 'text' ? [b.text ?? ''] : [])).join('');
    out.push(...(JSON.parse(text) as { offers: Extracted[] }).offers);
    console.log(`${chain}: lette le pagine ${group[0].number}-${group.at(-1)!.number}`);
  }
  return out;
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));

export interface PdfFlyerInfo {
  /** id del volantino nell'app, es. "carrefour-29_2026_MRK" */
  id: string;
  chain: string;
  /** nome della catena come si legge, es. "Carrefour" */
  chainLabel: string;
  title: string;
  validFrom: string;
  validTo: string;
  color: string;
  pdfUrl: string;
  storeIds: string[];
}

/** Scarica il PDF, ne fa le immagini delle pagine (in pagine/<id>/) e legge le offerte. */
export async function buildPdfRow(f: PdfFlyerInfo, imageBaseUrl: string): Promise<VolantinoRow> {
  const id = f.id;
  const pages = await renderPdf(f.pdfUrl, `pagine/${id}`);
  const extracted = await extractFromPages(pages, f.chainLabel);
  const flyerPages: FlyerPage[] = pages.map((p) => ({
    number: p.number,
    imageUrl: `${imageBaseUrl}/pagine/${id}/${basename(p.file)}`,
    aspect: p.height / p.width,
    offers: [],
  }));
  extracted
    .filter((o) => o.title && o.price > 0)
    .forEach((o, i) => {
      const pg = pages.find((p) => p.number === o.page);
      const fp = flyerPages.find((p) => p.number === o.page);
      if (!pg || !fp) return;
      const x = clamp(o.box.x / pg.width), y = clamp(o.box.y / pg.height);
      fp.offers.push({
        id: `${id}-${i}`,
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
        bbox: { x, y, w: clamp(o.box.w / pg.width) || 0.2, h: clamp(o.box.h / pg.height) || 0.15 },
      });
    });
  return {
    id,
    chain: f.chain,
    title: f.title,
    valid_from: f.validFrom,
    valid_to: f.validTo,
    color: f.color,
    source: 'pdf',
    pdf_url: f.pdfUrl,
    store_ids: f.storeIds,
    pages: flyerPages,
    offers_count: flyerPages.reduce((n, p) => n + p.offers.length, 0),
  };
}

/** PDF → JPEG larghi 1100 px con pdftoppm (poppler-utils). */
export async function renderPdf(pdfUrl: string, dir: string): Promise<PageImage[]> {
  const res = await fetch(pdfUrl, { headers: { 'user-agent': USER_AGENT } });
  if (!res.ok) throw new Error(`${res.status} ${pdfUrl}`);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const pdf = join(dir, '..', `${basename(dir)}.pdf`);
  await writeFile(pdf, Buffer.from(await res.arrayBuffer()));
  execFileSync('pdftoppm', ['-jpeg', '-jpegopt', 'quality=72,optimize=y', '-scale-to-x', '1100', '-scale-to-y', '-1', pdf, join(dir, 'p')]);
  await rm(pdf);
  const files = (await readdir(dir)).filter((n) => n.endsWith('.jpg')).sort();
  const out: PageImage[] = [];
  for (const name of files) {
    const file = join(dir, name);
    const n = Number(name.match(/(\d+)\.jpg$/)![1]);
    const { width, height } = jpegSize(await readFile(file));
    out.push({ number: n, file, width, height });
  }
  return out.sort((a, b) => a.number - b.number);
}

/** Larghezza e altezza di un JPEG (marcatore SOF). */
function jpegSize(b: Buffer): { width: number; height: number } {
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const marker = b[i + 1];
    const len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  throw new Error('JPEG senza dimensioni');
}
