import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {noSelfTouch} from './dist/engine.js';
const N=6, total=N*N;
const adj=Array.from({length:total},(_,v)=>[v-N,v+N,v-1,v+1].filter(w=>w>=0&&w<total&&Math.abs(w%N-v%N)+Math.abs((w/N|0)-(v/N|0))===1));
let seed=843612; const rand=()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296};
export function countSolutions(paths,limit=200000){
 const board=new Int8Array(total).fill(-1),ends=paths.map(p=>[p[0],p.at(-1)]); ends.forEach((p,c)=>p.forEach(v=>board[v]=c));
 let count=0,nodes=0,aborted=false;
 function search(done){
  if(++nodes>limit){aborted=true;return;} if(count>=2||aborted)return;
  if(done===31){if(!board.includes(-1))count++;return;}
  let best=-1,choices=100;
  for(let c=0;c<5;c++)if(!(done>>c&1)){
   const [a,b]=ends[c],n=adj[a].filter(v=>board[v]===-1||v===b).length;
   if(!n)return; if(n<choices){best=c;choices=n;}
  }
  const c=best,[a,b]=ends[c];
  function walk(v){
   if(++nodes>limit){aborted=true;return;} if(count>=2||aborted)return;
   for(const w of adj[v]){
    if(w===b){search(done|1<<c);continue;} if(board[w]!==-1)continue;
    if(adj[v].includes(b)||adj[w].some(x=>board[x]===c&&x!==v&&x!==b))continue;
    board[w]=c;
    // Every unused cell must still have at least two available neighbours.
    let ok=true;
    for(let x=0;x<total&&ok;x++)if(board[x]===-1){
     let degree=0; for(const y of adj[x])if(board[y]===-1||y===w||ends.some(([s,t],k)=>!(done>>k&1)&&(k!==c?y===s||y===t:y===b)))degree++;
     if(degree<2)ok=false;
    }
    if(ok){
     // Each unfinished pair must remain connected through unused cells.
     for(let k=0;k<5&&ok;k++)if(!(done>>k&1)){
      const start=k===c?w:ends[k][0],target=ends[k][1],seen=new Set([start]),q=[start];
      for(let i=0;i<q.length&&!seen.has(target);i++)for(const y of adj[q[i]])if(!seen.has(y)&&(board[y]===-1||y===target)){seen.add(y);q.push(y);}
      if(!seen.has(target))ok=false;
     }
    }
    if(ok)walk(w); board[w]=-1;
   }
  }
  walk(a);
 }
 search(0);return {count,nodes,aborted};
}
export function generateCatalog(){
let snake=Array.from({length:total},(_,i)=>{const r=i/N|0;return r*N+(r%2?N-1-i%N:i%N)});
const puzzles=[],keys=new Set();let tries=0;
while(puzzles.length<365&&tries++<300000){
 for(let j=0;j<80;j++){
  if(rand()<.5)snake.reverse();const opts=adj[snake[0]].filter(v=>v!==snake[1]);const w=opts[rand()*opts.length|0],i=snake.indexOf(w);
  snake=[...snake.slice(0,i).reverse(),...snake.slice(i)];
 }
 // Find a complete cover using only induced paths: no nonconsecutive
 // cells of a colour may share an edge. Choose cuts before accepting a board.
 const memo=new Map();
 function partitions(start,left){
  if(!left)return start===total?[[]]:[];
  const key=start+':'+left;if(memo.has(key))return memo.get(key);
  const options=[];
  for(let end=start+3;end<=total-3*(left-1);end++){
   if(!noSelfTouch(snake.slice(start,end)))break;
   for(const tail of partitions(end,left-1))options.push([end,...tail]);
  }
  memo.set(key,options);return options;
 }
 const options=partitions(0,5);if(!options.length)continue;
 const cuts=[0,...options[rand()*options.length|0]];
 const paths=Array.from({length:5},(_,i)=>snake.slice(cuts[i],cuts[i+1]));
 if(paths.some(p=>adj[p[0]].includes(p.at(-1))))continue;
 const key=paths.map(p=>[p[0],p.at(-1)].sort((a,b)=>a-b).join(',')).sort().join(';');if(keys.has(key))continue;
 const result=countSolutions(paths,100000);if(result.count!==1||result.aborted)continue;
 keys.add(key);puzzles.push(paths);if(puzzles.length%20===0)console.log(`${puzzles.length} unique puzzles (${tries} candidates)`);
}
if(puzzles.length!==365)throw Error(`Only generated ${puzzles.length} puzzles; catalog not replaced.`);
fs.writeFileSync(new URL('./dist/puzzles.json',import.meta.url),JSON.stringify(puzzles));
console.log(`Saved ${puzzles.length} verified puzzles`);
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url)generateCatalog();
