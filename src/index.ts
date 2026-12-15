// Aggiorna il file offerte.json con i volantini di Conad, Eurospin, Carrefour, Coop e Aldi.
// Lo fa girare GitHub Actions alle 8:00 e alle 12:00 ora italiana (.github/workflows/volantini.yml).
// Prova a mano:  FORCE=1 ANTHROPIC_API_KEY=... npm start
//
// offerte.json ha lo stesso formato `Flyer` dell'app (src/lib/types.ts): l'app lo scarica e lo salva sul telefono.
// Niente database e niente login: la chiave Anthropic resta nei segreti del repository, mai nell'app.
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { hourRome, todayRome, type FlyerPage, type VolantinoRow } from './common.ts';
import { scrapeEurospin } from './eurospin.ts';
import { conadFlyersForStore, useful, type NegozioSeguito } from './conad.ts';
import { buildPdfRow, type PdfFlyerInfo } from './pdf.ts';
import { aldiFlyer, carrefourFlyer, coopFlyer, eurospinStore } from './negozi-extra.ts';
import { closeBrowser } from './browser.ts';

const OUT = 'offerte.json';
/** Indirizzo pubblico dei file del repository (per le immagini delle pagine). */
const RAW = `https://raw.githubusercontent.com/${process.env.GITHUB_REPOSITORY ?? 'wondercore/ai-fatto-spesa-volantini'}/main`;
const RUN_HOURS = [8, 12]; // ora italiana
const MAX_NEW_PDF_PER_RUN = 4; // ogni PDF nuovo costa una lettura con Claude: pochi per volta

/** Formato dell'app (camelCase). */
interface Flyer {
  id: string; chain: string; title: string; validFrom: string; validTo: string; color: string;
  source: 'pdf' | 'partner'; pdfUrl?: string; storeIds: string[]; pages: FlyerPage[];
}
interface OutFile { aggiornato: string; flyers: Flyer[]; esito: Record<string, unknown> }

const toFlyer = (r: VolantinoRow): Flyer => ({
  id: r.id, chain: r.chain, title: r.title, validFrom: r.valid_from, validTo: r.valid_to, color: r.color,
  source: r.source, pdfUrl: r.pdf_url ?? undefined, storeIds: r.store_ids, pages: r.pages,
});
const count = (f: Flyer) => f.pages.reduce((n, p) => n + p.offers.length, 0);

