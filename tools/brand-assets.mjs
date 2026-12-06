import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {PALETTE} from '../dist/engine.js';
const catalog=JSON.parse(fs.readFileSync('dist/puzzles.json'));
const used=new Set(catalog.dailyPlan.entries.filter(e=>e.size===5).map(e=>e.level));
const map=catalog.boards[5].find((m,i)=>!used.has(i+1)&&m.hints.length===4&&m.bridges?.length===1);
const position=v=>`${20+(v%25%5+.5)*80},${20+(Math.floor(v%25/5)+.5)*80}`;
const grid=Array.from({length:4},(_,i)=>`<path d="M${100+i*80} 20V420M20 ${100+i*80}H420" stroke="#fff" stroke-opacity=".09"/>`).join('');
const pipes=map.hints.slice(0,2).map((p,i)=>`<polyline points="${p.map(position).join(' ')}" fill="none" stroke="${PALETTE[i].hex}" stroke-width="24" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
const bridges=map.bridges.map(b=>{const[x,y]=position(b.cell).split(',').map(Number);return`<path d="M${x-30} ${y-20}H${x+30}M${x-30} ${y+20}H${x+30}" fill="none" stroke="#adc1b4" stroke-width="3"/>`;}).join('');
const nodes=map.hints.flatMap((p,i)=>[p[0],p.at(-1)].map(v=>{const[x,y]=position(v).split(',');return`<circle cx="${x}" cy="${y}" r="20" fill="${PALETTE[i].hex}"/>`;})).join('');
const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><rect width="1200" height="630" fill="#fff"/><g transform="translate(65 175) scale(2.6)" fill="#000"><path d="M7 7h10a6 6 0 0 1 0 12H13a4 4 0 0 0 0 8" fill="none" stroke="#000" stroke-width="4" stroke-linecap="round"/><circle cx="7" cy="7" r="4"/></g><g fill="#000" font-family="Arial,sans-serif"><text x="155" y="249" font-size="104" font-weight="700" letter-spacing="-5">Pipes</text><text x="78" y="324" font-size="32">The daily connection puzzle.</text><text x="78" y="385" font-size="25" fill="#555">Connect matching colours.</text><text x="78" y="421" font-size="25" fill="#555">Fill every square.</text><text x="78" y="543" font-size="23" fill="#666">A new puzzle at midnight.</text></g><g transform="translate(704 95)"><rect width="440" height="440" rx="24" fill="#163a35"/>${grid}${pipes}${bridges}${nodes}</g></svg>`;
fs.writeFileSync('dist/social-preview.svg',svg);console.log('Vector social preview written; render PNG and touch/favicons with the local browser.');
// Optional local Playwright module path; no browser dependency ships with the game.
if(process.argv[2]){
 const {chromium}=await import(pathToFileURL(path.resolve(process.argv[2])).href),browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:1200,height:630},deviceScaleFactor:1});
  await page.setContent(`<style>html,body{margin:0;width:100%;height:100%;background:white}svg{display:block;width:100%;height:100%}</style>${svg}`);await page.screenshot({path:'dist/social-preview.png'});
  const icon=fs.readFileSync('dist/icon.svg','utf8');
  for(const[size,file]of[[32,'favicon-32.png'],[180,'apple-touch-icon.png']]){await page.setViewportSize({width:size,height:size});await page.setContent(`<style>html,body{margin:0;width:100%;height:100%;background:white}svg{display:block;width:100%;height:100%}</style>${icon}`);await page.screenshot({path:'dist/'+file});}
 }finally{await browser.close();}
 console.log('PNG social preview, favicon and touch icon written.');
}
