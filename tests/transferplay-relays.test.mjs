import assert from 'node:assert/strict';
import test from 'node:test';
import {discoverRelays, readRelayResult, fetchPublicTransferPlay} from '../supabase/functions/_shared/transferplay-relays.mjs';

const url='https://transferplay.app/en/organizations/daemon-legends-1/leagues/relampagos-daemon/relampago-2-2911';
const clubId='43a3ce33-b360-4eb6-8dd5-38eaaa0625f5';
const job={source_club_id:clubId,profile_slug:'wabi-sabi-1',timezone:'Europe/Madrid',sync_from:'2026-11-29',sync_through:'2027-08-31'};
const fixture=(id,at,isHome,forUs,against,name)=> {
 const us={id:clubId,slug:job.profile_slug,name:'WABI SABI',score:forUs};
 const them={id:'fd0cf3f7-3250-4890-a9f2-62695b08fd0a',slug:'other',name,score:against};
 return {id,datetime:at,verified:true,home_club:isHome?us:them,away_club:isHome?them:us};
};
const matches=[
 fixture('fb17d5f8-f682-4cb3-97b4-f2a084ff4284','2026-11-29T21:20:00.000000Z',false,2,1,'Zenithf Fc'),
 fixture('f2f65ec4-63b6-4e58-a5ff-4f93964cb20b','2026-11-29T21:40:00.000000Z',true,0,1,'Sinsajo IMP'),
 fixture('864ad7b8-db2a-43d4-bca1-11e51726f13b','2026-11-29T22:00:00.000000Z',true,1,0,'Birmingham CB'),
 fixture('4067d14d-53b6-4b0e-aaf6-15b10965eede','2026-11-29T22:20:01.000000Z',false,0,4,'Soccer Legends')
];
const flight = (rows)=>`<script>self.__next_f.push(${JSON.stringify([1,rows.map((row,i)=>i.toString(16)+':'+JSON.stringify(row)+'\n').join('')])})</script>`;
const html=({list=[...matches].reverse(),closed=true,extra={},podium=[]}={})=>flight([
 {metadata:[['$','title','0',{children:'Relámpago 2 (29/11) • Relámpagos DAEMON • DAEMON LEGENDS Tournaments • TransferPlay'}]]},
 ...(closed?[['$','section',null,{id:'winners',children:[["$","p",null,{dangerouslySetInnerHTML:{__html:"Season <span>finished</span>"}}],...podium]}]]:[]),
 ['$','section',null,{id:'played_matches',children:{orgSlug:'daemon-legends-1',leagueSlug:'relampagos-daemon',seasonSlug:'relampago-2-2911',
   initialData:list,nextPageUrl:null,validated:true,...extra}}]
]);
test('discovery takes only relays linked in public competition history',()=>{
 const path=url.slice('https://transferplay.app'.length);
 assert.deepEqual(discoverRelays(flight([{children:['COMPETITION HISTORY',{href:path},{href:path},{href:'https://other.example'+path},
   {href:'/en/organizations/foo/leagues/league/season'}]},{href:'/en/organizations/foo/leagues/relampago/test'}])),[url]);
});
test('completed relay uses exact club identity, official away orientation and chronological order',()=>{
 const result=readRelayResult(html(),url,job);
 assert.equal(result.day,'2026-11-29');
 assert.deepEqual(result.matches.map(({goalsFor,goalsAgainst})=>[goalsFor,goalsAgainst]),[[2,1],[0,1],[1,0],[0,4]]);
 assert.equal(result.matches.at(-1).opponent,'Soccer Legends');
 assert.equal(readRelayResult(html(),url,{...job,source_club_id:'00000000-0000-4000-8000-000000000001'}),null);
 assert.equal(readRelayResult(html(),url,{...job,sync_from:'2026-11-30'}),null);
});
test('unfinished, incomplete, provisional and repeated rows never become official',()=>{
 assert.equal(readRelayResult(html({closed:false}),url,job),null);
 for(const options of [{extra:{nextPageUrl:'https://host.example'}},{list:[matches[0],matches[0]]},{list:[{...matches[0],verified:false}]},
   {list:[{...matches[0],away_club:{...matches[0].away_club,score:null}}]}]) {
   assert.throws(()=>readRelayResult(html(options),url,job),/unsupported_results_page|unverified_fixture/);
 }
});
test('requests are limited to approved public paths and do not follow redirects', async()=>{
 let options;
 const h=await fetchPublicTransferPlay(url,async(_,o)=>{options=o;return new Response('sample',{headers:{'content-type':'text/html'}})});
 assert.equal(h,'sample');
 assert.equal(options.redirect,'error');
 await assert.rejects(()=>fetchPublicTransferPlay('https://example.org',()=>assert.fail('network not allowed')),/unexpected_source/);
 await assert.rejects(()=>fetchPublicTransferPlay(url,async()=>new Response(null,{status:429})),/rate_limited/);
});

const medal = (slug,rank) => ['$','$L29',null,{href:'/en/clubs/'+slug,
  children:['$','div',null,{children:[['$','h3',null,{children:'WABI SABI'}],['$','span',null,{children:rank}]]}]}];
test('gold comes from the official finished podium and the exact verified club profile, not the equal display name',()=>{
 const first='🥇 First place',second='🥈 Second place',third='🥉 Third place';
 assert.equal(readRelayResult(html({podium:[medal('wabi-sabi-1',first),medal('other',second)]}),url,job).placement,1);
 assert.equal(readRelayResult(html({podium:[medal('other',first),medal('two',second),medal('three',third)]}),url,job).placement,null);
 assert.equal(readRelayResult(html({podium:[medal('other',first),medal('wabi-sabi-1',first)]}),url,job).placement,undefined);
 assert.equal(readRelayResult(html({podium:[medal('other',first)]}),url,job).placement,undefined);
 assert.equal(readRelayResult(html({closed:false,podium:[medal('wabi-sabi-1',first)]}),url,job),null);
 assert.equal(readRelayResult(html({podium:[medal('wabi-sabi-1',first)]}),url,{...job,source_club_id:'00000000-0000-4000-8000-000000000001'}),null);
});
