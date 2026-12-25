import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

// This tool only prepares SQL, it does not connect to any database.
export function reviewedImport(club, rows) {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(club)
    || !Array.isArray(rows) || !rows.length || rows.length>100) throw Error('Invalid import scope');
  const seen=new Set();
  for(const {match,stage,source,provider='youtube',team,players,score,rival,round,leg,videoTimeline,videoCut,clubSide} of rows){
    if (!/^\d{1,30}$/.test(match) || !['half_time','full_time'].includes(stage)
      || !['youtube','twitch'].includes(provider)
      || !(provider==='twitch'?/^\d{1,30}$/:/^[A-Za-z0-9_-]{11}$/).test(source) || !team || typeof team!=='object' || Array.isArray(team)
      || !Array.isArray(players) || players.length>22 || !Array.isArray(score)
      || score.length!==2 || !score.every(x=>Number.isSafeInteger(x)&&x>=0)
      || ![rival,round,leg].every(x=>typeof x==='string' && x.length && x.length<=200))
      throw Error('Invalid reviewed evidence');
    if(provider==='twitch'&&club!=='48cd1cb9-52e7-4486-aa75-15479d2c407f')throw Error('Twitch pilot is restricted to Wabi Sabi');
    if(provider==='twitch'&&Object.keys(team).length&&(!['left','right'].includes(clubSide)||
      Object.values(team).some(v=>!v||!Number.isInteger(v.second)||v.second<0||typeof v.panel!=='string')))
        throw Error('Twitch team evidence requires source time and verified club side');
    if(videoCut!==undefined){
      if(provider!=='twitch'||videoCut.kind!==(stage==='full_time'?'final_scoreboard':'half_time_scoreboard')||
         ![videoCut.startSecond,videoCut.endSecond].every(n=>Number.isInteger(n)&&n>=0&&n<=21600)||
         videoCut.startSecond>=videoCut.endSecond)throw Error('Invalid reviewed scoreboard cut');
    }
    if(videoTimeline!==undefined){
      if(stage!=='full_time'||provider!=='twitch'||videoTimeline.kind!=='final_scoreboard'||
        !Number.isInteger(videoTimeline.sourceSecond)||videoTimeline.sourceSecond<0||videoTimeline.sourceSecond>21600||
        !['minutesFor','minutesAgainst'].every((key,i)=>Array.isArray(videoTimeline[key])&&videoTimeline[key].length===score[i]&&
          videoTimeline[key].every(n=>Number.isInteger(n)&&n>0&&n<=130)))throw Error('Invalid reviewed scoreboard');
    }
    const key=[match,stage,provider,source].join('/');
    if(seen.has(key)) throw Error('Duplicate reviewed evidence');
    seen.add(key);
  }
  const payload=JSON.stringify(rows);
  if(payload.length>250000 || ['$video_import$','$import_body$'].some(tag=>payload.includes(tag))) throw Error('Invalid reviewed batch payload');
  return `begin;
do $import_body$
declare row jsonb; match_row uuid; new_evidence jsonb; canonical_score jsonb; source_provider text;
begin
  for row in select * from jsonb_array_elements($video_import$${payload}$video_import$::jsonb) loop
    select m.id into strict match_row from private.ea_history_matches m
       where m.club_id='${club}' and m.match_id=row->>'match';
    source_provider := coalesce(row->>'provider','youtube');
    if source_provider='twitch' then
      -- A Twitch scoreboard must refer to the exact archived fixture; the
      -- canonical full-time score must agree even if only half-time was read.
      select jsonb_build_array(
       private.ea_stat_number(coalesce(m.payload->'clubs'->m.ea_club_id->>'score',m.payload->'clubs'->m.ea_club_id->>'goals')),
       private.ea_stat_number(coalesce(o.data->>'score',o.data->>'goals'))) into strict canonical_score
      from private.ea_history_matches m cross join lateral (
        select value as data from jsonb_each(m.payload->'clubs') where key<>m.ea_club_id
      ) o where m.id=match_row and o.data->'details'->>'name'=row->>'rival';
      if canonical_score is null or canonical_score->>0 is null or canonical_score->>1 is null
         or (row->>'stage'='full_time' and canonical_score<>row->'score') or
         (row->>'stage'='half_time' and ((row->'score'->>0)::int>(canonical_score->>0)::int or
            (row->'score'->>1)::int>(canonical_score->>1)::int)) then
          raise exception 'Video score conflicts with canonical archive';
      end if;
    end if;
    new_evidence := row - array['match','stage','source','provider','clubSide'];
    if source_provider='twitch' and row->'team'<>'{}'::jsonb then
       perform public.record_reviewed_team_video_evidence('${club}',match_row,row->>'stage','twitch:'||(row->>'source'),row->>'clubSide',row->'team');
    end if;
    insert into private.reviewed_match_video_stats(match_row_id,stage,provider,video_id,evidence)
    values (match_row,row->>'stage',source_provider,row->>'source',new_evidence)
    on conflict do nothing;
    if not found and not exists (
      select 1 from private.reviewed_match_video_stats r where r.match_row_id=match_row
        and r.stage=row->>'stage' and r.provider=source_provider and r.video_id=row->>'source'
        and r.evidence=new_evidence
    ) then raise exception 'Conflicting reviewed video evidence, import stopped';
    end if;
  end loop;
end
$import_body$;
commit;`;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , club, file] = process.argv;
  if (!club || !file) throw Error('Usage: reviewed-import.mjs CLUB_UUID REVIEWED_JSON');
  console.log(reviewedImport(club,JSON.parse(readFileSync(file,'utf8'))));
}
