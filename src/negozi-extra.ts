// Connettori per negozio: Carrefour, Coop, Aldi (PDF) ed Eurospin (pagina offerte del negozio).
// Fonti verificate il 15/12/2026: tutte pagine pubbliche, senza login, con robots.txt che le permette.
import { getText, euroToNumber, itDateToIso, sleep, todayRome, toPages, type FlyerOffer, type VolantinoRow } from './common.ts';
import { addDays, openPage, rangeFromText } from './browser.ts';
import type { PdfFlyerInfo } from './pdf.ts';
import type { NegozioSeguito } from './conad.ts';

const slugify = (s: string) => s.normalize('NFD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

/**
 * Carrefour: la pagina del negozio su carrefour.it/volantino/... (robots.txt: permesso) elenca i volantini;
 * il primo pulsante "Scarica il PDF" è il volantino principale. Ne leggiamo l'indirizzo dal download, senza salvarlo.
 */
export async function carrefourFlyer(n: NegozioSeguito): Promise<PdfFlyerInfo | null> {
  const page = await openPage(n.url, 7000);
  try {
    const text = (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ');
    const range = rangeFromText(text, todayRome());
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), page.getByText(/scarica il pdf/i).first().click()]);
    const pdfUrl = dl.url();
    await dl.cancel().catch(() => {});
    const ed = pdfUrl.match(/id_edizione=(\d+)/)?.[1] ?? slugify(pdfUrl);
    const today = todayRome();
    return {
      id: `carrefour-${ed}`,
      chain: 'carrefour',
      chainLabel: 'Carrefour',
      title: 'Carrefour · Volantino',
      validFrom: range?.from ?? today,
      validTo: range?.to ?? addDays(today, 7),
      color: '#0E4DA4',
      pdfUrl,
      storeIds: [n.chain_store_id],
    };
  } finally {
    await page.context().close();
  }
}

/**
 * Coop: ogni cooperativa ha il suo sito; la pagina "volantino" del negozio (es. coopetruria.coop.it, che copre il Lazio)
 * contiene le anteprime dei PDF su Adobe AEM: togliendo "/jcr:content/renditions/..." si ha il PDF.
 * Si prendono solo i volantini (cartella /flyers/volantini/), non i cataloghi.
 */
