"""Read team evidence from an authorized local video, not from platform URLs."""
from __future__ import annotations

import argparse
import csv
import difflib
import io
import json
import os
import re
import statistics
import subprocess
import tempfile
import unicodedata
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageOps

# Display labels from the Spanish 16:9 prototype. Identical semantic metrics
# share an ID; similar-looking statistics with different semantics do not.
METRICS = {
    'summary': {
        'posesion': 'possession_pct',
        'tiempo recup posesion seg': 'possession_recovery_seconds',
        'tiros': 'shots', 'goles esperados': 'xg', 'pases': 'passes_attempted',
        'entradas': 'tackles_attempted', 'entradas con exito': 'tackles_won_summary',
        'intercepciones': 'interceptions', 'paradas': 'saves',
        'rupturas linea def al hueco': 'breaks_through',
        'rupturas linea def por fuera': 'breaks_wide',
        'rupturas linea def por alto': 'breaks_over',
    },
    'shots': {
        'total de disparos': 'shots', 'a puerta': 'shots_on_target',
        'fuera': 'shots_off_target', 'bloqueados': 'shots_blocked',
        'dentro del area': 'shots_in_box', 'fuera del area': 'shots_outside_box',
        'cabezazo': 'headers',
    },
    'passing': {
        'total de pases': 'passes_attempted', 'completados': 'passes_completed',
        'interceptados': 'passes_intercepted_by_opponent', 'pase clave': 'key_passes',
        'rompelineas': 'line_breaking_passes', 'pase al hueco': 'through_passes',
        'centro': 'crosses', 'primer toque': 'first_touch_passes',
    },
    'defense': {
        'entradas normales': 'normal_tackles', 'entradas normales ganadas': 'normal_tackles_won',
        'entradas agresivas': 'aggressive_tackles', 'entradas agresivas ganadas': 'aggressive_tackles_won',
        'intercepciones': 'interceptions', 'bloqueos': 'blocks', 'despejes': 'clearances',
        'paradas': 'saves', 'duelos ofensivos ganados': 'offensive_duels_won',
        'duelos defensivos ganados': 'defensive_duels_won', 'duelos aereos ganados': 'aerial_duels_won',
        'duelos perdidos': 'duels_lost', 'tarjetas amarillas': 'yellow_cards',
        'tarjetas rojas': 'red_cards', 'faltas cometidas': 'fouls',
    },
}

PANEL_TABS = ('resumen', 'posesion', 'tiros', 'pases', 'defensa', 'eventos')
DECIMAL_METRICS = {'xg', 'possession_recovery_seconds'}
FRAMES_PER_PANEL = 7


def norm(s: str) -> str:
    s = ''.join(c for c in unicodedata.normalize('NFKD', s.lower()) if not unicodedata.combining(c))
    return ' '.join(re.findall('[a-z0-9]+', s))


def recognize(img: Image.Image, *args: str) -> str:
    payload = io.BytesIO()
    img.save(payload, format='PNG')
    if img.getextrema()[0] == img.getextrema()[1]:
        return ''
    try:
        result = subprocess.run(['tesseract', 'stdin', 'stdout', *args], input=payload.getvalue(),
                                capture_output=True, timeout=12, env={**os.environ,'OMP_THREAD_LIMIT':'1'})
    except subprocess.TimeoutExpired:
        return '' # missing observation, not a false zero or failed whole video
    if result.returncode == -8: # Tesseract can fail on a glyph-free crop.
        return ''
    result.check_returncode()
    return result.stdout.decode()


def bw(im: Image.Image, scale: int, threshold: int = 155) -> Image.Image:
    im = im.convert('L').resize((im.width * scale, im.height * scale)).point(
        lambda p: 0 if p >= threshold else 255)
    return im


def text(im: Image.Image, rect: tuple[int, int, int, int], *, whitelist: str = '') -> str:
    opts = ('-c', f'tessedit_char_whitelist={whitelist}') if whitelist else ()
    return recognize(ImageOps.expand(bw(im.crop(rect), 3), border=16, fill=255),
                     '--psm', '7', *opts).strip()


def support_panel(item: tuple[int, Path]) -> tuple[int, str, str] | None:
    second, path = item
    with Image.open(path) as im:
        header = norm(text(im, (361, 114, 912, 148)))
        if not any(w in header.split() for w in PANEL_TABS):
            return None
        clock = text(im, (610, 74, 672, 96), whitelist='0123456789:')
        # End-of-half clocks are candidates; match and phase need corroboration.
        if stage_for_clock(clock) is None:
            return None
        # Treat clock and visible score together as a candidate match signature.
        score = text(im, (587, 29, 695, 72), whitelist='0123456789:')
        if not re.fullmatch(r'\d{1,2}\s*:\s*\d{1,2}', score):
            return None
        if not re.search(r'[a-z]{3}', header):
            return None
        return second, clock, re.sub(r'\s+', '', score)


