// Connettore Eurospin.
// Fonte: la pagina pubblica "Prodotti" di eurospin.com filtrata sulle offerte, che carica i dati da un JSON
// pubblico (nessun login). Il robots.txt di eurospin.com vieta solo /leaflet/, /area-riservata/, /search-results/:
// questo indirizzo è consentito. Sono le offerte nazionali (valide in tutti i punti vendita).
import { euroToNumber, getText, itDateToIso, sleep, todayRome, toPages, type FlyerOffer, type VolantinoRow } from './common.ts';

const LIST =
  'https://www.eurospin.com/content/eurospin/it/it/home/products/jcr:content/root/container/productlisting.model.json';
const TYPES = ['offerta', 'family', 'limitati', 'ribassati'];
const PAGE_SIZE = 48;
const MAX_PAGES = 20; // limite di sicurezza: ~960 prodotti

interface EurospinItem {
  code: string;
  name: string;
  brand: string | null;
  weight: string | null;
  imageUrl: string | null;
  visiblePrice: string | null;
  visibleOriginalPrice: string | null;
  visiblePriceToKg: string | null;
  visiblePriceToLt: string | null;
  promotionType: string | null;
  promotionEndDate: string | null;
  hasPrice: boolean;
}
interface EurospinPage { totalPages: number; items: EurospinItem[] }

export async function scrapeEurospin(): Promise<VolantinoRow> {
  const items: EurospinItem[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const qs = new URLSearchParams({ q: '', page: String(page), size: String(PAGE_SIZE) });
    for (const t of TYPES) qs.append('by_typeOffer', t);
    const data = JSON.parse(await getText(`${LIST}?${qs}`)) as EurospinPage;
    items.push(...(data.items ?? []));
    if (page >= (data.totalPages ?? 1)) break;
    await sleep(1500); // con calma: una richiesta ogni 1,5 secondi
  }

  const today = todayRome();
  const seen = new Set<string>();
  const offers: Omit<FlyerOffer, 'bbox'>[] = [];
  const ends = new Map<string, number>();
  for (const it of items) {
    if (!it.hasPrice || seen.has(it.code)) continue;
    const price = euroToNumber(it.visiblePrice);
    if (price === undefined) continue;
    const end = itDateToIso(it.promotionEndDate);
    if (end && end < today) continue;
    if (end) ends.set(end, (ends.get(end) ?? 0) + 1);
    seen.add(it.code);
    const old = euroToNumber(it.visibleOriginalPrice);
    offers.push({
      id: `eurospin-${it.code}`,
      productKey: '',
      emoji: '',
      title: it.name,
      brand: it.brand ?? undefined,
      size: it.weight ?? undefined,
      price,
      oldPrice: old && old > price ? old : undefined,
      pricePerUnit: it.visiblePriceToKg ?? it.visiblePriceToLt ?? undefined,
      cardOnly: it.promotionType === 'family', // "Prezzo Family" = con l'app Eurospin Family
      imageUrl: it.imageUrl ?? undefined,
      validTo: end,
    });
  }

  // Scadenza del "volantino": quella della maggior parte delle offerte (ogni offerta tiene la sua in validTo).
  // Il job gira ogni giorno, quindi le offerte che durano di più restano comunque nel file del giorno dopo.
  const validTo = [...ends.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? today;

  return {
    id: `eurospin-nazionale-${today}`,
    chain: 'eurospin',
    title: 'Offerte Eurospin',
    valid_from: today,
    valid_to: validTo,
    color: '#0A2A6B',
    source: 'partner',
    pdf_url: null,
    store_ids: [],
    pages: toPages(offers),
    offers_count: offers.length,
  };
}
