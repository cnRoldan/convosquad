import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewedImport} from '../workers/video-team/reviewed-import.mjs';
const club='48cd1cb9-52e7-4486-aa75-15479d2c407f';
const row={match:'123',stage:'full_time',provider:'twitch',source:'2967106959',team:{},players:[],score:[1,0],rival:'Rival',round:'amistoso',leg:'único',
videoTimeline:{kind:'final_scoreboard',sourceSecond:504,minutesFor:[90],minutesAgainst:[]}};
test('Twitch review accepts exact numeric VOD and timeline, enforces canonical score at import',()=>{
 const sql=reviewedImport(club,[row]);assert.match(sql,/Video score conflicts with canonical archive/);assert.match(sql,/source_provider,row->>'source'/);
 assert.throws(()=>reviewedImport(club,[{...row,source:'fake'}]));
 assert.throws(()=>reviewedImport(club,[{...row,videoTimeline:{...row.videoTimeline,minutesFor:[90,91]}}]));
 assert.throws(()=>reviewedImport(club,[row,row]));
 assert.throws(()=>reviewedImport(club,[{...row,stage:'half_time'}]));
});
test('SQL import is additive, idempotent and rejects a different fixture score',async()=>{
 const {PGlite}=await import('@electric-sql/pglite');
 const db=new PGlite();
 try{
  await db.exec(`create schema private;
    create table private.ea_history_matches(id uuid,club_id uuid,match_id text,ea_club_id text,payload jsonb);
    create table private.reviewed_match_video_stats(match_row_id uuid,stage text,provider text,video_id text,evidence jsonb,primary key(match_row_id,stage,provider,video_id));
    create function private.ea_stat_number(text) returns numeric language sql as 'select $1::numeric';
    insert into private.ea_history_matches values('00000000-0000-0000-0000-000000000001','${club}','123','1','{"clubs":{"1":{"score":"1"},"2":{"score":"0","details":{"name":"Rival"}}}}');`);
  await db.exec(reviewedImport(club,[row]));await db.exec(reviewedImport(club,[row]));
  assert.equal((await db.query('select count(*)::int as n from private.reviewed_match_video_stats')).rows[0].n,1);
  await assert.rejects(db.exec(reviewedImport(club,[{...row,source:'2',score:[2,0],videoTimeline:{...row.videoTimeline,minutesFor:[54,90]}}])),/Video score conflicts/);
  await db.exec('rollback');
  assert.equal((await db.query('select count(*)::int as n from private.reviewed_match_video_stats')).rows[0].n,1);
 }finally{await db.close();}
});
