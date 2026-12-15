// Sonda: per ogni catena legge robots.txt e la home, cerca le pagine del volantino e i PDF. Nessun finto browser.
import fs from 'node:fs';
const UA='AIFattoSpesa/1.0 (ricerca fonti volantini per app personale; 1 visita per sito)';
const catene=JSON.parse(fs.readFileSync(new URL('./catene.json',import.meta.url)));
const out=[];
async function get(u,ms=20000){const c=new AbortController();const t=setTimeout(()=>c.abort(),ms);
 try{const r=await fetch(u,{headers:{'user-agent':UA,'accept-language':'it-IT'},signal:c.signal,redirect:'follow'});const ct=r.headers.get('content-type')||'';
  const body=/pdf|image|octet/.test(ct)?'':await r.text();return {status:r.status,url:r.url,ct,body};}
 catch(e){return {status:0,err:String(e.cause?.code||e.name||e)}} finally{clearTimeout(t)}}
function links(html,base){const s=new Set();for(const m of html.matchAll(/(?:href|src|data-href|data-url)\s*=\s*["']([^"'#]+)["']/gi)){try{s.add(new URL(m[1].replace(/&amp;/g,'&'),base).href)}catch{}}
 for(const m of html.matchAll(/https?:\\?\/\\?\/[^"'\s<>)]+\.pdf/gi))s.add(m[0].replace(/\\\//g,'/'));return [...s]}
for(const [nome,site] of catene){
 const r={nome,site};
 const rb=await get(site+'/robots.txt');r.robotsStatus=rb.status;r.robots=(rb.body||'').slice(0,3000);
 const h=await get(site);r.homeStatus=h.status;r.homeUrl=h.url;r.homeErr=h.err;r.homeLen=h.body?.length;
 const L=h.body?links(h.body,h.url):[];
 r.volantinoLinks=L.filter(u=>/volantin|leaflet|flyer|sfoglia|promozion|offert/i.test(u)).slice(0,40);
 r.pdf=L.filter(u=>/\.pdf/i.test(u)).slice(0,20);
 r.partner=[...new Set(((h.body||'').match(/shopfully|doveconviene|promoqui|volantinofacile|tiendeo|publitas|issuu|yumpu|flipsnack|ipaper|calameo|joomag|flippingbook|visualtag|offerista|marktguru|kaufda|bonial/gi)||[]).map(x=>x.toLowerCase()))];
 // seconda pagina: il primo link "volantin"
 const v=r.volantinoLinks.find(u=>/volantin|leaflet|flyer/i.test(u));
 if(v){const p=await get(v);r.vPage={url:v,status:p.status,final:p.url,len:p.body?.length};
  if(p.body){const L2=links(p.body,p.url);r.vPage.pdf=L2.filter(u=>/\.pdf/i.test(u)).slice(0,20);
   r.vPage.links=L2.filter(u=>/volantin|leaflet|flyer|sfoglia|viewer|pdf/i.test(u)).slice(0,40);
   r.vPage.partner=[...new Set((p.body.match(/shopfully|doveconviene|promoqui|volantinofacile|tiendeo|publitas|issuu|yumpu|flipsnack|ipaper|calameo|joomag|flippingbook|visualtag|offerista|marktguru|bonial/gi)||[]).map(x=>x.toLowerCase()))];
   r.vPage.jsonHints=[...new Set((p.body.match(/["'](\/[^"']*(?:api|json|flyer|leaflet|volantin)[^"']*)["']/gi)||[]).slice(0,30))];}}
 out.push(r);console.log(nome,r.robotsStatus,r.homeStatus,r.homeErr||'',r.volantinoLinks.length,r.pdf.length,v||'');
}
fs.mkdirSync('out',{recursive:true});fs.writeFileSync('out/report.json',JSON.stringify(out,null,1));

// Scarica un PDF di prova per catena (il primo che sembra un volantino), max 60 MB.
const slug=s=>s.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
for(const r of out){
 const cand=[...(r.vPage?.pdf||[]),...r.pdf].filter(u=>!/privacy|regolament|termini|cookie|accessib|informativ|condizion|bilanci|manual|scheda|richiam|statut|codice|policy|contest/i.test(u));
 const u=cand.find(u=>/volantin|flyer|leaflet|promo|offert/i.test(u))||cand[0];
 if(!u)continue;
 try{const res=await fetch(u,{headers:{'user-agent':UA}});const b=Buffer.from(await res.arrayBuffer());
  r.download={url:u,status:res.status,bytes:b.length,ct:res.headers.get('content-type')};
  if(res.ok&&b.length<60e6&&b.subarray(0,4).toString()==='%PDF'){fs.mkdirSync('out/pdf',{recursive:true});fs.writeFileSync(`out/pdf/${slug(r.nome)}.pdf`,b);r.download.saved=true}}
 catch(e){r.download={url:u,err:String(e)}}
}
fs.writeFileSync('out/report.json',JSON.stringify(out,null,1));