export async function coopFlyer(n: NegozioSeguito): Promise<PdfFlyerInfo | null> {
  const page = await openPage(n.url, 7000);
  try {
    const html = await page.content();
    const text = (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ');
    const m = html.match(/https:\/\/[^"'\s]*adobeaemcloud\.com\/+content\/dam\/[^"']*\/flyers\/volantini\/[^"']*?\.pdf/i);
    if (!m) return null;
    const pdfUrl = m[0].replace(/\/\/content\//, '/content/').replace(/&amp;/g, '&').replace(/ /g, '%20');
    const name = decodeURIComponent(pdfUrl.split('/').pop()!.replace(/\.pdf$/i, ''));
    const range = rangeFromText(text, todayRome());
    const today = todayRome();
    return {
      id: `coop-${slugify(name)}`,
      chain: 'coop',
      chainLabel: 'Coop',
      title: `Coop · ${name.charAt(0)}${name.slice(1).toLowerCase()}`,
      validFrom: range?.from ?? today,
      validTo: range?.to ?? addDays(today, 10),
      color: '#E4002B',
      pdfUrl,
      storeIds: [n.chain_store_id],
    };
  } finally {
    await page.context().close();
  }
}

const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

/**
 * Aldi: volantino nazionale su volantino.aldi.it (Publitas), linkato da aldi.it/volantino-online.
 * Robots.txt di aldi.it: permesso, anche ai bot AI. Si sceglie il volantino "offerte da lunedì <data>" già iniziato più recente.
 */
export async function aldiFlyer(): Promise<PdfFlyerInfo | null> {
  const today = todayRome();
  const list = await openPage('https://www.aldi.it/volantino-online', 5000);
  let best: { url: string; from: string } | null = null;
  try {
    const links = await list.$$eval('a[href]', (as) => as.map((a) => (a as HTMLAnchorElement).href));
    for (const l of new Set(links)) {
      const m = l.match(/volantino\.aldi\.it\/(aldi_offerte_da_lunedi_(\d{1,2})_([a-z]+))/i);
      if (!m) continue;
      const mo = MESI.indexOf(m[3].toLowerCase()) + 1;
      if (!mo) continue;
      let y = Number(today.slice(0, 4));
      if (mo === 12 && today.slice(5, 7) === '01') y--;
      if (mo === 1 && today.slice(5, 7) === '12') y++;
      const from = `${y}-${String(mo).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
      if (from <= today && (!best || from > best.from)) best = { url: `https://volantino.aldi.it/${m[1]}/page/1`, from };
    }
  } finally {
    await list.context().close();
  }
  if (!best) return null;
  await sleep(2000);
  const page = await openPage(best.url, 6000);
  try {
    const hrefs = await page.$$eval('a[href]', (as) => as.map((a) => (a as HTMLAnchorElement).href));
    const pdfUrl = hrefs.find((h) => /volantino\.aldi\.it\/.*\.pdf/i.test(h));
    if (!pdfUrl) return null;
    return {
      id: `aldi-${best.from}`,
      chain: 'aldi',
      chainLabel: 'Aldi',
      title: 'Aldi · Offerte della settimana',
      validFrom: best.from,
      validTo: addDays(best.from, 6),
      color: '#00005F',
      pdfUrl,
      storeIds: [],
    };
  } finally {
    await page.context().close();
  }
}

/**
 * Eurospin per negozio: flyer.eurospin.com (robots.txt: Allow /). La sitemap elenca le promozioni di ogni negozio;
 * la pagina mostra i prodotti dopo averli caricati da sola, quindi la leggiamo con il browser come un visitatore.
 */
export async function eurospinStore(n: NegozioSeguito): Promise<VolantinoRow | null> {
  const today = todayRome();
  const sitemap = await getText('https://flyer.eurospin.com/it-it/sitemap.xml', 'application/xml,text/xml,*/*');
  const slug = n.chain_store_id; // es. "roma-2"
  const promos = [...new Set([...sitemap.matchAll(new RegExp(`https://flyer\\.eurospin\\.com/it-it/punti-vendita/${slug}/promozioni/[^<\\s]+`, 'g'))].map((m) => m[0]))]
    .filter((u) => !/apertura/.test(u));
  const offers: Omit<FlyerOffer, 'bbox'>[] = [];
  let validTo = today;
  for (const url of promos.slice(0, 4)) {
    const page = await openPage(url, 8000);
    try {
      // ogni prodotto è una scheda con il pulsante "Vedi prodotto"
      const cards = await page.$$eval('*', (els) =>
        els
          .filter((e) => (e as HTMLElement).innerText?.includes('Vedi prodotto') && (e as HTMLElement).innerText.split('Vedi prodotto').length === 2 && /€/.test((e as HTMLElement).innerText))
          .map((e) => (e as HTMLElement).innerText),
      );
      const seen = new Set<string>();
      for (const c of cards) {
        if (seen.has(c)) continue;
        seen.add(c);
        const lines = c.split('\n').map((l) => l.trim()).filter(Boolean);
        const until = lines.find((l) => /^fino al/i.test(l));
        const end = until ? itDateToIso(`${until.match(/(\d{1,2}\/\d{1,2})/)?.[1]}/${today.slice(0, 4)}`) : undefined;
        const start = lines.findIndex((l) => /^fino al/i.test(l)) + 1;
        const sizeIdx = lines.findIndex((l, i) => i >= start && /^(\d+[,.]?\d*\s?(g|kg|ml|l|cl|pz|x)\b|al kg|al pezzo|\d+ x )/i.test(l));
        const nameLines = lines.slice(start, sizeIdx > start ? sizeIdx : start + 1).filter((l) => !/€/.test(l));
        const priceLine = lines.find((l) => /€\s*\/\s*PZ/i.test(l)) ?? lines.find((l) => /€ al kg/i.test(l));
        const price = euroToNumber(priceLine);
        if (!nameLines.length || price === undefined) continue;
        const name = nameLines[0];
        const title = name.charAt(0) + name.slice(1).toLowerCase();
        offers.push({
          id: `eurospin-${slug}-${slugify(title)}-${offers.length}`,
          productKey: '',
          emoji: '',
          title,
          brand: nameLines[1] ? nameLines[1].charAt(0) + nameLines[1].slice(1).toLowerCase() : undefined,
          size: sizeIdx > 0 ? lines[sizeIdx] : undefined,
          price,
          pricePerUnit: lines.find((l) => /€\s*(KG|L)\b/i.test(l) && l !== priceLine),
          validTo: end,
        });
        if (end && end > validTo) validTo = end;
      }
    } finally {
      await page.context().close();
    }
    await sleep(2000);
  }
  if (!offers.length) return null;
  return {
    id: `eurospin-${slug}-${today}`,
    chain: 'eurospin',
    title: `Eurospin · ${n.nome.replace(/^Eurospin\s*/i, '')}`,
    valid_from: today,
    valid_to: validTo,
    color: '#0A2A6B',
    source: 'partner',
    pdf_url: null,
    store_ids: [slug],
    pages: toPages(offers),
    offers_count: offers.length,
  };
}
