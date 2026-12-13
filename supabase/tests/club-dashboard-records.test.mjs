import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createTestDatabase, asUser } from '../../scripts/database-test-utils.mjs';
let db,club,period,local,bench;
const admin='96000000-0000-4000-8000-000000000011',member='96000000-0000-4000-8000-000000000012',outsider='96000000-0000-4000-8000-000000000013';
const read=(user=member,role='authenticated')=>asUser(db,user,tx=>tx.query('select public.read_club_dashboard_records($1) as data',[club]),role).then(result=>result.rows[0].data);
const payload=(players)=>({players:{16306:players,42:{901:{playername:'Opponent',goals:'15',assists:'20'}}},clubs:{16306:{score:'5'},42:{score:'0'}}});
before(async()=>{
 db=await createTestDatabase();
 for(const [index,id] of [admin,member,outsider].entries()) await db.query('insert into auth.users(id,raw_user_meta_data) values ($1,$2)',[id,{username:'Dashboard'+index}]);
 club=(await db.query("insert into public.clubs(name,created_by,trial_ends_at) values ('Dashboard club',$1,now()+interval '30 days') returning id",[admin])).rows[0].id;
 await db.query("insert into public.club_members(club_id,user_id,role) values($1,$2,'admin'),($1,$3,'player')",[club,admin,member]);
 local=(await db.query("insert into public.players(club_id,ea_id,category) values($1,'Local','attackers') returning id",[club])).rows[0].id;
 bench=(await db.query("insert into public.players(club_id,ea_id,category) values($1,'Suplente','centre_backs') returning id",[club])).rows[0].id;
 for(const [day,status] of [[1,'closed'],[2,'closed'],[3,'cancelled'],[4,'draft']]){
   const call=(await db.query("insert into public.call_ups(club_id,starts_at,ends_at,local_date,timezone,status,created_by) values($1,$2,$3,$4,'UTC',$5,$6) returning id",[club,`2020-01-0${day}T20:00:00Z`,`2020-01-0${day}T21:00:00Z`,`2020-01-0${day}`,status,admin])).rows[0].id;
   const doc={slots:[{playerId:local},{playerId:local},{playerId:null}],bench:[local,...(day===1?[bench]:[])]};
   await db.query('insert into public.call_up_lineups(call_up_id,club_id,draft,published) values($1,$2,$3,$3)',[call,club,doc]);
 }
});
after(async()=>{await db?.close();});
test('independent club call-up counts include each published starter or substitute once and deny outsiders',async()=>{
 const data=await read();
 assert.equal(data.eaClubId,null);
 assert.deepEqual(data.leaders,{calls:{names:['Local'],value:2}});
 assert.deepEqual(data.callRank.map(row=>[row.name,row.value]),[['Local',2],['Suplente',1]]);
 await assert.rejects(read(outsider),{code:'42501'});
 await assert.rejects(read(null,'anon'),{code:'42501'});
 await assert.rejects(asUser(db,member,tx=>tx.query('select * from private.ea_history_matches')),{code:'42501'});
});
test('EA records count only friendlies, keep ties, and credit only explicit goalkeeper shutouts',async()=>{
 await asUser(db,admin,tx=>tx.query("select public.link_club_ea($1,'16306','Demo vinculada','common-gen5')",[club]));
 period=(await db.query('select id from private.ea_history_periods where club_id=$1',[club])).rows[0].id;
 const write=(id,platform,players,mode='friendlyMatch')=>db.query("insert into private.ea_history_matches(club_id,period_id,ea_club_id,platform,match_id,match_type,played_at,payload) values($1,$2,'16306',$3,$4,$5,now(),$6)",[club,period,platform,id,mode,payload(players)]);
 await write('1001','common-gen5',{
  100:{playername:'Alex',goals:'4',assists:'1',pos:'forward',cleansheetsgk:'1',secondsPlayed:'5400'},
  101:{playername:'Beto',goals:'4',assists:'3',pos:'forward'},
  102:{playername:'Fran',goals:'-1',assists:'NaN',pos:'goalkeeper',cleansheetsgk:'1',secondsPlayed:'5528',saves:'0'},
  104:{playername:'No registrado',pos:'goalkeeper',cleansheetsgk:'1',secondsPlayed:'0'},
 });
 await write('1002','common-gen5',{102:{playername:'Fran',pos:'goalkeeper',cleansheetsgk:'0',secondsPlayed:'5400'},103:{playername:'Dato ausente',pos:'goalkeeper',secondsPlayed:'5000'}});
 await write('1003','common-gen4',{112:{playername:'Otra plataforma',goals:'200',assists:'200',pos:'goalkeeper',cleansheetsgk:'1',secondsPlayed:'5400'}});
 for(const [id,mode] of [['1004','leagueMatch'],['1005','playoffMatch']]){
   const otherMode={100:{playername:'Alex de otra modalidad',goals:'100',assists:'150'},
     110:{playername:'Portero de otra modalidad',pos:'goalkeeper',cleansheetsgk:'1',secondsPlayed:'5000'}};
   await write(id,'common-gen5',otherMode,mode);
 }
 const data=await read();
 assert.equal(data.eaMatchScope,'friendlyMatch');
 assert.deepEqual(data.leaders.goals,{value:4,names:['Alex','Beto']});
 assert.deepEqual(data.leaders.assists,{value:3,names:['Beto']});
 assert.deepEqual(data.leaders.cleanSheets,{value:1,names:['Fran']});
 assert.deepEqual(data.goalkeepers,[{player_id:'102',name:'Fran',clean_sheets:1,keeper_matches:2}]);
 assert.equal(data.leaders.calls.value,2);
});
