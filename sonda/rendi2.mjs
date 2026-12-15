// Terza passata: per ogni catena apre la pagina dei volantini, segue fino a 5 link "volantino/sfoglia",
// annota TUTTI i link e le richieste interessanti, scarica il PDF che sembra il volantino corrente.
import fs from 'node:fs';
import { chromium } from 'playwright';
const UA='AIFattoSpesa/1.0 (ricerca fonti volantini per app personale; poche visite per sito)';
const starts=JSON.parse(fs.readFileSync('partenze.json'));
const slug=s=>s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const bad=/privacy|regolament|termini|cookie|accessib|informativ|condizion|bilanci|manual|scheda|richiam|statut|codice|policy|contest|allergen|etichett|franchising|profile|strategia|garanzia|menu|prenotazion|carta|concorso|listino|curricul|lavora/i;
const good=/volantin|flyer|leaflet|promo|offert|sfoglia|catalog|vg_|\bv\d/i;
const VIEW=/publitas|issuu|yumpu|flipsnack|ipaper|calameo|joomag|flippingbook|heyzine|shopfully|doveconviene|promoqui|visualtag|offerista|bonial|cdn-website/i;
const browser=await chromium.launch();
const ctx=await browser.newContext({userAgent:UA,locale:'it-IT'});
const rep=[];
for(const [nome,start] of starts){
  const R={nome,start,pages:[]}; const reqs=new Set(); const seen=new Set(); const queue=[start];
  const page=await ctx.newPage();
  page.on('request',q=>{const u=q.url(); if(/\.pdf(\?|$)/i.test(u)||VIEW.test(u)||(/json|api|graphql/i.test(u)&&!/analytics|google|facebook|cookie|onetrust|iubenda|hotjar|clarity|tiktok/i.test(u)))reqs.add(u.split('?')[0].slice(0,250))});
  const start_host=new URL(start).hostname.replace(/^www\./,'');
  while(queue.length&&R.pages.length<6){
    const u=queue.shift(); if(seen.has(u))continue; seen.add(u);
    try{
      const resp=await page.goto(u,{waitUntil:'domcontentloaded',timeout:30000}); await page.waitForTimeout(5000);
      const links=await page.$$eval('a[href],iframe[src],embed[src],object[data]',as=>as.map(a=>({h:a.href||a.src||a.data,t:(a.textContent||a.title||'').trim().slice(0,60)})));
      const text=(await page.evaluate(()=>document.body?.innerText||'')).replace(/\s+/g,' ');
      const P={url:u,final:page.url(),status:resp?.status(),title:await page.title(),dates:[...new Set(text.match(/\b(?:dal|fino al|al|valid[oa] dal)\s+\d{1,2}[\/.]\d{1,2}(?:[\/.]\d{2,4})?/gi)||[])].slice(0,8),
        links:links.map(l=>({h:l.h.split('?')[0],t:l.t})).filter(l=>good.test(l.h)||VIEW.test(l.h)||/\.pdf/i.test(l.h)).slice(0,60)};
      R.pages.push(P);
      for(const l of links){ try{const h=new URL(l.h); if(/#|login|account|area-riservata|privacy|cookie/i.test(l.h))continue;
        if((h.hostname.replace(/^www\./,'').endsWith(start_host)||/volantin|flyer/.test(h.hostname))&&/volantin|flyer|leaflet|sfoglia|viewer/i.test(l.h+l.t)&&!/\.pdf/i.test(l.h)&&!seen.has(l.h))queue.push(l.h);}catch{} }
    }catch(e){R.pages.push({url:u,err:String(e).slice(0,200)})}
  }
  R.reqs=[...reqs].slice(0,80);
  const pdfs=[...new Set(R.pages.flatMap(p=>(p.links||[]).map(l=>l.h)).concat(R.reqs).filter(u=>/\.pdf/i.test(u)&&!bad.test(u)))];
  R.pdfs=pdfs.slice(0,30);
  const u=pdfs.find(u=>good.test(u))||null;
  if(u){try{const res=await fetch(u,{headers:{'user-agent':UA}});const b=Buffer.from(await res.arrayBuffer());
    R.download={url:u,status:res.status,bytes:b.length};
    if(res.ok&&b.length<80e6&&b.subarray(0,4).toString()==='%PDF'){fs.mkdirSync('out/pdf',{recursive:true});fs.writeFileSync(`out/pdf/${slug(nome)}.pdf`,b);R.download.saved=true;}}catch(e){R.download={url:u,err:String(e)}}}
  await page.close(); rep.push(R); console.log(nome,R.download?.saved?'PDF':'-',R.pages.length,R.pdfs.length,R.reqs.length);
}
await browser.close();
fs.mkdirSync('out',{recursive:true});fs.writeFileSync('out/report2.json',JSON.stringify(rep,null,1));
console.log('===REPORT===');console.log(JSON.stringify(rep));console.log('===FINE===');
