import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {adjacent,dailyPuzzle,endpoints,connected,progress,validPaths,step} from './dist/engine.js';
import {countSolutions} from './generate.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('./dist/puzzles.json',import.meta.url)));
test('365 catalog puzzles and all 8 transformations cover the board with valid paths',()=>{
 assert.equal(catalog.length,365);
 for(let d=0;d<365*8;d++){
  const date=new Date(Date.UTC(2026,11,1+d)),p=dailyPuzzle(catalog,date),ends=endpoints(p.solution);
  assert(validPaths(p.solution,ends));assert(progress(p.solution,ends).won);
  assert.equal(new Set(p.solution.flat()).size,36);
  for(const pipe of p.solution)for(let i=0;i<pipe.length;i++)for(let j=i+2;j<pipe.length;j++){
   const a=pipe[i],b=pipe[j];
   assert.notEqual(Math.abs(a%6-b%6)+Math.abs(Math.floor(a/6)-Math.floor(b/6)),1,'Nonconsecutive cells of a pipe share an edge');
  }
 }
});
test('every new puzzle has exactly one complete solution under the no-self-touch rule',()=>{
 for(const paths of catalog){const result=countSolutions(paths);assert.equal(result.aborted,false);assert.equal(result.count,1);}
});
test('a pipe cannot double back alongside itself, but ordinary bends and backtracking work',()=>{
 const ends=[[0,35],[5,11],[12,17],[18,23],[24,29]],paths=[[0],[],[],[],[]];
 assert(step(paths,ends,0,1));assert(step(paths,ends,0,7));
 assert(!step(paths,ends,0,6),'A U-turn would place cell 6 beside the earlier cell 0');
 assert.deepEqual(paths[0],[0,1,7]);
 assert(step(paths,ends,0,1));assert.deepEqual(paths[0],[0,1]);
 assert(!validPaths([[0,1,7,6],[],[],[],[]],ends));
});
test('approaching the matching endpoint cannot leave it touching an earlier pipe segment',()=>{
 const ends=[[0,8],[5,11],[12,17],[18,23],[24,29]],paths=[[0,1,2],[],[],[],[]];
 assert(validPaths(paths,ends));
 assert(!step(paths,ends,0,3)); // 2 would remain beside target 8 without joining it.
 assert(step(paths,ends,0,8));assert(connected(paths[0],ends[0]));
 assert(!validPaths([[0,1,2,3],[],[],[],[]],ends));
});
test('daily puzzle changes at UTC midnight and is shared across time zones',()=>{
 assert.equal(dailyPuzzle(catalog,new Date('2026-12-02T10:00:00+11:00')).key,'2026-12-01');
 assert.deepEqual(dailyPuzzle(catalog,new Date('2026-12-02T00:00:00Z')),dailyPuzzle(catalog,new Date('2026-12-02T23:59:59Z')));
 assert.notDeepEqual(dailyPuzzle(catalog,new Date('2026-12-01')),dailyPuzzle(catalog,new Date('2026-12-02')));
});
test('drawing rejects diagonal moves, crossings and other endpoints; backtracking trims a path',()=>{
 const ends=[[0,5],[6,11],[12,17],[18,23],[24,29]],paths=[[0],[],[],[],[]];
 assert(!step(paths,ends,0,7));assert(!step(paths,ends,0,6));
 assert(step(paths,ends,0,1));assert(step(paths,ends,0,2));assert(step(paths,ends,0,1));assert.deepEqual(paths[0],[0,1]);
 paths[1]=[6,7];assert(!step(paths,ends,0,7));assert(validPaths(paths,ends));
});
test('all pairs connected without full coverage is not a win',()=>{
 const ends=[[0,1],[2,3],[4,5],[6,7],[8,9]];assert(!progress(ends,ends).won);assert(connected([0,1],ends[0]));
});
test('saved state validation rejects overlaps, invalid cells and broken or unanchored paths',()=>{
 const ends=endpoints(catalog[0]);const bad=structuredClone(catalog[0]);bad[0].push(bad[1][0]);assert(!validPaths(bad,ends));
 assert(!validPaths([[99],[],[],[],[]],ends));assert(!validPaths([null,[],[],[],[]],ends));
 const broken=structuredClone(catalog[0]);broken[0]=[ends[0][0],ends[0][1]];if(!adjacent(...ends[0]))assert(!validPaths(broken,ends));
});
