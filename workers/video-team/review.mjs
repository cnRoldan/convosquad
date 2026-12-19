/** Local review: outputs evidence for all three consumers without touching a database. */
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { buildTeamVideoEvidence, teamVideoAiFacts, teamVideoQuestions } from '../../supabase/functions/_shared/team-video-analytics.ts';

const {values,positionals}=parseArgs({
 allowPositionals:true,options:{
  side:{type:'string'},source:{type:'string'},match:{type:'string'},date:{type:'string'},
  type:{type:'string'}, accept:{type:'string'}, startSecond:{type:'string',default:'0'},
 },
});
const [file]=positionals;
if (!file || positionals.length!==1 || !['left','right'].includes(values.side) ||
    !['friendlyMatch','leagueMatch','playoffMatch'].includes(values.type) ||
    !values.match || !values.date || !Number.isFinite(Date.parse(values.date)) ||
    !/^[A-Za-z0-9:_-]{1,120}$/.test(values.source ?? '') ||
    !values.accept || !/^\d{1,5}$/.test(values.startSecond) || Number(values.startSecond)>86400) {
 throw new Error('Review syntax: node review.mjs candidates.json --side left --match ID --date UTC --type friendlyMatch --source opaque-id --accept xg,key_passes');
}
const data=JSON.parse(await readFile(file,'utf8'));
if (data.schemaVersion!==1 || data.stage!=='half_time_candidate' || !Array.isArray(data.metrics)) {
 throw new Error('Only validated-format half-time candidates can be reviewed.');
}
const metricMap=new Map(data.metrics.map(m=>[m.metric,m]));
const requested=[...new Set(values.accept.split(',').map(s=>s.trim()).filter(Boolean))];
if (!requested.length || requested.some(x=>!metricMap.has(x))) {
 throw new Error('At least one explicitly reviewed candidate metric is required; absent/disputed entries cannot be accepted.');
}
const metrics=Object.fromEntries(requested.map(key=>{
 const source=metricMap.get(key), first=source.observations?.[0];
 const team=source[values.side], opponent=source[values.side==='left'?'right':'left'];
 if (!first || !Number.isInteger(first.second) || first.second<0 ||
  ![team,opponent].every(x=>typeof x==='number' && Number.isFinite(x) && x>=0)) {
  throw new Error('Malformed candidate: '+key);
 }
 return [key,{team,opponent,second:Number(values.startSecond)+first.second,panel:first.panel}];
}));
const game={
 match_row_id:values.match,played_at:new Date(values.date).toISOString(),
 source_id:values.source,match_type:values.type,stage:'half_time',metrics,
};
const scope={stage:'half_time',matchType:values.type};
const targetMatchId=game.match_row_id;
console.log(JSON.stringify({
 reviewedMatch:game,
 dashboard:buildTeamVideoEvidence([game],{...scope,metrics:requested}),
 chronicle:teamVideoAiFacts([game],{...scope,targetMatchId,metrics:requested}),
 analyst:Object.fromEntries(Object.entries(teamVideoQuestions).map(([k,metricKeys])=>
  [k,teamVideoAiFacts([game],{...scope,targetMatchId,metrics:metricKeys})])),
},null,2));
