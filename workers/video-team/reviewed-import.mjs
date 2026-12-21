import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

// This tool only prepares SQL, it does not connect to any database.
export function reviewedImport(club, rows) {
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(club)
    || !Array.isArray(rows) || !rows.length || rows.length>100) throw Error('Invalid import scope');
  const seen=new Set();
  for(const {match,stage,source,team,players,score,rival,round,leg} of rows){
    if (!/^\d{1,30}$/.test(match) || !['half_time','full_time'].includes(stage)
      || !/^[A-Za-z0-9_-]{11}$/.test(source) || !team || typeof team!=='object' || Array.isArray(team)
      || !Array.isArray(players) || players.length>22 || !Array.isArray(score)
      || score.length!==2 || !score.every(x=>Number.isSafeInteger(x)&&x>=0)
      || ![rival,round,leg].every(x=>typeof x==='string' && x.length && x.length<=200))
      throw Error('Invalid reviewed evidence');
    const key=[match,stage,source].join('/');
    if(seen.has(key)) throw Error('Duplicate reviewed evidence');
    seen.add(key);
  }
  const payload=JSON.stringify(rows);
  if(payload.length>250000 || ['$video_import$','$import_body$'].some(tag=>payload.includes(tag))) throw Error('Invalid reviewed batch payload');
  return `begin;
do $import_body$
declare row jsonb; match_row uuid; new_evidence jsonb;
begin
  for row in select * from jsonb_array_elements($video_import$${payload}$video_import$::jsonb) loop
    select m.id into strict match_row from private.ea_history_matches m
       where m.club_id='${club}' and m.match_id=row->>'match';
    new_evidence := row - array['match','stage','source'];
    insert into private.reviewed_match_video_stats(match_row_id,stage,provider,video_id,evidence)
    values (match_row,row->>'stage','youtube',row->>'source',new_evidence)
    on conflict do nothing;
    if not found and not exists (
      select 1 from private.reviewed_match_video_stats r where r.match_row_id=match_row
        and r.stage=row->>'stage' and r.provider='youtube' and r.video_id=row->>'source'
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
