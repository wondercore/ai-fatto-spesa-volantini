// Seconda passata: per le catene senza PDF, apre la pagina del volantino con un browser vero (Playwright)
// e annota i PDF e i visualizzatori caricati. Poi scarica il primo PDF trovato.
import fs from 'node:fs';
import { chromium } from 'playwright';
const UA='AIFattoSpesa/1.0 (ricerca fonti volantini per app personale; 1 visita per sito)';
const rep=JSON.parse(fs.readFileSync('out/report.json'));
const slug=s=>s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const bad=/privacy|regolament|termini|cookie|accessib|informativ|condizion|bilanci|manual|scheda|richiam|statut|codice|policy|contest|allergen|etichett/i;
const VIEW=/shopfully|doveconviene|promoqui|publitas|issuu|yumpu|flipsnack|ipaper|calameo|joomag|flippingbook|heyzine|visualtag|offerista|bonial|flyer|leaflet|volantin|viewer/i;
const browser=await chromium.launch();
const ctx=await browser.newContext({userAgent:UA,locale:'it-IT',acceptDownloads:false});
for(const r of rep){
  if(r.download?.saved) continue;
  const url=r.vPage?.final||r.volantinoLinks?.find(u=>/volantin|leaflet|flyer/i.test(u))||r.homeUrl||r.site;
  const page=await ctx.newPage(); const reqs=new Set();
  page.on('request',q=>{const u=q.url(); if(/\.pdf(\?|$)/i.test(u)||(VIEW.test(u)&&/json|api|pdf|page/i.test(u)))reqs.add(u)});
  const R={url};
  try{
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000}); await page.waitForTimeout(6000);
    // se siamo sulla home, prova a seguire il link "volantino"
    let links=await page.$$eval('a[href],iframe[src]',as=>as.map(a=>a.href||a.src));
    if(!/volantin|leaflet|flyer|offert|promo/i.test(page.url())){
      const v=links.find(u=>/volantin|leaflet|flyer/i.test(u));
      if(v){await page.goto(v,{waitUntil:'domcontentloaded',timeout:30000});await page.waitForTimeout(6000);links=await page.$$eval('a[href],iframe[src]',as=>as.map(a=>a.href||a.src));}
    }
    // apri il primo volantino se la pagina è un elenco
    const first=links.find(u=>/volantin|leaflet|flyer|sfoglia/i.test(u)&&u!==page.url()&&!/#|area-riservata|login/i.test(u));
    R.listUrl=page.url(); R.links=[...new Set(links.filter(u=>VIEW.test(u)||/\.pdf/i.test(u)))].slice(0,40);
    if(first&&!links.some(u=>/\.pdf/i.test(u))){try{await page.goto(first,{waitUntil:'domcontentloaded',timeout:30000});await page.waitForTimeout(6000);
      const l2=await page.$$eval('a[href],iframe[src]',as=>as.map(a=>a.href||a.src)); R.flyerUrl=page.url(); R.links2=[...new Set(l2.filter(u=>VIEW.test(u)||/\.pdf/i.test(u)))].slice(0,40); links=links.concat(l2);}catch(e){R.err2=String(e).slice(0,200)}}
    R.title=await page.title(); R.reqs=[...reqs].slice(0,40);
    const pdfs=[...new Set(links.concat([...reqs]).filter(u=>/\.pdf/i.test(u)&&!bad.test(u)))];
    R.pdfs=pdfs.slice(0,20);
    const u=pdfs.find(u=>/volantin|flyer|leaflet|promo|offert|sfoglia/i.test(u))||pdfs[0];
    if(u){const res=await fetch(u,{headers:{'user-agent':UA}});const b=Buffer.from(await res.arrayBuffer());
      R.download={url:u,status:res.status,bytes:b.length};
      if(res.ok&&b.length<60e6&&b.subarray(0,4).toString()==='%PDF'){fs.mkdirSync('out/pdf',{recursive:true});fs.writeFileSync(`out/pdf/${slug(r.nome)}.pdf`,b);R.download.saved=true;}}
  }catch(e){R.err=String(e).slice(0,300)}
  await page.close(); r.render=R; console.log(r.nome,R.download?.saved?'PDF':'',R.flyerUrl||R.listUrl||R.err||'');
}
await browser.close();
fs.writeFileSync('out/report.json',JSON.stringify(rep,null,1));
