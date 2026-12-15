// Browser condiviso (Playwright) per i siti che mostrano volantini o offerte solo dopo aver eseguito JavaScript.
// Ci presentiamo con lo stesso user agent onesto degli altri connettori; una pagina alla volta, con pause.
import { chromium, type Browser, type Page } from 'playwright';
import { USER_AGENT } from './common.ts';

let browser: Browser | null = null;

export async function openPage(url: string, waitMs = 6000): Promise<Page> {
  browser ??= await chromium.launch();
  const ctx = await browser.newContext({ userAgent: USER_AGENT, locale: 'it-IT', acceptDownloads: true });
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(waitMs);
  return page;
}

export async function closeBrowser() {
  await browser?.close();
  browser = null;
}

/** "dal 10/12 al 26/12" (anche con l'anno) → date ISO; l'anno si deduce da oggi. */
export function rangeFromText(text: string, today: string): { from: string; to: string } | null {
  const m = text.match(/dal\s+(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?\s+al\s+(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?/i);
  if (!m) return null;
  const y = Number(today.slice(0, 4));
  const iso = (d: string, mo: string, yy?: string) => {
    let year = yy ? (yy.length === 2 ? 2000 + Number(yy) : Number(yy)) : y;
    // a gennaio un volantino "dal 28/12" è dell'anno prima; a dicembre "al 06/01" è dell'anno dopo
    if (!yy && Number(mo) === 12 && today.slice(5, 7) === '01') year = y - 1;
    if (!yy && Number(mo) === 1 && today.slice(5, 7) === '12') year = y + 1;
    return `${year}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
  };
  return { from: iso(m[1], m[2], m[3]), to: iso(m[4], m[5], m[6]) };
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
