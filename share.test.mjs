import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SHARE_FORMATS,buildShareResult} from './dist/share.js';
const result={mode:'daily',number:3,size:6,colours:6,moves:6,seconds:42,hints:0,url:'https://pipes.example/'};
test('all share formats carry the correct puzzle, score, hints and URL',()=>{
 for(const {id} of SHARE_FORMATS){const text=buildShareResult(result,id);assert(text.startsWith('Pipes #3 · 6×6\n'));assert(text.includes('6/6 moves ⭐'));assert(text.includes('⏱ 0:42'));assert(!text.includes('💡'));assert(text.endsWith(result.url));assert(!/undefined|NaN/.test(text));}
});
test('pair format shows every pipe exactly once without revealing its path',()=>{
 const text=buildShareResult({...result,colours:12,moves:14,hints:2},'pairs');
 assert.equal((text.match(/━/g)||[]).length,12);assert(text.includes('14/12 moves'));assert(!text.includes('⭐'));assert.equal((text.match(/💡/gu)||[]).length,2);
});
test('score grid represents the base target and caps very long extra-move histories honestly',()=>{
 const text=buildShareResult({...result,moves:1006},'score');assert.equal((text.match(/🟩/gu)||[]).length,6);assert.equal((text.match(/🟧/gu)||[]).length,30);assert(text.includes('+970 extra moves'));assert(text.includes('1006/6 moves'));
});
test('developer results are clearly identified; missing URLs and unknown formats are handled',()=>{
 const text=buildShareResult({...result,mode:'dev',level:9,url:''},'unknown');assert(text.startsWith('Pipes Dev 9'));assert(!text.endsWith('\n'));assert(text.includes('🟥'));assert(!text.includes('day streak'));
});
test('one hint disqualifies the star even at the minimum move count in every format',()=>{
 for(const {id} of SHARE_FORMATS){const text=buildShareResult({...result,hints:1},id);assert(text.includes('6/6 moves'));assert(!text.includes('⭐'));assert.equal((text.match(/💡/gu)||[]).length,1);}
});
test('perfect, hinted, extra-move and combined examples represent their actual scores',()=>{
 for(const [moves,hints,star] of [[6,0,true],[6,1,false],[9,0,false],[9,2,false]]){
  const text=buildShareResult({...result,moves,hints});assert.equal(text.includes('⭐'),star);assert.equal((text.match(/💡/gu)||[]).length,hints);assert(text.includes(`${moves}/6 moves`));
 }
});
test('compact bulbs continue inline after the pipe squares and wrap at five emojis',()=>{
 const text=buildShareResult({...result,hints:2,moves:9});
 assert.deepEqual(text.split('\n').slice(1,3),['🟥🟨🟦🟪🟩','🟧💡💡']);
 assert.equal(text.split('\n').find(line=>line.startsWith('⏱')),'⏱ 0:42');
});
test('every format has no more than five emojis on any line, including hint overflow',()=>{
 for(const {id} of SHARE_FORMATS)for(const colours of [4,5,6,10,11,12,16])for(const hints of [0,1,2,5,7,12]){
  const text=buildShareResult({...result,colours,hints,moves:colours+2},id);
  for(const line of text.split('\n'))assert([...line.matchAll(/\p{Extended_Pictographic}/gu)].length<=5,`${id}: ${line}`);
  assert.equal((text.match(/💡/gu)||[]).length,hints);
  const lines=text.split('\n'),scoreLine=lines.findIndex(line=>line.includes(' moves'));
  assert(!lines.slice(scoreLine).join('\n').includes('💡'));
 }
});
