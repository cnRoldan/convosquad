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
        kind=c.get('kind')
        scoreboard=kind in ('half_time_scoreboard','final_scoreboard')
        stage={'full_time_candidate':'full_time','half_time_candidate':'half_time'}.get(c.get('stage'))
        begin,end=c.get('startSecond'),c.get('endSecond')
        if not score or not stage or type(begin)!=int or type(end)!=int or not 0<=begin<end<=21600:
            pending.append({'reason':'unverified_identity_or_stage','observation':c});continue
        def verified_stamps(key):
            stamps=c.get(key,[])
            return isinstance(stamps,list) and len({v for v in stamps if type(v)==int and begin<=v<=end})>=2
        if scoreboard and (not verified_stamps('identitySeconds') or kind!=('final_scoreboard' if stage=='full_time' else 'half_time_scoreboard')):
            pending.append({'reason':'unverified_scoreboard','observation':c});continue
        at=start+timedelta(seconds=begin)
        matches=[]
        for f, played, name in fixtures:
            # Final graphic uses short club abbreviations. Never infer one from
            # the full name or identify by score alone. A trusted manifest may
            # provide independently verified short labels for this specific match.
            expected_club,expected_rival=club,name
            if kind=='final_scoreboard':
                aliases=f.get('verifiedScoreboardAliases')
                if not isinstance(aliases,dict):continue
                expected_club=norm(aliases.get('club','')) if isinstance(aliases.get('club'),str) else ''
                expected_rival=norm(aliases.get('rival','')) if isinstance(aliases.get('rival'),str) else ''
                if not expected_club or not expected_rival or expected_club==expected_rival:continue
            if (a,b)==(expected_club,expected_rival):side='left'
            elif (a,b)==(expected_rival,expected_club):side='right'
            else:continue
            oriented=score if side=='left' else list(reversed(score))
            delta=(played-at).total_seconds()
            if not (-180<=delta<=(300 if stage=='full_time' else 1500)):continue
            if stage=='full_time' and oriented!=f['score']:continue
            if stage=='half_time' and any(x>y for x,y in zip(oriented,f['score'])):continue
            matches.append((f,side,oriented))
        if len(matches)!=1:
            pending.append({'reason':'no_unique_archive_match','observation':c});continue
        f,side,oriented=matches[0]
        metrics=metric_rows(c.get('metrics',[]),side,begin,end)
        if not metrics and not scoreboard:
            pending.append({'reason':'no_consensus_metrics','observation':c});continue
        value={'matchRowId':f['matchRowId'],'matchId':f['matchId'],'stage':stage,'sourceId':source_id,'clubSide':side,
          'score':oriented,'rival':f['rival'],'metrics':metrics,'kind':kind or 'team_panel'}
        if scoreboard:
            value['videoCut']={'kind':kind,'startSecond':begin,'endSecond':end}
        if kind=='final_scoreboard' and verified_stamps('minuteSeconds'):
            ml,mr=c.get('minutesLeft'),c.get('minutesRight')
            if all(isinstance(v,list) and len(v)==n and all(type(x)==int and 0<x<=130 for x in v) for v,n in zip((ml,mr),score)):
                value['videoTimeline']={'kind':kind,'sourceSecond':min(v for v in c['minuteSeconds'] if type(v)==int and begin<=v<=end),
                    'minutesFor':ml if side=='left' else mr,'minutesAgainst':mr if side=='left' else ml}
        resolved[(f['matchRowId'],stage)].append(value)
    accepted=[]
    for items in resolved.values():
        # One stats panel and one corroborating scoreboard may be merged; two
        # independent takes of the same kind or contradictory scores require review.
        if len(items)==1:
            accepted.extend(items);continue
        if (len(items)==2 and len({v['kind'] for v in items})==2
                 and any(v['kind']=='team_panel' for v in items)
                 and items[0]['score']==items[1]['score'] and items[0]['clubSide']==items[1]['clubSide']):
            panel=next(v for v in items if v['kind']=='team_panel')
            board=next(v for v in items if v['kind']!='team_panel')
            accepted.append({**panel,**{k:board[k] for k in ('videoCut','videoTimeline') if k in board}})
        else:
            pending.extend({'reason':'multiple_takes_same_period','observation':v} for v in items)
    review_rows=[{'match':r['matchId'],'stage':r['stage'],'provider':'twitch','source':metadata['videoId'],'clubSide':r['clubSide'],
                  'team':r['metrics'],'players':[],'score':r['score'],'rival':r['rival'],'round':'partido','leg':'único',
                  **{k:r[k] for k in ('videoCut','videoTimeline') if k in r}} for r in accepted]
    return {'clubId':WABI,'sourceId':source_id,'accepted':accepted,'reviewRows':review_rows,'pending':pending,
            'state':'review_ready' if accepted else 'awaiting_evidence'}

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('metadata',type=Path);p.add_argument('extraction',type=Path)
    a=p.parse_args()
    print(json.dumps(resolve(json.loads(a.metadata.read_text()),json.loads(a.extraction.read_text())),ensure_ascii=False,indent=2,allow_nan=False))
