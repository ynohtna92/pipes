import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {SIZES,PALETTE,adjacent,dailyPuzzle,practicePuzzle,endpoints,connected,progress,validPaths,step,cutPath,restoreCuts,sameRoutes,registerMove,perfectScore,traceCells} from './dist/engine.js';
import {countSolutions} from './generate.mjs';
const catalog=JSON.parse(fs.readFileSync(new URL('./dist/puzzles.json',import.meta.url)));
test('all 2,190 levels and all eight daily transformations fill every cell without self-touching',()=>{
 for(const size of SIZES){
  assert.equal(catalog.boards[size].length,365);
  for(let d=0;d<365*8;d++){
   const p=dailyPuzzle(catalog,new Date(Date.UTC(2026,11,1+d)),size),ends=endpoints(p.solution);
   assert(validPaths(p.solution,ends,size));assert(progress(p.solution,ends,size).won);
   assert(p.solution.length<=PALETTE.length);assert.equal(new Set(p.solution.flat()).size,size*size);
   for(const pipe of p.solution)for(let i=0;i<pipe.length;i++)for(let j=i+2;j<pipe.length;j++){
    const a=pipe[i],b=pipe[j];assert.notEqual(Math.abs(a%size-b%size)+Math.abs(Math.floor(a/size)-Math.floor(b/size)),1);
   }
  }
 }
});
test('every level has exactly one complete solution under the no-self-touch rule',()=>{
 for(const size of SIZES)for(const paths of catalog.boards[size]){const r=countSolutions(paths,size);assert(!r.aborted);assert.equal(r.count,1);}
});
test('palette has 16 distinct named colours, including visible white and outlined black',()=>{
 assert.equal(new Set(PALETTE.map(p=>p.hex)).size,16);assert(PALETTE.some(p=>p.name==='White'));assert.equal(PALETTE.find(p=>p.name==='Black').outline,'#ffffff');
 assert(catalog.boards[10].some(p=>p.length>=12));
});
test('same-colour drags stay one move, another selected-but-unmoved colour does not count',()=>{
 let score={moves:0,lastColour:null};score=registerMove(score,0);assert.equal(score.moves,1);
 score=registerMove(score,0);score=registerMove(score,1,false);score=registerMove(score,0);assert.equal(score.moves,1);
 score=registerMove(score,1);assert.equal(score.moves,2);score=registerMove(score,0);assert.equal(score.moves,3);
 assert(!perfectScore(5,5,false));assert(perfectScore(5,5,true));assert(!perfectScore(6,5,true));
});
test('all designed solutions can be drawn one colour at a time and earn perfect moves',()=>{
 for(const size of SIZES)for(const solution of catalog.boards[size]){
  const ends=endpoints(solution),paths=ends.map(()=>[]);let score={moves:0,lastColour:null};
  for(let c=0;c<solution.length;c++){
   paths[c]=[solution[c][0]];
   for(const cell of solution[c].slice(1)){assert(step(paths,ends,c,cell,size,true));score=registerMove(score,c);}
  }
  assert(progress(paths,ends,size).won);assert(perfectScore(score.moves,ends.length,true));
 }
});
test('players can double back alongside themselves and save routes outside the designed solution',()=>{
 const ends=[[0,35],[5,11],[12,17],[18,23],[24,29]],paths=[[0],[],[],[],[]];
 assert(step(paths,ends,0,1));assert(step(paths,ends,0,7));assert(step(paths,ends,0,6));
 assert.deepEqual(paths[0],[0,1,7,6]);assert(validPaths(paths,ends));
 assert(step(paths,ends,0,7));assert(step(paths,ends,0,1));assert.deepEqual(paths[0],[0,1]);
});
test('crossing cuts another pipe and retracing restores the original pipe within the gesture',()=>{
 const ends=[[0,35],[6,11]],paths=[[0,1],[6,7,8,9,10,11]],original=structuredClone(paths);
 assert(!step(paths,ends,0,7,6,false));assert(step(paths,ends,0,7,6,true));
 assert.deepEqual(paths[1],[11,10,9,8]);assert(validPaths(paths,ends));
 assert(step(paths,ends,0,1,6,true));restoreCuts(paths,original,0,ends);assert.deepEqual(paths[1],original[1]);
 assert(!step([[30],[]],[[30,35],[0,5]],0,36,6,true));
});
test('cuts retain the longer anchored side regardless of drawing direction, with stable ties',()=>{
 const pipe=[6,7,8,9,10,11],pair=[6,11];
 assert.deepEqual(cutPath(pipe,new Set([7]),pair),[11,10,9,8]);
 assert.deepEqual(cutPath(pipe,new Set([10]),pair),[6,7,8,9]);
 assert.deepEqual(cutPath(pipe.slice().reverse(),new Set([7]),pair),[11,10,9,8]);
 assert.deepEqual(cutPath(pipe,new Set([8,9]),pair),[6,7]);
 assert.deepEqual(cutPath(pipe,new Set([7,9]),pair),[11,10]);
 assert.deepEqual(cutPath([6,7,8,9],new Set([7]),pair),[6]);
 assert.deepEqual(cutPath(pipe,new Set(),pair),pipe);
});
test('selecting a zero-length endpoint is not a move; clearing a route is an edit',()=>{
 assert(sameRoutes([[],[5]],[[0],[]]));
 assert(!sameRoutes([[0,1,2],[]],[[0],[]]));
 assert(!sameRoutes([[0,1,2],[]],[[2,1,0],[]]));
});
test('pointer interpolation fills skipped cells, includes diagonal turns and never wraps rows',()=>{
 assert.deepEqual(traceCells({x:.5,y:.5},{x:4.5,y:.5},10),[1,2,3,4]);
 for(const size of SIZES){const cells=traceCells({x:.5,y:.5},{x:size-.5,y:size-.5},size);let last=0;for(const cell of cells){assert(adjacent(last,cell,size));last=cell;}assert.equal(last,size*size-1);}
 assert.deepEqual(traceCells({x:2.5,y:2.5},{x:2.5,y:2.5},6),[]);
});
test('players can move past a matching endpoint without being forced to connect',()=>{
 const ends=[[0,8],[5,11],[12,17],[18,23],[24,29]],paths=[[0,1,2],[],[],[],[]];
 assert(validPaths(paths,ends));assert(step(paths,ends,0,3));assert(validPaths(paths,ends));
 assert(step(paths,ends,0,2));assert(step(paths,ends,0,8));assert(connected(paths[0],ends[0]));
});
test('daily boards change at UTC midnight, are shared by date and size, and dev levels have separate identity',()=>{
 assert.equal(dailyPuzzle(catalog,new Date('2026-12-02T10:00:00+11:00')).key,'2026-12-01');
 for(const size of SIZES){assert.deepEqual(dailyPuzzle(catalog,new Date('2026-12-02T00:00:00Z'),size),dailyPuzzle(catalog,new Date('2026-12-02T23:59:59Z'),size));}
 assert.equal(practicePuzzle(catalog,10,3).mode,'dev');assert.notEqual(practicePuzzle(catalog,10,3).key,practicePuzzle(catalog,5,3).key);
});
test('invalid saved paths, overlaps, disconnected paths and false completion are rejected',()=>{
 const solution=catalog.boards[6][0],ends=endpoints(solution),bad=structuredClone(solution);bad[0].push(bad[1][0]);assert(!validPaths(bad,ends));
 assert(!validPaths([[99],[],[],[],[]],ends));assert(!validPaths(ends.map(()=>null),ends));
 const pairs=[[0,1],[2,3],[4,5],[6,7],[8,9]];assert(!progress(pairs,pairs,6).won);
});
