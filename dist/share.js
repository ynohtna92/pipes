import {perfectScore} from './engine.js';
export const SHARE_FORMATS=[{id:'compact',label:'Compact'},{id:'pairs',label:'Pipes'},{id:'score',label:'Score'}];
const EMOJI=['🟥','🟨','🟦','🟪','🟩','🟧','🩷','🩵','⬜','⬛','🔴','🔵','🟢','🟫','⚪','🟣'];
const rows=(items,width)=>Array.from({length:Math.ceil(items.length/width)},(_,r)=>items.slice(r*width,(r+1)*width).join(''));
function pairRows(pairs,bulbs){
 const items=pairs.map(text=>({text,count:2})).concat(bulbs.map(text=>({text,count:1}))),out=[];let line=[],count=0;
 for(const item of items){if(count+item.count>5){out.push(line.join('  '));line=[];count=0;}line.push(item.text);count+=item.count;}
 if(line.length)out.push(line.join('  '));return out;
}
export function buildShareResult({mode='daily',number,level,size,colours,moves,seconds=0,hints=0,url=''},format='compact'){
 const header=`Pipes ${mode==='daily'?'#'+number:'Dev '+level} · ${size}×${size}`;
 const time=`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
 const perfect=perfectScore(moves,colours,true,hints),score=`${moves}/${colours} moves${perfect?' ⭐':''}`;
 const bulbs=Array(Math.max(0,Math.floor(hints))).fill('💡');
 let body;
 if(format==='pairs'){
  const pairs=EMOJI.slice(0,colours).map(e=>`${e}━${e}`);
  body=pairRows(pairs,bulbs);
 }else if(format==='score'){
  const extra=Math.max(0,moves-colours),shown=Math.min(extra,30);
  body=rows([...Array(colours).fill('🟩'),...Array(shown).fill('🟧'),...bulbs],5);
  if(extra>shown)body.push(`+${extra-shown} extra moves`);
 }else body=rows([...EMOJI.slice(0,colours),...bulbs],5);
 return [header,...body,score,`⏱ ${time}`,...(url?[url]:[])].join('\n');
}
