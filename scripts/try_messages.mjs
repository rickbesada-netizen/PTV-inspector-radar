// Prints how sample messages are matched on the real timetable. Run after build_timetable.py.
import fs from 'fs'; import * as c from '../web/core.js';
const tt=JSON.parse(fs.readFileSync('web/timetable.json')),S=tt.stations;
console.log(tt.routes.map(r=>r.name+r.color).join(', ')); console.log(S.join('|')); console.log(Object.entries(tt.days).map(([k,v])=>k+':'+v.length).join(' '));
const today=c.wallNow(),now=Math.floor(today/c.DAY)*c.DAY+(15*60+1)*c.MIN; // 3:01 pm today
for(const m of ['inspectors went to Murrumbina station at 2:55','AOs on train at Carnegie citybound 2:50','inspectors at Richmond heading to Frankston 2:55pm','authorised officers at Footscray','inspectors flinders st','3 inspectors just got on at south yarra outbound','inspectors on the train from Glen Waverley to the city','inspectors at box hill','inspectors at Bell','ticket inspectors at Parliament platform 2','inspectors at melb central','happy new year everyone stay safe, inspectors about this morning','inspectors on Sandringham train at Prahran']){
 const t0=performance.now(),r=c.parseMessage(m,now,S),l=c.likely(tt,r);
 console.log('\n'+m,'=>',r.kind,S[r.station],r.toward!==null?'->'+S[r.toward]:'',r.way||'',c.clock(r.at));
 for(const x of l){const p=c.position(x,now);console.log('   ',tt.routes[x.route].name,c.clock(x.at),'to',S[x.stops.at(-1).s],p.state,S[x.stops[p.i].s])}
 console.log('   ms',Math.round(performance.now()-t0));}
// how many runs duplicate the same train
const r=c.parseMessage('inspectors on train at Murrumbeena 2:55',now,S);console.log(c.matchTrains(tt,r).map(x=>c.clock(x.at)+' '+S[x.stops.at(-1).s]+' '+tt.routes[x.route].name).join('; '));