def body_rows(im: Image.Image) -> list[tuple[str, int]]:
    crop = bw(im.crop((510, 155, 777, 654)), 3, 150)
    tsv = recognize(crop, '--psm', '6', 'tsv')
    words = defaultdict(list)
    for row in csv.DictReader(io.StringIO(tsv), delimiter='\t'):
        if row.get('level') != '5' or not row.get('text'):
            continue
        key = tuple(row[k] for k in ('block_num', 'par_num', 'line_num'))
        words[key].append((row['text'], (int(row['top']) + int(row['height'])/2) / 3 + 155))
    return [(norm(' '.join(t for t, _ in group)), round(statistics.median(y for _, y in group)))
            for group in words.values()]


def panel_for(labels: set[str]) -> str | None:
    if 'goles esperados' in labels and ('tiros' in labels or 'pases' in labels):
        return 'summary'
    if 'pases totales' in labels and 'total de pases' in labels:
        return 'passing'
    if 'defensa general' in labels and 'entradas normales' in labels:
        return 'defense'
    if 'tiros totales' in labels and 'total de disparos' in labels:
        return 'shots'
    # Summary is scrollable: its bottom segment contains the three break labels.
    if sum('rupturas linea def' in key for key in labels) >= 2 and 'tarjetas rojas' in labels:
        return 'summary'
    return None


def key_for(label: str, panel: str) -> str | None:
    options = METRICS[panel]
    if label in options:
        return options[label]
    # Do not map a short word or an unclear subtype onto a metric.
    matches = sorted((difflib.SequenceMatcher(None, label, name).ratio(), name)
                     for name in options if min(len(name), len(label)) >= 8)
    if matches and matches[-1][0] >= .90 and (len(matches) == 1 or matches[-1][0]-matches[-2][0] > .07):
        return options[matches[-1][1]]
    return None


def number(raw: str, key: str) -> float | int | None:
    raw = raw.strip()
    if not re.fullmatch(r'\d{1,3}(?:[,.]\d{1,2})?', raw):
        return None
    if key not in DECIMAL_METRICS and not raw.isdigit():
        return None
    # A missing decimal separator on xG is an OCR miss, not a hundredfold value.
    if key == 'xg' and not re.fullmatch(r'\d{1,2}[,.]\d{2}', raw):
        return None
    result = int(raw) if raw.isdigit() else float(raw.replace(',', '.'))
    if key == 'possession_pct' and result > 100 or key == 'xg' and result > 40:
        return None
    return result


def read_value(im: Image.Image, y: int, right: bool, key: str) -> float | int | None:
    x1, x2 = (790, 839) if right else (442, 490)
    hits = []
    for threshold in (150, 178):
        crop = im.crop((x1, y - 11, x2, y + 10))
        crop = ImageOps.expand(bw(crop, 4, threshold), border=18, fill=255)
        raw = recognize(crop, '--psm', '7', '-c', 'tessedit_char_whitelist=0123456789,.').strip()
        n = number(raw, key)
        if n is not None:
            hits.append(n)
    return hits[0] if hits and len(set(hits)) == 1 else None


def inspect_body(item: tuple[int, Path]) -> tuple[int, str, list[tuple[str, int]]] | None:
    sec, frame = item
    with Image.open(frame) as im:
        rows = body_rows(im)
    panel = panel_for({k for k, _ in rows})
    if panel:
        return sec, panel, [(key, y) for k, y in rows if (key := key_for(k, panel))]
    return None


def scan_frame(item) -> list[dict]:
    second, panel, rows, path = item
    with Image.open(path) as im:
        results = []
        for field, y in rows:
            a, b = read_value(im, y, False, field), read_value(im, y, True, field)
            if a is not None and b is not None:
                if field == 'possession_pct' and a+b != 100:
                    continue
                results.append({'second':second, 'panel':panel,'metric':field,'left':a,'right':b})
        return results


def consensus(rows: list[dict]) -> tuple[list[dict], list[str]]:
    groups = defaultdict(list)
    for row in rows:
        groups[row['metric']].append(row)
    confirmed, disputed = [], []
    for k, candidates in sorted(groups.items()):
        pairs = {(r['left'], r['right']) for r in candidates}
        if len(pairs) > 1:
            disputed.append(k)
        elif len({r['second'] for r in candidates}) >= 2:
            a, b = next(iter(pairs))
            confirmed.append({'metric':k,'left':a,'right':b,
                              'observations':[{'second':r['second'],'panel':r['panel']} for r in candidates]})
    return confirmed, disputed


def stage_for_clock(clock: str) -> str | None:
    if re.fullmatch(r'4[5-9]:[0-5][0-9]', clock):
        return 'half_time_candidate'
    if re.fullmatch(r'(?:9[0-9]|10[0-5]):[0-5][0-9]', clock):
        return 'full_time_candidate'
    return None


def group_screen_runs(candidates, max_gap=8, max_span=65):
    """Do not combine equal scores across separate portions of a recording."""
    groups = []
    for second, clock, score in sorted(candidates):
        if not groups or groups[-1][-1][1:] != (clock, score) or (
            second - groups[-1][-1][0] > max_gap or second - groups[-1][0][0] > max_span
        ):
            groups.append([])
        groups[-1].append((second, clock, score))
    return [g for g in groups if len(g) >= 2]


