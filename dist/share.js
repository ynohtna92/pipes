import {perfectScore} from './engine.js';
export const SHARE_FORMATS=[{id:'compact',label:'Compact'},{id:'pairs',label:'Pipes'},{id:'score',label:'Score'}];
const EMOJI=['🟥','🟨','🟦','🟪','🟩','🟧','🩷','🩵','⬜','⬛','🔴','🔵','🟢','🟫','⚪','🟣'];
const rows=(items,width)=>Array.from({length:Math.ceil(items.length/width)},(_,r)=>items.slice(r*width,(r+1)*width).join(''));
export function buildShareResult({mode='daily',number,level,size,colours,moves,seconds=0,hints=0,url=''},format='compact'){
 const header=`Pipes ${mode==='daily'?'#'+number:'Dev '+level} · ${size}×${size}`;
 const time=`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
 const perfect=perfectScore(moves,colours,true,hints),score=`${moves}/${colours} moves${perfect?' ⭐':''}`;
 let body;
 if(format==='pairs'){
  const pairs=EMOJI.slice(0,colours).map(e=>`${e}━${e}`);
  body=Array.from({length:Math.ceil(pairs.length/2)},(_,r)=>pairs.slice(r*2,(r+1)*2).join('  '));
 }else if(format==='score'){
  const extra=Math.max(0,moves-colours),shown=Math.min(extra,30);
  body=rows(Array(colours).fill('🟩'),6).concat(rows(Array(shown).fill('🟧'),6));
  if(extra>shown)body.push(`+${extra-shown} extra moves`);
 }else body=rows(EMOJI.slice(0,colours),6);
 const bulbs='💡'.repeat(Math.max(0,Math.floor(hints)));
 return [header,...body,score,`⏱ ${time}${bulbs?' · '+bulbs:''}`,...(url?[url]:[])].join('\n');
}
