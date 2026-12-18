import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectChronicleOpponents, chronicleOpponentEvidence, chronicleOpponentText } from '../supabase/functions/_shared/chronicle-opponents.ts';
import { appendChronicleProgress, requestChronicleDraft } from '../supabase/functions/_shared/chronicle-ai.ts';

const row = {name:'Dreamteam CPG',eaId:'18023',gf:1,ga:2,playedAt:'2026-12-17T22:47:12Z'};
const fixture = {league_slug:'quinta-division-b-spain',league_name:'QUINTA DIVISION B',community_name:'VPG España',
  season:12,datetime:'2026-12-15T22:20:00Z',home_id:36833,away_id:36872,tournament_name:null,status:'complete'};
function feed(fixtures=[fixture], checkedId=18023) {
  const calls=[];
  const fetcher=async (url, opts)=>{
    assert.equal(new URL(url).origin,'https://api.virtualprogaming.com');
    assert.equal(opts.redirect,'error');
    assert.ok(opts.signal instanceof AbortSignal);
    calls.push(url);
    const path=new URL(url).pathname;
    return Response.json(path.includes('rankings') ? {data:[{slug:'homonym'},{slug:'dreamteam-cpg'},{slug:'../injected'}]} :
      path.endsWith('matches/') ? {data:fixtures} :
      path.includes('homonym') ? {id:1234,ea_club_id:778,name:'Dreamteam CPG'} : {id:36833,ea_club_id:checkedId});
  };
  return {fetcher,calls};
}
test('checks exact EA identity; trusts dated official fixtures, not a homonym, and deduplicates requests', async ()=>{
  const {fetcher,calls}=feed();
  const matches=await collectChronicleOpponents([row,{...row,gf:3}],fetcher);
  assert.equal(matches[0].division.level,5);
  assert.equal(matches[0].division.season,12);
  assert.equal(matches[1].division.community,'VPG España');
  assert.equal(calls.length,4);
  assert.match(chronicleOpponentText(matches),/Dreamteam CPG \(1–2\): QUINTA DIVISION B de VPG España \(T12\)/);
  assert.doesNotMatch(JSON.stringify(chronicleOpponentEvidence(matches)),/18023|Dreamteam|España/);
  const mismatch = await collectChronicleOpponents([row],feed([fixture],999).fetcher);
  assert.equal(chronicleOpponentEvidence(mismatch),undefined);
});
test('omits future, stale, wrong club, tournament and ambiguous division evidence', async ()=>{
  for(const rows of [
    [{...fixture,datetime:'2026-12-18T22:00:00Z'}],
    [{...fixture,datetime:'2026-11-01T22:00:00Z'}],
    [{...fixture,home_id:9123}],
    [{...fixture,tournament_name:'Copa'}],
    [fixture,{...fixture,league_slug:'cuarta-a',league_name:'CUARTA DIVISION A'}],
    [fixture,{...fixture,season:11}],
  ]) {
    const matches=await collectChronicleOpponents([row],feed(rows).fetcher);
    assert.equal(chronicleOpponentText(matches),'');
  }
});
test('missing source does not block; only recent pre-match Elo and same-source comparisons', async ()=>{
  const unavailable=async()=>{throw new Error('down')};
  const known={...row,elo:{value:1435,ours:1883,observedAt:'2026-12-17T11:00:00Z'}};
  const future={...row,elo:{value:1500,observedAt:'2026-12-18T11:00:00Z'}};
  const old={...row,elo:{value:1700,observedAt:'2026-11-01T11:00:00Z'}};
  const data=await collectChronicleOpponents([known,future,old],unavailable);
  assert.equal(data[0].division,null);
  assert.equal(data[1].elo,null);
  assert.equal(data[2].elo,null);
  assert.deepEqual(chronicleOpponentEvidence(data),{covered:1,reviewed:3,games:[{result:'loss',margin:-1,trackerEloGap:-448}]});
  assert.match(chronicleOpponentText(data),/1435 \(2026-12-17\).*Sin nivel verificado en 2/);
});
test('the draft uses the context without inserting rival names in the prompt; keeps conclusion last', async ()=>{
  const matches=await collectChronicleOpponents([row],feed().fetcher);
  const session={callId:'call',startsAt:'2026-12-17T21:00:00Z',endsAt:'2026-12-17T23:45:00Z',status:'closed',revision:'r',premium:true,
    previous:[],current:[{callId:'call',matchId:'m',archiveContext:'ctx',scope:'friendlyMatch',position:'defender',
      playerKey:'p',playedAt:row.playedAt,seconds:3600,goals:0,assists:0,passesMade:7,passesAttempted:10}]};
  const now=Date.parse('2026-12-18T03:00:00Z');
  const writer=async input=>{
    assert.equal(input.opponentContext.games[0].tier,5);
    assert.doesNotMatch(JSON.stringify(input.opponentContext),/Dreamteam/);
    return {headline:'El peso del cierre',observations:[{scope:'friendlyMatch',text:'El cierre rebaja la lectura del resultado.',evidenceIds:[input.evidence[0].id]}]};
  };
  const ctx=chronicleOpponentEvidence(matches);
  const result=await requestChronicleDraft(session,now,writer,{useVerifiedScoringFallback:true,opponentContext:ctx});
  assert.equal(result.state,'draft');
  const draft=appendChronicleProgress(result.draft,session,null,chronicleOpponentText(matches));
  assert.match(draft.observations[1].text,/QUINTA DIVISION B/);
  assert.match(draft.observations.at(-1).text,/Conclusión/);
  const fallback=await requestChronicleDraft(session,now,async input=>({
    headline:'Cierre VPG',observations:[{scope:'friendlyMatch',text:'Cierre con dudas.',evidenceIds:[input.evidence[0].id]}],
  }),{useVerifiedScoringFallback:true,opponentContext:ctx});
  assert.equal(fallback.usedVerifiedFallback,true);
});
test('prints both official Spanish Superliga groups without inventing a tier', async ()=>{
  for (const [letter,id] of [['a',1283],['b',2502]]) {
    const league_name = `SUPERLIGA ESPAÑA IMPACT GAME ${letter.toUpperCase()}`;
    const superliga = {...fixture,league_name,league_slug:`superliga-spain-${letter}`,league_id:id,community_slug:'VPG-espana-ps5'};
    const known=await collectChronicleOpponents([row],feed([superliga]).fetcher);
    assert.deepEqual(known[0].division,{name:league_name,community:'VPG España',season:12,level:null});
    assert.ok(chronicleOpponentText(known).includes(league_name));
    assert.equal(chronicleOpponentEvidence(known),undefined);
    for(const fixtures of [
      [{...superliga,tournament_name:'Copa Superliga'}],
      [{...superliga,tournament_id:299}],
      [{...superliga,community_slug:'another-spain-community'}],
      [{...superliga,league_id:9999}],
      [{...superliga,league_name:`${league_name} COPA`}],
      [fixture,superliga],
      [superliga,{...superliga,season:11}],
    ]) {
      const unknown=await collectChronicleOpponents([row],feed(fixtures).fetcher);
      assert.equal(chronicleOpponentText(unknown),'');
    }
  }
  const segunda=await collectChronicleOpponents([row],feed([
    {...fixture,league_slug:'segunda-division-a-spain',league_name:'SEGUNDA DIVISION A'},
  ]).fetcher);
  assert.equal(chronicleOpponentEvidence(segunda).games[0].tier,2);
});
