const clock=v=>`${Math.floor(v/60)}:${String(v%60).padStart(2,'0')}`;
// Example populations only. The marker is the player's real result.
export function histogram({metric,colours,value}){
 const time=metric==='time',counts=time?[20,60,110,150,135,105,80,55,35,20,10,5]:[150,210,280,225,150,100,55,25];
 const step=time?Math.max(10,Math.ceil(value/120)*10):Math.max(1,Math.ceil((value-colours+1)/8)),min=time?0:colours-.5,max=time?step*12:min+step*8;
 const x=v=>30+(Math.max(min,Math.min(max,v))-min)/(max-min)*200,y=v=>116-v/300*84,w=200/counts.length,marker=x(value),label=`YOU · ${time?clock(value):value}`,lw=label.length*7+14,lx=Math.max(30,Math.min(230-lw,marker-lw/2));
 const ticks=time?[0,max/2,max]:[colours,colours+step*4,Math.ceil(max-.5)];
 return `<svg class="statistics-histogram" viewBox="0 0 240 148" role="img" aria-label="${time?'Completion time':'Move count'} example distribution. Your result: ${time?clock(value):value}.">${[0,300].map(v=>`<line x1="30" x2="230" y1="${y(v)}" y2="${y(v)}" class="histogram-grid"/><text x="24" y="${y(v)+4}" text-anchor="end" class="histogram-axis">${v}</text>`).join('')}${counts.map((v,i)=>`<rect class="histogram-bar" x="${30+i*w+2}" y="${y(v)}" width="${w-4}" height="${116-y(v)}" rx="2" fill="${i===2?'#7a9b5c':'#a7c28e'}"><title>${v} example solves</title></rect>`).join('')}${ticks.map(v=>`<text x="${x(v)}" y="138" text-anchor="middle" class="histogram-axis">${time?clock(v):v}</text>`).join('')}<line class="histogram-marker" x1="${marker}" x2="${marker}" y1="29" y2="116"/><rect x="${lx}" y="1" width="${lw}" height="21" rx="7" fill="#f18b76"/><text x="${lx+lw/2}" y="16" text-anchor="middle" class="histogram-marker-label">${label}</text></svg>`;
}
export function resultCharts({colours,moves,seconds}){
 return `<div class="result-distributions"><div class="statistics-context"><span>Compare your result</span><span class="statistics-preview">Example data</span></div><div class="statistics-charts">${['moves','time'].map(metric=>`<section class="statistics-chart" data-chart="${metric}" aria-label="${metric==='moves'?'Moves':'Time'} chart"><h3>${metric==='moves'?'Moves':'Time'}</h3>${histogram({metric,colours,value:metric==='moves'?moves:seconds})}</section>`).join('')}</div></div>`;
}
