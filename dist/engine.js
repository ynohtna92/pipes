export const SIZES=[5,6,7,8,9,10];
export const PALETTE=[
 {name:'Coral',hex:'#f18b76'},{name:'Gold',hex:'#eacb68'},
 {name:'Blue',hex:'#7db9d2'},{name:'Lilac',hex:'#bc9cde'},
 {name:'Green',hex:'#a7cd8b'},{name:'Orange',hex:'#f5a044'},
 {name:'Pink',hex:'#e675c6'},{name:'Turquoise',hex:'#56d3ca'},
 {name:'White',hex:'#f5f5ec'},{name:'Black',hex:'#111516'},
 {name:'Crimson',hex:'#d64d67'},{name:'Royal blue',hex:'#5b80ee'},
 {name:'Olive',hex:'#a9b349'},{name:'Sand',hex:'#d2aa82'},
 {name:'Silver',hex:'#9aaeb5'},{name:'Violet',hex:'#8b6ae0'}
];
export const adjacent=(a,b,size=6)=>Math.abs(a%size-b%size)+Math.abs(Math.floor(a/size)-Math.floor(b/size))===1;
export function noSelfTouch(path,size=6){
 for(let i=0;i<path.length;i++)for(let j=i+2;j<path.length;j++)if(adjacent(path[i],path[j],size))return false;
 return true;
}
export const dayKey=(date=new Date())=>date.toISOString().slice(0,10);
const mod=(a,n)=>((a%n)+n)%n;
export function getPuzzle(catalog,size,level,transform=0){
 const list=catalog.boards[size],index=mod(level-1,list.length),entry=list[index],hints=entry.hints||entry;
 return {size,level:index+1,revision:catalog.revision,solution:hints.map(p=>p.map(v=>{
  let x=v%size,y=Math.floor(v/size);if(transform&4)x=size-1-x;
  for(let r=0;r<(transform&3);r++)[x,y]=[size-1-y,x];return y*size+x;
 }))};
}
export function dailyPuzzle(catalog,date=new Date(),size=6){
 const offset=Math.floor((Date.parse(dayKey(date))-Date.parse('2026-12-01'))/86400000),count=catalog.boards[size].length;
 return {...getPuzzle(catalog,size,offset+1,mod(Math.floor(offset/count),8)),number:offset+1,key:dayKey(date),mode:'daily'};
}
export function practicePuzzle(catalog,size,level){return {...getPuzzle(catalog,size,level),number:level,key:`dev:${size}:${level}`,mode:'dev'};}
export function endpoints(solution){return solution.map(p=>[p[0],p.at(-1)]);}
export function connected(path,ends){return path.length>1&&ends.includes(path[0])&&ends.includes(path.at(-1))&&path[0]!==path.at(-1);}
export function progress(paths,ends,size=6){
 const nodes=new Set(ends.flat()),occupied=new Set(paths.flat());
 const filled=[...occupied].filter(v=>!nodes.has(v)).length,total=size*size-nodes.size;
 const count=paths.filter((p,c)=>connected(p,ends[c])).length;
 return {filled,total,percent:total?filled/total*100:100,count,won:filled===total&&count===ends.length};
}
export function validPaths(paths,ends,size=6){
 if(!Array.isArray(paths)||paths.length!==ends.length)return false;
 const used=new Set();
 return paths.every((p,c)=>Array.isArray(p)&&(!p.length||ends[c].includes(p[0]))&&p.every((v,i)=>{
  if(!Number.isInteger(v)||v<0||v>=size*size||used.has(v)||ends.some((e,k)=>k!==c&&e.includes(v))||(i&&!adjacent(p[i-1],v,size))||(i>0&&i<p.length-1&&ends[c].includes(v)))return false;
  used.add(v);return true;
 }));
}
// Keep an endpoint-connected remainder. A completed pipe can survive from
// either end; a partial pipe must remain attached to its existing endpoint.
export function cutPath(path,occupied,pair){
 const first=path.findIndex(v=>occupied.has(v));if(first<0)return path.slice();
 let last=path.length-1;while(last>first&&!occupied.has(path[last]))last--;
 const prefix=path.slice(0,first),suffix=path.slice(last+1).reverse();
 const candidates=[prefix,suffix].filter(p=>p.length&&pair.includes(p[0]));
 return candidates.reduce((best,p)=>p.length>best.length?p:best,[]);
}
export function step(paths,ends,c,cell,size=6,allowCut=false){
 if(!Number.isInteger(cell)||cell<0||cell>=size*size)return false;
 const p=paths[c];if(!p.length||cell===p.at(-1))return false;
 const old=p.indexOf(cell);if(old>=0){p.splice(old+1);return true;}
 if(!adjacent(p.at(-1),cell,size))return false;
 if(connected(p,ends[c])||ends.some((e,k)=>k!==c&&e.includes(cell)))return false;
 const other=paths.findIndex((q,k)=>k!==c&&q.includes(cell));
 if(other>=0){if(!allowCut)return false;paths[other]=cutPath(paths[other],new Set([cell]),ends[other]);}
 p.push(cell);return true;
}
export function restoreCuts(paths,original,c,ends){
 const occupied=new Set(paths[c]);
 for(let k=0;k<paths.length;k++)if(k!==c)paths[k]=cutPath(original[k],occupied,ends[k]);
}
// Endpoint selection alone isn't a move, but clearing a drawn route is.
export function sameRoutes(a,b){return a.length===b.length&&a.every((p,c)=>{
 const q=b[c];if(p.length<2&&q.length<2)return true;
 return p.length===q.length&&p.every((v,i)=>v===q[i]);
});}
export function registerMove(score,colour,changed=true){
 return !changed?{...score}:{moves:score.moves+(score.lastColour===colour?0:1),lastColour:colour};
}
export const perfectScore=(moves,colours,won,hints=0)=>won&&moves===colours&&hints===0;
// Traverse grid boundaries rather than dropping events or finding routes around obstacles.
export function traceCells(from,to,size){
 let x=Math.max(0,Math.min(size-1,Math.floor(from.x))),y=Math.max(0,Math.min(size-1,Math.floor(from.y)));
 const endX=Math.max(0,Math.min(size-1,Math.floor(to.x))),endY=Math.max(0,Math.min(size-1,Math.floor(to.y)));
 const dx=to.x-from.x,dy=to.y-from.y,sx=Math.sign(dx),sy=Math.sign(dy),out=[];
 let tx=dx?((sx>0?x+1:x)-from.x)/dx:Infinity,ty=dy?((sy>0?y+1:y)-from.y)/dy:Infinity;
 const dtx=dx?Math.abs(1/dx):Infinity,dty=dy?Math.abs(1/dy):Infinity;
 for(let i=0;i<size*2+2&&(x!==endX||y!==endY);i++){
  if(tx<=ty){x+=sx;tx+=dtx;}else{y+=sy;ty+=dty;}
  if(x<0||y<0||x>=size||y>=size)break;out.push(y*size+x);
 }
 return out;
}
