import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildShareResult} from './dist/share.js';
const result={mode:'daily',number:3,size:6,colours:6,moves:6,seconds:42,hints:0,url:'https://pipes.example/'};
const circles=new Set(['🔴','🟡','🔵','🟣','🟢','🟠','⚪','⚫','🟤']);
test('compact results carry the puzzle, perfect score, clock and link',()=>{
 const text=buildShareResult(result);assert(text.startsWith('Pipes #3 · 6×6\n'));assert(text.includes('6/6 moves ⭐'));assert(text.includes('🕑 0:42'));assert(!text.includes('💡'));assert(text.endsWith(result.url));assert(!/undefined|NaN/.test(text));
});
test('all twelve pipes use established circle emojis, including white and black',()=>{
 const text=buildShareResult({...result,size:10,colours:12,moves:14,seconds:34});
 assert.deepEqual(text.split('\n').slice(1,4),['🔴🟡🔵🟣🟢','🟠🔴🔵⚪⚫','🔴🔵']);assert(text.includes('14/12 moves'));assert(text.includes('🕑 0:34'));assert(!text.includes('⭐'));
});
test('hint bulbs follow circles inline, and any hint removes the star',()=>{
 const text=buildShareResult({...result,hints:2});assert.deepEqual(text.split('\n').slice(1,3),['🔴🟡🔵🟣🟢','🟠💡💡']);assert(!text.includes('⭐'));assert.equal(text.split('\n').find(line=>line.startsWith('🕑')),'🕑 0:42');
});
test('compact rows contain every pipe and hint, with at most five emojis per line',()=>{
 for(const colours of [4,5,6,10,11,12,16])for(const hints of [0,1,2,5,7,12]){
  const text=buildShareResult({...result,colours,hints,moves:colours+2}),lines=text.split('\n'),end=lines.findIndex(line=>line.includes(' moves')),body=lines.slice(1,end).join('');
  assert.equal([...body].filter(c=>circles.has(c)).length,colours);assert.equal((body.match(/💡/gu)||[]).length,hints);
  for(const c of [...body])assert(circles.has(c)||c==='💡');
  for(const line of lines)assert([...line.matchAll(/\p{Extended_Pictographic}/gu)].length<=5);
 }
});
test('perfect, hinted and extra-move outcomes share the correct star rule',()=>{
 for(const [moves,hints,star] of [[6,0,true],[6,1,false],[9,0,false],[9,2,false]]){const text=buildShareResult({...result,moves,hints});assert.equal(text.includes('⭐'),star);assert.equal((text.match(/💡/gu)||[]).length,hints);assert(text.includes(`${moves}/6 moves`));}
});
test('developer results remain identified without a URL or extra format choices',()=>{
 const text=buildShareResult({...result,mode:'dev',level:9,url:''});assert(text.startsWith('Pipes Dev 9'));assert(!text.endsWith('\n'));assert(text.includes('🔴'));assert(!text.includes('day streak'));
});
