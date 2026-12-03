export const SIZE=6;
export const COLOURS=['#f18b76','#eacb68','#7db9d2','#bc9cde','#a7cd8b'];
export const NAMES=['Coral','Gold','Blue','Lilac','Green'];
export const adjacent=(a,b)=>Math.abs(a%6-b%6)+Math.abs((a/6|0)-(b/6|0))===1;
export function noSelfTouch(path){
 for(let i=0;i<path.length;i++)for(let j=i+2;j<path.length;j++)if(adjacent(path[i],path[j]))return false;
 return true;
}
function validShape(path,pair){
 return noSelfTouch(path)&&pair.filter(v=>!path.includes(v)).every(v=>path.slice(0,-1).every(w=>!adjacent(v,w)));
}
export const dayKey=(date=new Date())=>date.toISOString().slice(0,10);
export function dailyPuzzle(catalog,date=new Date()){
 const day=Math.floor(Date.parse(dayKey(date))/86400000),epoch=Math.floor(Date.parse('2026-12-01')/86400000),offset=day-epoch;
 const index=((offset%catalog.length)+catalog.length)%catalog.length;
 const transform=((Math.floor(offset/catalog.length)%8)+8)%8;
 return {number:offset+1,key:dayKey(date),revision:'pipes-v2',solution:catalog[index].map(p=>p.map(v=>{
  let x=v%6,y=v/6|0;if(transform&4)x=5-x;
  for(let r=0;r<(transform&3);r++)[x,y]=[5-y,x];return y*6+x;
 }))};
}
export function endpoints(solution){return solution.map(p=>[p[0],p.at(-1)]);}
export function connected(path,ends){return path.length>1&&ends.includes(path[0])&&ends.includes(path.at(-1))&&path[0]!==path.at(-1);}
export function progress(paths,ends){
 const filled=new Set(ends.flat().concat(paths.flat())).size;
 const count=paths.filter((p,c)=>connected(p,ends[c])).length;
 return {filled,count,won:filled===36&&count===5};
}
export function validPaths(paths,ends){
 if(!Array.isArray(paths)||paths.length!==5)return false;
 const used=new Set();
 return paths.every((p,c)=>Array.isArray(p)&&(!p.length||ends[c].includes(p[0]))&&p.every((v,i)=>{
  if(!Number.isInteger(v)||v<0||v>35||used.has(v)||ends.some((e,k)=>k!==c&&e.includes(v))||(i&& !adjacent(p[i-1],v))||(i>0&&i<p.length-1&&ends[c].includes(v)))return false;
  used.add(v);return true;
 })&&validShape(p,ends[c]));
}
export function step(paths,ends,c,cell){
 const p=paths[c];if(!p.length||cell===p.at(-1)||!adjacent(p.at(-1),cell))return false;
 const old=p.indexOf(cell);if(old>=0){p.splice(old+1);return true;}
 if(connected(p,ends[c])||ends.some((e,k)=>k!==c&&e.includes(cell))||paths.some((q,k)=>k!==c&&q.includes(cell)))return false;
 if(!validShape([...p,cell],ends[c]))return false;
 p.push(cell);return true;
}
