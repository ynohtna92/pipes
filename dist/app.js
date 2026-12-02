import {COLOURS,NAMES,adjacent,dayKey,dailyPuzzle,endpoints,connected,progress,validPaths,step} from './engine.js';
const $=id=>document.getElementById(id),board=$('board');
let puzzle,ends,paths=[[],[],[],[],[]],history=[],active=-1,drawing=false,focus=0,keyboard=false,seconds=0,moves=0,hints=0,started=false,won=false,showLabels=true,changed=false,stats={wins:{}};
let toastTimer,storageOK=true,lastTick=performance.now(),clockRemainder=0,shareValue='';
const clone=x=>JSON.parse(JSON.stringify(x));
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
const write=(key,val)=>{try{localStorage.setItem(key,JSON.stringify(val));}catch{if(storageOK){storageOK=false;toast('Storage is unavailable. Keep this tab open to retain progress.');}}};
const format=s=>`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;
function toast(message){$('toast').textContent=message;$('toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('visible'),3500);}
function save(){if(puzzle)write('daily-flow:'+puzzle.key,{paths,seconds,moves,hints,started,won});}
function pushHistory(){history.push(clone(paths));if(history.length>100)history.shift();}
function status(text){$('status').textContent=text;}
const cx=v=>(v%6)*100+50,cy=v=>(v/6|0)*100+50;
function render(){
 let svg='';
 for(let r=0;r<6;r++)for(let c=0;c<6;c++)svg+=`<rect x="${c*100+3}" y="${r*100+3}" width="94" height="94" rx="5" fill="#1b423b"/>`;
 paths.forEach((p,c)=>{
  if(p.length>1){svg+=`<path d="${p.map((v,i)=>`${i?'L':'M'}${cx(v)} ${cy(v)}`).join(' ')}" stroke="${COLOURS[c]}" stroke-width="30" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity=".83"/>`;}
 });
 ends.forEach((pair,c)=>pair.forEach(v=>{
  svg+=`<circle cx="${cx(v)}" cy="${cy(v)}" r="28" fill="${COLOURS[c]}"/><circle cx="${cx(v)}" cy="${cy(v)}" r="34" fill="none" stroke="${COLOURS[c]}" stroke-opacity=".15" stroke-width="3"/>`;
  if(showLabels)svg+=`<text x="${cx(v)}" y="${cy(v)+7}" font-family="sans-serif" font-size="21" font-weight="700" fill="#163a35" text-anchor="middle" pointer-events="none">${String.fromCharCode(65+c)}</text>`;
 }));
 if(keyboard)svg+=`<rect x="${focus%6*100+9}" y="${(focus/6|0)*100+9}" width="82" height="82" rx="8" fill="none" stroke="#f4f8dd" stroke-width="3" stroke-dasharray="7 5"/>`;
 board.innerHTML=svg;
 const p=progress(paths,ends);
 $('fill').textContent=Math.round(p.filled/36*100)+'%';$('progress').style.width=p.filled/36*100+'%';
 $('flow-count').innerHTML=COLOURS.map((col,c)=>`<i style="--dot:${col}" class="${connected(paths[c],ends[c])?'done':''}"></i>`).join('')+`<small>${p.count}/5</small>`;
 $('flow-count').setAttribute('aria-label',`${p.count} of 5 pairs connected`);
 $('undo').disabled=!history.length||won;$('reset').disabled=won||!paths.some(p=>p.length);$('hint').disabled=won;
 $('view-result').classList.toggle('hidden',!won);
 $('timer').textContent=format(seconds);
 if(p.won&&!won)complete();
}
function begin(v){
 if(won)return;let c=ends.findIndex(p=>p.includes(v));
 if(c<0)c=paths.findIndex(p=>p.includes(v));if(c<0)return;
 pushHistory();active=c;changed=false;started=true;
 if(ends[c].includes(v)){changed=paths[c].length>1||paths[c][0]!==v;paths[c]=[v];}
 else{const i=paths[c].indexOf(v);changed=i<paths[c].length-1;paths[c]=paths[c].slice(0,i+1);}
 drawing=true;status(`Drawing ${NAMES[c]}. Connect to its matching dot.`);render();
}
function extend(v){if(active<0||!drawing||won)return;const old=paths[active].at(-1);
 const dx=v%6-old%6,dy=(v/6|0)-(old/6|0);
 if(dx&&dy)return;
 const len=Math.abs(dx||dy),inc=dx?Math.sign(dx):6*Math.sign(dy);
 for(let i=1;i<=len;i++){if(step(paths,ends,active,old+i*inc))changed=true;else break;}
 render();
}
function finish(){
 if(!drawing)return;drawing=false;
 if(changed){moves++;save();}else history.pop();
 if(!won){const p=progress(paths,ends);status(p.count===5?'All pairs connected. Fill the remaining squares to finish.':`${p.count} of 5 pairs connected. Keep your flow going.`);}
 active=-1;render();
}
function cellAt(e){const r=board.getBoundingClientRect();if(e.clientX<r.left||e.clientY<r.top||e.clientX>=r.right||e.clientY>=r.bottom)return -1;return Math.floor((e.clientY-r.top)/r.height*6)*6+Math.floor((e.clientX-r.left)/r.width*6);}
board.addEventListener('pointerdown',e=>{if(!puzzle||e.button!==0)return;e.preventDefault();keyboard=false;const v=cellAt(e);if(v<0)return;focus=v;board.focus({preventScroll:true});board.setPointerCapture(e.pointerId);begin(v);});
board.addEventListener('pointermove',e=>{if(!drawing||keyboard)return;const v=cellAt(e);if(v>=0)extend(v);});
board.addEventListener('pointerup',finish);board.addEventListener('pointercancel',finish);board.addEventListener('lostpointercapture',finish);
board.addEventListener('keydown',e=>{
 if(!puzzle)return;keyboard=true;
 const dirs={ArrowLeft:-1,ArrowRight:1,ArrowUp:-6,ArrowDown:6};
 if(e.key in dirs){e.preventDefault();const next=focus+dirs[e.key];if(next>=0&&next<36&&adjacent(focus,next)){focus=next;if(drawing)extend(focus);}render();announceCell();}
 else if(e.key===' '){e.preventDefault();if(drawing)finish();else begin(focus);}
 else if(e.key==='Enter'){e.preventDefault();if(drawing)finish();else begin(focus);}
 else if(e.key==='Escape'){finish();}
 else if(e.key.toLowerCase()==='h')showHelp();
 else if(e.key.toLowerCase()==='z'&&(e.ctrlKey||e.metaKey)){e.preventDefault();undo();}
});
function announceCell(){if(won)return;const c=ends.findIndex(p=>p.includes(focus));status(`Row ${(focus/6|0)+1}, column ${focus%6+1}. ${c>=0?NAMES[c]+' dot.':paths.some(p=>p.includes(focus))?'Path.':'Empty.'}${drawing?' Drawing.':' Space to start at a dot.'}`);}
function undo(){if(!history.length||won)return;drawing=false;active=-1;paths=history.pop();save();render();status('Last change undone.');}
$('undo').onclick=undo;
$('labels').onclick=()=>{showLabels=!showLabels;write('daily-flow:labels',showLabels);$('labels').setAttribute('aria-pressed',String(showLabels));render();};
function modal(html){finish();$('modal-body').innerHTML=html;$('modal').showModal();}
$('close-modal').onclick=()=>$('modal').close();$('modal').addEventListener('click',e=>{if(e.target===$('modal')){const r=$('modal').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('modal').close();}});
function showHelp(){modal(`<div class="eyebrow">A LITTLE GUIDE</div><h2>Go with the flow.</h2><p>A simple goal. A satisfying little challenge.</p><ol><li><strong>Join the pairs.</strong> Drag from a coloured dot to its matching dot, moving up, down, left or right.</li><li><strong>Fill every square.</strong> All 36 cells must belong to a path. Paths can’t cross or share a square.</li><li><strong>Find a new way.</strong> Start again at a dot to redraw that colour, or drag from a path to shorten it.</li></ol><p>There’s no time limit. Use Undo freely. A hint reveals one complete path and is included in your result.</p><button class="primary" id="got-it">Let’s flow</button><p class="key-tip">Keyboard: focus the board, use arrow keys to select a dot, then Space to start. Draw with arrows and press Enter to stop. Ctrl/⌘ Z undoes.</p>`);$('got-it').onclick=()=>$('modal').close();}
$('help').onclick=showHelp;
$('reset').onclick=()=>{if(won)return;modal('<div class="eyebrow">A FRESH PERSPECTIVE</div><h2>Start again?</h2><p>This clears your paths. Your time and hint count will continue.</p><button class="primary" id="confirm-reset">Clear the board</button><button class="secondary" id="cancel-reset">Keep going</button>');$('confirm-reset').onclick=()=>{pushHistory();paths=ends.map(()=>[]);save();render();$('modal').close();status('A clear board. A fresh perspective.');};$('cancel-reset').onclick=()=>$('modal').close();};
$('hint').onclick=()=>{if(won)return;modal('<div class="eyebrow">A LITTLE NUDGE</div><h2>Need a hint?</h2><p>Reveal one complete path. Any paths in its way will be cleared. Your result will include the hint.</p><button class="primary" id="confirm-hint">Reveal a path</button><button class="secondary" id="cancel-hint">I’ll keep trying</button>');$('confirm-hint').onclick=()=>{
 const c=paths.findIndex((p,i)=>p.join(',')!==puzzle.solution[i].join(',')&&p.slice().reverse().join(',')!==puzzle.solution[i].join(','));if(c<0)return;
 pushHistory();const solution=puzzle.solution[c];paths=paths.map((p,i)=>i===c?solution.slice():p.some(v=>solution.includes(v))?[]:p);hints++;started=true;moves++;$('modal').close();render();save();if(!won)status(`${NAMES[c]} revealed. You’ve got the next one.`);
 };$('cancel-hint').onclick=()=>$('modal').close();};
function streaks(){const keys=Object.keys(stats.wins).sort();let best=0,run=0,prev=-Infinity;for(const k of keys){const d=Date.parse(k)/86400000;run=d===prev+1?run+1:1;best=Math.max(best,run);prev=d;}let now=Date.parse(puzzle.key)/86400000;if(!stats.wins[puzzle.key])now--;let current=0;while(stats.wins[new Date(now*86400000).toISOString().slice(0,10)]){current++;now--;}return {best,current,total:keys.length};}
$('stats').onclick=()=>{const s=streaks();modal(`<div class="eyebrow">YOUR DAILY PRACTICE</div><h2>A little progress.</h2><div class="stat-grid"><div><b>${s.total}</b><span>Puzzles solved</span></div><div><b>${s.current}</b><span>Current streak</span></div><div><b>${s.best}</b><span>Best streak</span></div></div><p>One small challenge, every day. Your progress and stats are saved in this browser.</p><p class="key-tip">${won?'Today’s puzzle is complete. Come back tomorrow for a fresh flow.':'Today’s flow is waiting for you.'}</p>`);};
function complete(){
 won=true;moves+=drawing&&changed?1:0;drawing=false;changed=false;
 if(!stats.wins[puzzle.key]){stats.wins[puzzle.key]={seconds,moves,hints};write('daily-flow:stats',stats);}
 save();status('Every pair connected. Every square filled. Beautifully done.');$('view-result').classList.remove('hidden');$('undo').disabled=true;$('reset').disabled=true;$('hint').disabled=true;
 document.querySelector('.board-wrap').classList.add('success-board');setTimeout(showResults,700);
}
function showResults(){const s=streaks();shareValue=`Daily Flow #${puzzle.number} · ${puzzle.key}\n🟠🟡🔵🟣🟢\n36/36 · ${format(seconds)} · ${hints} hint${hints===1?'':'s'}\n${s.current} day streak\n${location.origin}${location.pathname}`;
 modal(`<div class="result-text"><div class="result-art" aria-hidden="true">✳</div><div class="eyebrow" style="justify-content:center;margin-top:15px">DAILY FLOW #${puzzle.number}</div><h2>Found your flow.</h2><p>Five pairs. Every square.<br>A little clarity to take into your day.</p><div class="result-metrics"><div><strong>${format(seconds)}</strong><span>Time</span></div><div><strong>${hints}</strong><span>Hints</span></div><div><strong>${s.current}</strong><span>Day streak</span></div></div><button class="primary" id="share">Share your flow</button><p class="key-tip">Your next moment of focus in<br><strong id="countdown" class="countdown"></strong></p></div>`);updateCountdown();$('share').onclick=async()=>{try{await navigator.clipboard.writeText(shareValue);toast('Result copied. Share your flow!');}catch{if(!$('share-fallback')){const t=document.createElement('textarea');t.id='share-fallback';t.className='share-text';t.value=shareValue;t.readOnly=true;t.setAttribute('aria-label','Your result. Select and copy to share.');$('share').after(t);t.focus();t.select();}toast('Select and copy your result below.');}};
}
$('view-result').onclick=showResults;
function updateCountdown(){if(!$('countdown'))return;const now=new Date(),next=new Date(dayKey(now)+'T00:00:00Z').getTime()+86400000;const s=Math.max(0,Math.ceil((next-now)/1000));$('countdown').textContent=`${Math.floor(s/3600)}:${String(Math.floor(s/60)%60).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;}
setInterval(()=>{const now=performance.now();if(puzzle&&dayKey()!==puzzle.key){if($('modal').open)$('modal').close();init();}if(started&&!won&&!document.hidden&&!$('modal').open){clockRemainder+=Math.min(2000,now-lastTick);seconds+=Math.floor(clockRemainder/1000);clockRemainder%=1000;$('timer').textContent=format(seconds);}lastTick=now;updateCountdown();if(started&&!won)save();},1000);
document.addEventListener('visibilitychange',()=>{lastTick=performance.now();save();});window.addEventListener('pagehide',save);
let catalog;
async function init(){try{
 if(!catalog){const res=await fetch('puzzles.json');if(!res.ok)throw Error('Unable to load puzzles');catalog=await res.json();}
 puzzle=dailyPuzzle(catalog);ends=endpoints(puzzle.solution);paths=ends.map(()=>[]);history=[];active=-1;drawing=false;seconds=0;moves=0;hints=0;started=false;won=false;
 stats=read('daily-flow:stats',{wins:{}});if(!stats?.wins||typeof stats.wins!=='object')stats={wins:{}};
 const saved=read('daily-flow:'+puzzle.key,null);
 if(saved&&validPaths(saved.paths,ends)){paths=saved.paths;seconds=Math.max(0,Number(saved.seconds)||0);moves=Math.max(0,Number(saved.moves)||0);hints=Math.max(0,Number(saved.hints)||0);started=!!saved.started;won=progress(paths,ends).won;}
 showLabels=read('daily-flow:labels',true)!==false;$('labels').setAttribute('aria-pressed',String(showLabels));
 $('puzzle-number').textContent=`PUZZLE #${puzzle.number}`;$('puzzle-date').textContent=new Date(puzzle.key+'T12:00:00Z').toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});$('puzzle-date').dateTime=puzzle.key;
 $('loading').classList.add('hidden');render();if(won)status('Today’s flow is complete. Come back tomorrow.');else status('Start at a dot. Drag to its matching colour.');
 }catch(error){$('loading').innerHTML='<button id="retry" style="color:inherit">Couldn’t load today’s puzzle. Tap to retry.</button>';$('retry').onclick=init;console.error(error);}}
init();
