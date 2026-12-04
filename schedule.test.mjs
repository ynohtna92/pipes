import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {WEEKLY_SCHEDULE,dailyProfile,dailyPuzzle,practicePuzzle,endpoints,progress,validPaths} from './dist/engine.js';
const catalog=JSON.parse(fs.readFileSync(new URL('./dist/puzzles.json',import.meta.url)));
test('each weekday selects the scheduled size and bridge count from verified maps',()=>{
 const sizes=[5,6,7,8,9,10,6],bridges=[0,0,1,2,2,4,1];assert.equal(WEEKLY_SCHEDULE.length,7);
 for(let week=0;week<104;week++)for(let day=0;day<7;day++){
  const date=new Date(Date.UTC(2026,10,30+week*7+day)),p=dailyPuzzle(catalog,date),ends=endpoints(p.solution);
  assert.equal(p.size,sizes[day]);assert.equal(p.bridges.length,bridges[day]);assert.equal(p.schedule.day,day);assert(validPaths(p.solution,ends,p.size,p.bridges));assert(progress(p.solution,ends,p.size,p.bridges).won);assert(p.revision.endsWith('-weekly-v1'));
  const entry=catalog.boards[p.size][p.level-1];assert.equal(entry.proof.full,1);assert.equal(entry.proof.gapped,0);
 }
});
test('weekly rotation does not repeat a weekday map before its pool is exhausted',()=>{
 for(let day=0;day<7;day++){
  const profile=WEEKLY_SCHEDULE[day],pool=catalog.boards[profile.size].filter(m=>(m.bridges?.length||0)===profile.bridges),levels=[];
  for(let week=0;week<pool.length;week++)levels.push(dailyPuzzle(catalog,new Date(Date.UTC(2026,10,30+week*7+day))).level);
  assert.equal(new Set(levels).size,pool.length);
  const first=dailyPuzzle(catalog,new Date(Date.UTC(2026,10,30+day))),repeat=dailyPuzzle(catalog,new Date(Date.UTC(2026,10,30+pool.length*7+day)));
  assert.equal(first.level,repeat.level);assert.notDeepEqual(first.solution,repeat.solution);
 }
});
test('the shared daily rolls over at UTC midnight and ignores device-local dates',()=>{
 assert.equal(dailyProfile(new Date('2026-12-07T10:59:59+11:00')).day,6);
 assert.equal(dailyProfile(new Date('2026-12-07T11:00:00+11:00')).day,0);
 assert.equal(dailyPuzzle(catalog,new Date('2026-12-06T23:59:59Z')).size,6);
 assert.equal(dailyPuzzle(catalog,new Date('2026-12-07T00:00:00Z')).size,5);
 assert.deepEqual(dailyPuzzle(catalog,new Date('2026-12-05T00:00:00Z')),dailyPuzzle(catalog,new Date('2026-12-05T23:59:59Z')));
});
test('legacy daily saves have a separate identity and developer sizes remain available',()=>{
 const date=new Date('2026-12-05T12:00:00Z'),scheduled=dailyPuzzle(catalog,date),old=dailyPuzzle(catalog,date,10);
 assert.notEqual(scheduled.revision,old.revision);
 for(const size of[5,6,7,8,9,10])assert.equal(practicePuzzle(catalog,size,1).size,size);
});
