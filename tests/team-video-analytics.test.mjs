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
 assert.equal(data.trends[0].latest.second,12);
});
test('duplicate conflicting records for the same match are excluded rather than double-counted',()=>{
 const data=buildTeamVideoEvidence([game(1,{xg:row(.3,.4)}),game(1,{xg:row(.9,.4)})],scope);
 assert.deepEqual(data.trends,[]);
});

test('missing target xG stays missing and archive coverage counts fixtures without video',()=>{
 const games=[game(1,{xg:row(2.13,.20)}),game(3,{shots:row(3,2)})];
 const fullScope={...scope,metrics:['xg','shots'],eligibleFixtureIds:['1','2','3']};
 const target=teamVideoAiFacts(games,{...fullScope,targetMatchId:'3'});
 assert.equal(target.matchId,'3');
 assert.deepEqual(target.metrics.map(x=>[x.metric,x.team,x.opponent]),[['shots',3,2]]);
 const dashboard=buildTeamVideoEvidence(games,fullScope);
 const xg=dashboard.trends[0];
 assert.equal(xg.latest.matchId,'1');
 assert.equal(xg.latest.playedAt,games[0].played_at);
 assert.equal(xg.sample,1);
 assert.equal(xg.eligibleFixtures,3);
 assert.equal(xg.teamBaseline,null);
 assert.equal(buildTeamVideoEvidence(games,scope).eligibleFixtures,null);
 assert.deepEqual(teamVideoAiFacts(games,{...fullScope,targetMatchId:'2'}).metrics,[]);
});

test('match comparisons use earlier comparable observations and never later games',()=>{
 const games=[game(1,{xg:row(1,1)}),game(2,{xg:row(.5,1)}),game(3,{xg:row(0,1)}),
  game(4,{xg:row(1.5,2)}),game(5,{xg:row(20,1)}),game(3,{xg:row(20,1)},'full_time')];
 const target=teamVideoAiFacts(games,{...scope,targetMatchId:'4'});
 assert.deepEqual(target.metrics[0].baseline,{sample:3,team:.5,opponent:1,teamDelta:1});
 assert.deepEqual(teamVideoAiFacts(games.concat(game(4,{xg:row(.5,3)})),{...scope,targetMatchId:'4'}).metrics,[]);
});

test('halftime attacking evidence is not promoted to full-time analysis',()=>{
 const firstHalf=game(5,{xg:row(1.80,.25)});
 const final=game(5,{shots:row(4,8)},'full_time');
 const metrics=['xg','shots'];
 const scenarios=[firstHalf,final];
 const half=teamVideoAiFacts(scenarios,{...scope,targetMatchId:'5',metrics});
 const full=teamVideoAiFacts(scenarios,{...scope,stage:'full_time',targetMatchId:'5',metrics});
 assert.equal(half.period,'half_time');
 assert.deepEqual(half.metrics.map(({metric,team,opponent})=>({metric,team,opponent})),[{metric:'xg',team:1.8,opponent:.25}]);
 assert.equal(full.period,'full_time');
 assert.deepEqual(full.metrics.map(({metric})=>metric),['shots']);
 assert.equal(buildTeamVideoEvidence(scenarios,{...scope,stage:'full_time',metrics}).trends.some(t=>t.metric==='xg'),false);
});
