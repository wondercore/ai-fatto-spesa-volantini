// Scoperta: negozi di Roma (Eurospin, Carrefour, Coop) e come trovare il PDF (Carrefour, Coop, Aldi, Iper).
import { chromium } from 'playwright';
const UA='AIFattoSpesa/1.0 (ricerca fonti volantini per app personale; poche visite per sito)';
const out={};
const get=async u=>(await fetch(u,{headers:{'user-agent':UA}})).text();
// Eurospin: negozi di Roma dalla sitemap + titolo della pagina
try{
  const sm=await get('https://flyer.eurospin.com/it-it/sitemap.xml');
  const urls=[...sm.matchAll(/https:\/\/flyer\.eurospin\.com\/it-it\/punti-vendita\/(roma[^/]*)\/promozioni\/(settimana[^<\s]*)/g)];
  out.eurospin=[];
  for(const m of urls.slice(0,40)){const h=await get(m[0]);out.eurospin.push([m[1],(h.match(/<title>([^<]*)/)||[])[1]]);await new Promise(r=>setTimeout(r,800));}
}catch(e){out.eurospinErr=String(e)}
// Coop Etruria: store locator
try{const j=JSON.parse(await get('https://coopetruria.coop.it/api/store-locator'));
  const arr=Array.isArray(j)?j:(j.stores||j.data||j.items||Object.values(j)[0]);
  out.coopKeys=Object.keys(arr[0]||{}); out.coopRoma=arr.filter(s=>/roma/i.test(JSON.stringify(s))).slice(0,30).map(s=>JSON.stringify(s).slice(0,400));
}catch(e){out.coopErr=String(e)}
const browser=await chromium.launch();
const ctx=await browser.newContext({userAgent:UA,locale:'it-IT',acceptDownloads:true,geolocation:{latitude:41.9335,longitude:12.5905},permissions:['geolocation']});
async function visit(name,url,fn){const page=await ctx.newPage();const reqs=[];page.on('request',q=>reqs.push(q.url()));
  try{await page.goto(url,{waitUntil:'domcontentloaded',timeout:40000});await page.waitForTimeout(7000);out[name]=await fn(page,reqs);}catch(e){out[name+'Err']=String(e).slice(0,200)}await page.close();}
const links=p=>p.$$eval('a[href]',as=>as.map(a=>a.href+' | '+a.textContent.trim().slice(0,60)));
await visit('carrefourList','https://www.carrefour.it/volantino',async(p)=>(await links(p)).filter(l=>/\/volantino\//.test(l)).slice(0,60));
await visit('carrefourRoma','https://www.carrefour.it/volantino/roma',async(p)=>({url:p.url(),l:(await links(p)).filter(l=>/\/volantino\//.test(l)).slice(0,60)}));
await visit('carrefourStore','https://www.carrefour.it/volantino/supermercato-carrefour-market-senago-via-risorgimento-51/3583',async(p,reqs)=>{
  const btn=p.getByText(/scarica il pdf/i).first(); let dl=null;
  try{const [d]=await Promise.all([p.waitForEvent('download',{timeout:20000}),btn.click()]);dl=d.url();}catch(e){dl=String(e).slice(0,100)}
  const html=await p.content();
  return {dl,attrs:[...new Set((html.match(/[^"'\s]*(dwnpdf|geteditions|youroperator)[^"'\s]*/g)||[]))].slice(0,20),reqs:reqs.filter(u=>/youroperator/.test(u)).slice(0,20)}});
await visit('coopStore','https://coopetruria.coop.it/negozi/viterbodelellis-viterbo/volantino-viterbodelellis-311',async(p,reqs)=>{
  const html=await p.content();
  return {aem:[...new Set(reqs.filter(u=>/adobeaemcloud|\.pdf/.test(u)))].slice(0,20),inHtml:[...new Set(html.match(/[^"'\s]*(content\/dam|\.pdf)[^"'\s]*/g)||[])].slice(0,20),btn:await p.$$eval('a,button',as=>as.filter(a=>/scarica/i.test(a.textContent)).map(a=>a.outerHTML.slice(0,300)))}});
await visit('aldi','https://www.aldi.it/volantino-online',async(p)=>{const l=(await links(p)).filter(x=>/volantino\.aldi\.it/.test(x));const res={l};
  const first=l[0]?.split(' | ')[0]; if(first){const q=await ctx.newPage(); const rq=[];q.on('request',r=>rq.push(r.url()));await q.goto(first,{waitUntil:'domcontentloaded'});await q.waitForTimeout(6000);
   res.pdf=[...new Set((await q.$$eval('a[href]',as=>as.map(a=>a.href))).concat(rq).filter(u=>/\.pdf|data\.json|publitas/.test(u)))].slice(0,20); res.title=await q.title(); await q.close();}
  return res;});
await visit('iper','https://volantini.iper.it/',async(p)=>(await links(p)).filter(x=>/promozioni/.test(x)).slice(0,10));
await browser.close();
console.log('===REPORT===');console.log(JSON.stringify(out));console.log('===FINE===');
