// Ultimo giro: apre la pagina del volantino di ogni catena, annota tutte le richieste non statiche,
// prova i pulsanti "Scarica / PDF / Download" (download intercettato) e salva il primo PDF del volantino.
import fs from 'node:fs';
import { chromium } from 'playwright';
const UA='AIFattoSpesa/1.0 (ricerca fonti volantini per app personale; poche visite per sito)';
const starts=JSON.parse(fs.readFileSync('partenze3.json'));
const slug=s=>s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const bad=/privacy|regolament|termini|cookie|accessib|informativ|condizion|bilanci|manual|richiam|statut|codice|policy|contest|allergen|franchising|profile|strategia|garanzia|prenotazion|concorso|curricul|prontuario|modello|WApolicy|Informativa/i;
const STATIC=/\.(css|woff2?|ttf|svg|png|gif|ico)(\?|$)|google|facebook|doubleclick|analytics|gtm|hotjar|onetrust|cookiebot|iubenda|usercentrics|clarity|tiktok|outbrain|criteo|sentry|acsbapp|acswapp|gigya|recaptcha|cloudflare|tawk|vivocha|woosmap|pinterest|linkedin|bing|yahoo|adnxs|teads|taboola|cdn-cgi/i;
fs.mkdirSync('out/pdf',{recursive:true});
const browser=await chromium.launch();
const ctx=await browser.newContext({userAgent:UA,locale:'it-IT',acceptDownloads:true,viewport:{width:1280,height:900}});
const rep=[];
for(const [nome,start] of starts){
  const R={nome,start}; const reqs=new Map();
  const page=await ctx.newPage();
  page.on('response',async q=>{const u=q.url(); if(STATIC.test(u))return; const ct=q.headers()['content-type']||''; if(/javascript|text\/css|font/.test(ct))return;
    reqs.set(u.split('?')[0].slice(0,220),ct.split(';')[0]+' '+q.status()+' '+(q.headers()['content-length']||''))});
  try{
    await page.goto(start,{waitUntil:'domcontentloaded',timeout:40000}); await page.waitForTimeout(7000);
    R.final=page.url(); R.title=await page.title();
    R.frames=page.frames().map(f=>f.url().split('?')[0]).filter(u=>u&&u!=='about:blank').slice(0,10);
    const links=[];
    for(const f of page.frames()){try{links.push(...await f.$$eval('a[href]',as=>as.map(a=>a.href)))}catch{}}
    R.pdfLinks=[...new Set(links.filter(u=>/\.pdf|download|scarica/i.test(u)).map(u=>u.split('?')[0]))].slice(0,20);
    R.text=(await page.evaluate(()=>document.body?.innerText||'')).replace(/\s+/g,' ').slice(0,700);
    // pulsanti "scarica"
    const dl=[];
    for(const f of page.frames()){
      const els=await f.$$('a,button,[role=button]'); 
      for(const e of els.slice(0,800)){let t='';try{t=((await e.innerText())||(await e.getAttribute('aria-label'))||(await e.getAttribute('title'))||'').trim()}catch{}
        if(/^(scarica|download|pdf)|scarica (il )?(volantino|pdf)|download pdf/i.test(t)&&dl.length<2){
          try{const [d]=await Promise.all([page.waitForEvent('download',{timeout:15000}),e.click({timeout:5000})]);
            const p=`out/pdf/${slug(nome)}-click.pdf`; await d.saveAs(p); dl.push({t,url:d.url().split('?')[0],bytes:fs.statSync(p).size});}catch(err){dl.push({t,err:String(err).slice(0,120)})}}}
    }
    R.clicks=dl;
  }catch(e){R.err=String(e).slice(0,200)}
  R.reqs=[...reqs.entries()].map(([u,i])=>u+' | '+i).slice(0,70);
  const pdfs=[...new Set([...(R.pdfLinks||[]),...reqs.keys()].filter(u=>/\.pdf/i.test(u)&&!bad.test(u)))];
  R.pdfs=pdfs;
  if(!R.clicks?.some(c=>c.bytes)){
    const u=pdfs[0];
    if(u){try{const res=await fetch(u,{headers:{'user-agent':UA}});const b=Buffer.from(await res.arrayBuffer());
      R.download={url:u,status:res.status,bytes:b.length};
      if(res.ok&&b.length<80e6&&b.subarray(0,4).toString()==='%PDF'){fs.writeFileSync(`out/pdf/${slug(nome)}.pdf`,b);R.download.saved=true;}}catch(e){R.download={url:u,err:String(e)}}}
  }
  await page.close(); rep.push(R); console.log(nome,R.final||R.err);
}
await browser.close();
fs.writeFileSync('out/report3.json',JSON.stringify(rep,null,1));
console.log('===REPORT===');console.log(JSON.stringify(rep));console.log('===FINE===');
for(const f of fs.readdirSync('out/pdf'))console.log('FILE',f,fs.statSync('out/pdf/'+f).size);