async function main() {
  if (!process.env.FORCE && !RUN_HOURS.includes(hourRome())) {
    console.log(`A Roma sono le ${hourRome()}: giro solo alle ${RUN_HOURS.join(' e alle ')}. Niente da fare.`);
    return;
  }
  const today = todayRome();
  const prev: OutFile = JSON.parse(await readFile(OUT, 'utf8').catch(() => '{"flyers":[]}'));
  const prevById = new Map(prev.flyers.map((f) => [f.id, f]));
  const flyers: Flyer[] = [];
  const esito: Record<string, unknown> = { oggi: today };
  let errori = 0;

  // Eurospin: offerte nazionali, si rileggono ogni volta.
  try {
    const f = toFlyer(await scrapeEurospin());
    flyers.push(f);
    esito.eurospin = { offerte: count(f), fino_al: f.validTo };
  } catch (e) {
    errori++;
    esito.eurospin = { errore: String(e) };
    // se il sito non risponde teniamo le offerte di prima, se sono ancora valide
    flyers.push(...prev.flyers.filter((f) => f.chain === 'eurospin' && f.validTo >= today));
  }

  const negozi: NegozioSeguito[] = JSON.parse(await readFile('negozi.json', 'utf8'));

  // Eurospin per negozio (pagina offerte del negozio su flyer.eurospin.com).
  for (const n of negozi.filter((x) => x.chain === 'eurospin')) {
    const key = `eurospin_${n.chain_store_id}`;
    try {
      const r = await eurospinStore(n);
      if (r) flyers.push(toFlyer(r));
      esito[key] = { offerte: r?.offers_count ?? 0 };
    } catch (e) {
      errori++;
      esito[key] = { errore: String(e).slice(0, 300) };
      flyers.push(...prev.flyers.filter((f) => f.id.startsWith(`eurospin-${n.chain_store_id}-`) && f.validTo >= today));
    }
  }

  // Volantini PDF dei negozi in negozi.json (Conad, Carrefour, Coop) e quello nazionale di Aldi.
  const found = new Map<string, PdfFlyerInfo>();
  const add = (f: PdfFlyerInfo | null) => {
    if (!f || f.validTo < today) return;
    const cur = found.get(f.id);
    if (cur) cur.storeIds = [...new Set([...cur.storeIds, ...f.storeIds])];
    else found.set(f.id, f);
  };
  const chainsWithErrors = new Set<string>();
  const tryChain = async (chain: string, fn: () => Promise<void>) => {
    try { await fn(); } catch (e) {
      errori++;
      chainsWithErrors.add(chain);
      esito[`${chain}_errore`] = String(e).slice(0, 300);
    }
  };
  for (const n of negozi) {
    if (n.chain === 'conad') {
      await tryChain('conad', async () => {
        for (const f of (await conadFlyersForStore(n)).filter(useful)) {
          add({
            id: `conad-${f.slug}`, chain: 'conad', chainLabel: 'Conad',
            title: `Conad · ${f.title.charAt(0)}${f.title.slice(1).toLowerCase()}`,
            validFrom: f.validFrom, validTo: f.validTo, color: '#E2231A', pdfUrl: f.pdfUrl, storeIds: [n.chain_store_id],
          });
        }
      });
    } else if (n.chain === 'carrefour') await tryChain('carrefour', async () => add(await carrefourFlyer(n)));
    else if (n.chain === 'coop') await tryChain('coop', async () => add(await coopFlyer(n)));
  }
  await tryChain('aldi', async () => add(await aldiFlyer()));
  await closeBrowser();

  const letti: string[] = [], gia: string[] = [], rimandati: string[] = [];
  for (const info of found.values()) {
    const old = prevById.get(info.id);
    // già letto con le immagini delle pagine: non si spende di nuovo
    if (old && count(old) > 0 && old.pages.some((p) => p.imageUrl)) {
      flyers.push({ ...old, storeIds: info.storeIds });
      gia.push(info.title);
    } else if (letti.length < MAX_NEW_PDF_PER_RUN) {
      try {
        flyers.push(toFlyer(await buildPdfRow(info, RAW)));
        letti.push(info.title);
      } catch (e) {
        errori++;
        esito[`${info.id}_errore`] = String(e).slice(0, 300);
      }
    } else {
      rimandati.push(info.title); // al prossimo giro
    }
  }
  esito.pdf = { letti_ora: letti, gia_pronti: gia, al_prossimo_giro: rimandati };
  // catene con errore: teniamo i volantini di prima ancora validi
  const have = new Set(flyers.map((f) => f.id));
  flyers.push(...prev.flyers.filter((f) => chainsWithErrors.has(f.chain) && f.validTo >= today && !have.has(f.id) && f.id.startsWith(f.chain + '-') && !f.id.startsWith('eurospin')));

  // Immagini delle pagine di volantini che non ci sono più: via.
  const keep = new Set(flyers.map((f) => f.id));
  for (const d of await readdir('pagine').catch(() => [] as string[])) {
    if (!keep.has(d)) await rm(`pagine/${d}`, { recursive: true, force: true });
  }

  const out: OutFile = { aggiornato: new Date().toISOString(), flyers, esito };
  await writeFile(OUT, JSON.stringify(out) + '\n');
  console.log(JSON.stringify(esito, null, 2));
  if (flyers.length === 0) process.exit(1); // tutto fallito: il giro su GitHub diventa rosso
}

await main();
