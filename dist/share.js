import {perfectScore} from './engine.js';
// Unicode has fewer circle colours than our palette; reuse the closest colour
// rather than introducing newer hearts or unsupported square characters.
const EMOJI=['🔴','🟡','🔵','🟣','🟢','🟠','🔴','🔵','⚪','⚫','🔴','🔵','🟢','🟤','⚪','🟣'];
const rows=(items,width)=>Array.from({length:Math.ceil(items.length/width)},(_,r)=>items.slice(r*width,(r+1)*width).join(''));
export function buildShareResult({mode='daily',number,level,colours,moves,seconds=0,hints=0}){
 const perfect=perfectScore(moves,colours,true,hints);
 const header=`Pipes Puzzle ${mode==='daily'?'#'+number:'Dev #'+level} ${moves}/${colours}${perfect?' ⭐':''}`;
 const time=`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
 const bulbs=Array(Math.max(0,Math.floor(hints))).fill('💡');
 const body=rows([...EMOJI.slice(0,colours),...bulbs],5);
 return [header,...body,`🕑 ${time}`].join('\n');
}
