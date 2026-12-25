"""Resolve OCR observations against an exact, server-supplied fixture inventory.

No Twitch downloads, no fuzzy matching or score-only guessing. Only a
creator-authorized recording and verified broadcast start may enter this stage.
Uncertain observations remain candidates. Produces a review-ready batch, never
writes to Supabase or changes the historical EA score.
"""
from datetime import datetime, timedelta, timezone
from collections import defaultdict
import argparse
import json
import re
from pathlib import Path
from extract import norm, METRICS, number

CATALOG = set().union(*(set(m.values()) for m in METRICS.values()))
WABI = '48cd1cb9-52e7-4486-aa75-15479d2c407f'
UID = re.compile(r'[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}', re.I)

def stamp(s):
    v = datetime.fromisoformat(s)
    if v.tzinfo is None:
        raise ValueError('Timezone required')
    return v.astimezone(timezone.utc)

def parse_score(s):
    return [int(x) for x in s.split(':')] if isinstance(s,str) and re.fullmatch(r'\d{1,2}:\d{1,2}',s) else None

def metric_rows(rows, side, begin, end):
    selected, conflicts = {}, set()
    for r in rows:
        try:
            k=r['metric']
            a,b=r[side],r['right' if side=='left' else 'left']
            if k not in CATALOG or type(a) not in (int,float) or type(b) not in (int,float):
                continue
            if number(str(a),k) is None or number(str(b),k) is None:
                # Python loses trailing zeroes in xG consensus. Validate the
                # decoded numeric value instead of rejecting an exact 1.0.
                if k!='xg' or not all(0<=x<=40 and round(x,2)==x for x in (a,b)):
                    continue
            if k=='possession_pct' and a+b!=100:continue
            sources=r['observations']
            valid=[v for v in sources if type(v.get('second'))==int and begin<=v['second']<=end
                   and v.get('panel') in METRICS and k in METRICS[v['panel']].values()]
            if len({v['second'] for v in valid})<2:continue
            first=min(valid,key=lambda v:v['second'])
            entry={'team':a,'opponent':b,'second':first['second'],'panel':first['panel']}
            if k in selected and (selected[k]['team'],selected[k]['opponent'])!=(a,b):conflicts.add(k)
            else:selected[k]=entry
        except (KeyError, TypeError, ValueError, AttributeError):
            continue
    return {k:v for k,v in selected.items() if k not in conflicts}

def resolve(metadata, extraction):
    if metadata.get('clubId')!=WABI or metadata.get('provider')!='twitch' or not re.fullmatch(r'\d{1,30}',metadata.get('videoId','')):
        raise ValueError('Only the Wabi Sabi Twitch pilot is supported')
    start=stamp(metadata['createdAt'])
    source_id='twitch:'+metadata['videoId']
    club=norm(metadata['clubName'])
    fixtures=[]
    for f in metadata['fixtures']:
        if not UID.fullmatch(f.get('matchRowId','')) or not re.fullmatch(r'\d{1,30}',f.get('matchId','')):raise ValueError('Invalid fixture identifier')
        if f.get('clubId')!=WABI or f.get('type') not in ('friendlyMatch','leagueMatch','playoffMatch'):raise ValueError('Wrong fixture scope')
        if not all(type(x)==int and 0<=x<=99 for x in f['score']) or len(f['score'])!=2:raise ValueError('Invalid fixture final')
        fixtures.append((f,stamp(f['playedAt']),norm(f['rival'])))
    if len({f[0]['matchRowId'] for f in fixtures})!=len(fixtures):raise ValueError('Duplicate fixture')
    resolved, pending = defaultdict(list), []
    for c in extraction.get('observations',[]):
        score=parse_score(c.get('score'))
        a,b=c.get('leftTeam'),c.get('rightTeam')
        a=norm(a) if isinstance(a,str) else ''
        b=norm(b) if isinstance(b,str) else ''
        side='left' if a==club and b!=club else 'right' if b==club and a!=club else None
        stage={'full_time_candidate':'full_time','half_time_candidate':'half_time'}.get(c.get('stage'))
        begin,end=c.get('startSecond'),c.get('endSecond')
        if not side or not score or not stage or type(begin)!=int or type(end)!=int or not 0<=begin<end<=21600:
            pending.append({'reason':'unverified_identity_or_stage','observation':c});continue
        rival=b if side=='left' else a
        if side=='right':score.reverse()
        at=start+timedelta(seconds=begin)
        matches=[]
        for f, played, name in fixtures:
            # At final, archived end time should be close. At break, permit a
            # wider window; still reject two eligible matches, not closest.
            delta=(played-at).total_seconds()
            if name!=rival or not (-180<=delta<=(300 if stage=='full_time' else 1500)):continue
            if stage=='full_time' and score!=f['score']:continue
            if stage=='half_time' and any(x>y for x,y in zip(score,f['score'])):continue
            matches.append(f)
        if len(matches)!=1:
            pending.append({'reason':'no_unique_archive_match','observation':c});continue
        metrics=metric_rows(c.get('metrics',[]),side,begin,end)
        if not metrics:
            pending.append({'reason':'no_consensus_metrics','observation':c});continue
        f=matches[0]
        resolved[(f['matchRowId'],stage)].append({'matchRowId':f['matchRowId'],'matchId':f['matchId'],'stage':stage,'sourceId':source_id,'clubSide':side,
          'score':score,'rival':f['rival'],'metrics':metrics})
    accepted=[]
    for items in resolved.values():
        # Different takes must never silently overwrite one another.
        if len(items)!=1:
            pending.extend({'reason':'multiple_takes_same_period','observation':v} for v in items)
        else:accepted.extend(items)
    review_rows=[{'match':r['matchId'],'stage':r['stage'],'provider':'twitch','source':metadata['videoId'],'clubSide':r['clubSide'],
                  'team':r['metrics'],'players':[],'score':r['score'],'rival':r['rival'],'round':'partido','leg':'único'} for r in accepted]
    return {'clubId':WABI,'sourceId':source_id,'accepted':accepted,'reviewRows':review_rows,'pending':pending,
            'state':'review_ready' if accepted else 'awaiting_evidence'}

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('metadata',type=Path);p.add_argument('extraction',type=Path)
    a=p.parse_args()
    print(json.dumps(resolve(json.loads(a.metadata.read_text()),json.loads(a.extraction.read_text())),ensure_ascii=False,indent=2,allow_nan=False))
