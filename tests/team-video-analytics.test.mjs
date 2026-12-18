import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTeamVideoEvidence, teamVideoAiFacts } from '../supabase/functions/_shared/team-video-analytics.ts';

function game(day, metrics, stage='half_time', match_type='friendlyMatch') {
 return {match_row_id:String(day),played_at:'2034-01-'+String(day).padStart(2,'0')+'T20:00:00Z',match_type,stage,source_id:'fixture',metrics};
}
const row=(team,opponent)=>({team,opponent,second:12,panel:'summary'});
const scope={stage:'half_time',matchType:'friendlyMatch',metrics:['xg','interceptions','ppda']};
test('video consumers share a source-linked and period-consistent team dataset',()=>{
 const data=buildTeamVideoEvidence([
  game(1,{xg:row(.3,.4)}),game(2,{xg:row(.7,.3),interceptions:row(0,2)}),
  game(3,{xg:row(.5,.4)}),game(4,{}),game(5,{xg:row(2.13,.20)}),
  game(5,{xg:row(6,5)},'full_time'),game(6,{xg:row(10,5)},'half_time','leagueMatch'),
 ],scope);
 assert.equal(data.fixtures,5);
 assert.equal(data.trends[0].sample,4);
 assert.equal(data.trends[0].teamBaseline,.5);
 assert.equal(data.trends[0].teamDelta,1.63);
 assert.equal(data.trends[1].latest.team,0);
 assert.equal(data.trends[1].teamBaseline,null);
 assert.equal(data.trends.length,2);
 assert.equal(teamVideoAiFacts(data).metrics[0].sourceSecond,12);
});
test('duplicate conflicting records for the same match are excluded rather than double-counted',()=>{
 const data=buildTeamVideoEvidence([game(1,{xg:row(.3,.4)}),game(1,{xg:row(.9,.4)})],scope);
 assert.deepEqual(data.trends,[]);
});