def screen_identity(path: Path) -> tuple[str, str] | None:
    # The names flank the fixed 16:9 EA stats header. OCR is deliberately
    # conservative: fuzzy names and abbreviations cannot confirm a match.
    with Image.open(path) as im:
        left = norm(text(im, (275, 29, 584, 72)))
        right = norm(text(im, (697, 29, 1000, 72)))
    if not left or not right or left == right or len(left) > 80 or len(right) > 80:
        return None
    return left, right


def stable_identity(readings) -> tuple[str, str] | None:
    votes = [r for r in readings if r is not None]
    return votes[0] if len(votes) >= 2 and len(set(votes)) == 1 else None

def analyze_all(video: Path) -> dict:
    if not video.is_file():
        raise ValueError('Provide a local file obtained with the owner/platform authorization.')
    info = subprocess.run(['ffprobe','-v','error','-show_entries','format=duration:stream=width,height',
                           '-select_streams','v:0','-of','json',str(video.resolve())],
                           capture_output=True,check=True,timeout=12)
    meta = json.loads(info.stdout)
    stream = meta['streams'][0]
    duration = float(meta['format']['duration'])
    if not 0 < duration <= 6 * 3600:
        raise ValueError('The recording must be no more than six hours.')
    if not .99 <= (stream['width']/stream['height'])/(16/9) <= 1.01:
        raise ValueError('Pilot expects a full-width 16:9 capture, not a vertical repost.')
    from scoreboard import read_frame, stable_scoreboards
    found = []
    scoreboard_reads = {}
    # Read in bounded chunks with overlap, so a pause at a boundary is scanned whole.
    for offset in range(0, int(duration)+1, 150):
        with tempfile.TemporaryDirectory(prefix='convosquad-team-') as tmp:
            subprocess.run(['ffmpeg','-hide_banner','-v','error','-nostdin','-threads','2',
                            '-ss',str(offset),'-i',str(video.resolve()),'-t','216',
                            '-map','0:v:0','-vf','fps=1:start_time=0,scale=1280:720','-q:v','3',
                            '-start_number',str(offset),f'{tmp}/%05d.jpg'],
                           stdout=subprocess.DEVNULL,check=True,timeout=120)
            frames = {int(p.stem): p for p in Path(tmp).glob('*.jpg')}
            with ThreadPoolExecutor(5) as pool:
                new_frames = [(sec,path) for sec,path in sorted(frames.items()) if sec not in scoreboard_reads]
                for (sec,_),reading in zip(new_frames,pool.map(read_frame,new_frames)):
                    scoreboard_reads[sec]=reading
                signatures = [r for r in pool.map(support_panel, sorted(frames.items())) if r]
                for group in group_screen_runs(signatures):
                    start_second, clock, score = group[0]
                    if start_second >= offset+150 and duration > offset+150:
                        continue
                    if any(clock==x['gameClock'] and score==x['score'] and
                           group[0][0]<=x['endSecond'] and group[-1][0]>=x['startSecond'] for x in found):
                        continue
                    panels = [r for r in pool.map(inspect_body, [(sec,frames[sec]) for sec,_,_ in group]) if r]
                    by_panel = defaultdict(list)
                    for sec,panel,rows in panels:
                        by_panel[panel].append((sec,panel,rows,frames[sec]))
                    chosen = []
                    for items in by_panel.values():
                        if len(items)>FRAMES_PER_PANEL:
                            items=[items[round(i*(len(items)-1)/(FRAMES_PER_PANEL-1))] for i in range(FRAMES_PER_PANEL)]
                        chosen.extend(items)
                    metrics, disputed = consensus([x for part in pool.map(scan_frame, chosen) for x in part])
                    if metrics:
                        identity = stable_identity(pool.map(screen_identity, [frames[sec] for sec,_,_ in group[:5]]))
                        found.append({**({'leftTeam':identity[0],'rightTeam':identity[1]} if identity else {}),'stage': stage_for_clock(clock),'gameClock':clock,'score':score,
                                      'startSecond':group[0][0],'endSecond':group[-1][0],
                                      'metrics':metrics,'disputed':disputed,'screens':sorted(by_panel)})
    return {'schemaVersion':1,'observations':found+stable_scoreboards(scoreboard_reads.values())}


def analyze(video: Path) -> dict:
    all_reads = analyze_all(video)
    if len(all_reads['observations']) != 1:
        return {'schemaVersion':1,'stage':'unresolved','metrics':[],'disputed':[]}
    return {'schemaVersion':1,**all_reads['observations'][0]}


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('video', type=Path)
    ap.add_argument('--all', action='store_true', help='Return each distinct screen sequence separately.')
    args = ap.parse_args()
    print(json.dumps((analyze_all if args.all else analyze)(args.video),ensure_ascii=False,indent=2))
