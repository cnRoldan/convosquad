"""Conservative OCR adapter for FC 27's Spanish pause and FINAL overlays.

These are not full statistical panels. Abbreviations from the final overlay
must be independently confirmed in the trusted fixture manifest before use.
The adapter never manufactures player names or metrics from a goal card.
"""
import re
from collections import defaultdict
from PIL import Image, ImageOps, ImageStat
from extract import norm, recognize, bw, text

def dark_text(im, rect, whitelist='', psm='7', threshold=135):
    crop = ImageOps.invert(bw(im.crop(rect), 4, threshold))
    # Trim large empty margins: small goal-count labels may otherwise be
    # discarded by Tesseract as an empty line after video compression.
    bounds=ImageOps.invert(crop).getbbox()
    if bounds is None:return ''
    crop = ImageOps.expand(crop.crop(bounds), border=16, fill=255)
    options = ('-c',f'tessedit_char_whitelist={whitelist}') if whitelist else ()
    return recognize(crop,'--psm',psm,*options).strip()

def digits(s):
    return int(s) if re.fullmatch(r'\d{1,2}',s) else None

def score_pair(s):
    m=re.fullmatch(r'(\d{1,2})\s*[-:]\s*(\d{1,2})',s.strip())
    return (int(m[1]),int(m[2])) if m else None

def light(im, rect):
    return ImageStat.Stat(im.crop(rect).convert('L')).mean[0]

def minute_list(raw, score):
    # Tesseract should preserve the minute mark; bare numbers might be card
    # ratings or UI text. All goals must have a minute or the timeline is omitted.
    values=[int(x) for x in re.findall(r"(?<!\d)([1-9]\d{0,2})\s*['’′](?!\d)",raw)]
    if len(values)!=score or any(x>130 for x in values):
        return None
    return sorted(values)

def read_frame(item):
    second,path=item
    with Image.open(path) as im:
        # Final lower-third: black title over white team/score ribbon. Its
        # contrast is a cheap reject for almost all gameplay frames.
        if light(im,(515,533,765,577))<75 and light(im,(390,597,891,645))>170:
            if norm(text(im,(579,540,718,568)))=='final':
                a=norm(dark_text(im,(411,602,487,640),'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'))
                b=norm(dark_text(im,(805,602,880,640),'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'))
                l=digits(dark_text(im,(564,599,607,645),'0123456789'))
                r=digits(dark_text(im,(674,599,719,645),'0123456789'))
                if a and b and a!=b and len(a)<=5 and len(b)<=5 and l is not None and r is not None:
                    # Goal cards may not show all scorers on large scorelines.
                    # A strictly complete apostrophe-delimited read is required.
                    ml=minute_list(dark_text(im,(35,652,384,683),"0123456789'’′ ", '7', 110),l) if l else []
                    mr=minute_list(dark_text(im,(894,652,1245,683),"0123456789'’′ ", '7', 110),r) if r else []
                    return {'second':second,'kind':'final_scoreboard','left':a,'right':b,'score':[l,r],
                            'minutesLeft':ml,'minutesRight':mr}
        # Pause menu: large "Continuar" heading and separate 45:00 in the
        # top-right ribbon. Exact full fixture names are required downstream.
        if light(im,(765,40,1200,83))<115:
            clock=text(im,(773,47,833,75),whitelist='0123456789:')
            if clock=='45:00' and norm(text(im,(94,105,279,140)))=='continuar':
                a=norm(text(im,(840,47,994,76)))
                b=norm(text(im,(1110,47,1211,76)))
                score=score_pair(text(im,(1034,47,1080,76),whitelist='0123456789-:'))
                if a and b and a!=b and score is not None:
                    return {'second':second,'kind':'half_time_scoreboard','left':a,'right':b,'score':list(score)}
    return None

def stable_scoreboards(reads):
    """Require two distinct frames; do not make a timeline from partial cards."""
    groups=[]
    for r in sorted((r for r in reads if r),key=lambda r:r['second']):
        signature=(r['kind'],r['left'],r['right'],tuple(r['score']))
        if not groups or groups[-1][0]!=signature or r['second']-groups[-1][1][-1]['second']>8 or r['second']-groups[-1][1][0]['second']>65:
            groups.append((signature,[]))
        groups[-1][1].append(r)
    results=[]
    for (kind,left,right,score),group in groups:
        seconds=sorted({r['second'] for r in group})
        if len(seconds)<2:continue
        row={'kind':kind,'leftTeam':left,'rightTeam':right,'score':':'.join(map(str,score)),
             'stage':'full_time_candidate' if kind=='final_scoreboard' else 'half_time_candidate',
             'startSecond':seconds[0],'endSecond':seconds[-1],'identitySeconds':seconds,'metrics':[]}
        complete=defaultdict(set)
        for r in group:
            ml,mr=r.get('minutesLeft'),r.get('minutesRight')
            if ml is not None and mr is not None and len(ml)==score[0] and len(mr)==score[1]:
                complete[(tuple(ml),tuple(mr))].add(r['second'])
        if len(complete)==1:
            (ml,mr),stamps=next(iter(complete.items()))
            if len(stamps)>=2:
                row['minutesLeft']=list(ml);row['minutesRight']=list(mr);row['minuteSeconds']=sorted(stamps)
        results.append(row)
    return results
