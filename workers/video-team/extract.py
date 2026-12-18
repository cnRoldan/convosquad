"""Read team evidence from an authorized local video, not from platform URLs."""
from __future__ import annotations

import argparse
import csv
import difflib
import io
import json
import re
import statistics
import subprocess
import tempfile
import unicodedata
from collections import Counter, defaultdict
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
    result = subprocess.run(['tesseract', 'stdin', 'stdout', *args], input=payload.getvalue(),
                            capture_output=True, timeout=12)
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
        # Only a half-time candidate; no automatic assertion of full time.
        if not re.fullmatch(r'4[5-9]:[0-5][0-9]', clock):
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


def analyze(video: Path) -> dict:
    if not video.is_file():
        raise ValueError('Provide a local file obtained with the owner/platform authorization.')
    with tempfile.TemporaryDirectory(prefix='convosquad-team-') as tmp:
        # Bounded offline pilot: one source segment no longer than 180 seconds.
        # Fail rather than silently presenting the first segment as the full input.
        info = subprocess.run(['ffprobe','-v','error','-show_entries','format=duration:stream=width,height',
                           '-select_streams','v:0','-of','json',str(video.resolve())],
                           capture_output=True,check=True,timeout=12)
        meta = json.loads(info.stdout)
        video_stream = meta['streams'][0]
        if float(meta['format']['duration']) > 180:
            raise ValueError('Offline pilot accepts a source segment of at most 180 seconds.')
        w, h = video_stream['width'], video_stream['height']
        if not .99 <= (w/h)/(16/9) <= 1.01:
            raise ValueError('Pilot expects a full-width 16:9 capture, not a vertical repost.')
        subprocess.run(['ffmpeg','-hide_banner','-v','error','-nostdin','-threads','2','-i',str(video.resolve()),
                        '-map','0:v:0','-vf','fps=1:start_time=0,scale=1280:720','-q:v','3',
                        '-start_number','0',f'{tmp}/%03d.jpg'],
                       stdout=subprocess.DEVNULL,check=True,timeout=60)
        frames = {int(p.stem): p for p in Path(tmp).glob('*.jpg')}
        with ThreadPoolExecutor(5) as pool:
            candidates = [r for r in pool.map(support_panel, sorted(frames.items())) if r]
            signatures = Counter((clock, score) for _, clock, score in candidates)
            if len(signatures) != 1 or not signatures or max(signatures.values()) < 2:
                return {'schemaVersion':1,'stage':'unresolved','metrics':[],'disputed':[]}
            clock, score = next(iter(signatures))
            panels = [r for r in pool.map(inspect_body, [(sec,frames[sec]) for sec,_,_ in candidates]) if r]
            # One tight window around the observed game clock. Never join separated
            # sequences simply because two matches happened to have the same score.
            if panels and panels[-1][0]-panels[0][0] > 65:
                return {'schemaVersion':1,'stage':'unresolved','metrics':[],'disputed':[]}
            by_panel = defaultdict(list)
            for s,p,f in panels:
                by_panel[p].append((s,p,f,frames[s]))
            selected = []
            for items in by_panel.values():
                if len(items)>FRAMES_PER_PANEL:
                    items=[items[round(i*(len(items)-1)/(FRAMES_PER_PANEL-1))] for i in range(FRAMES_PER_PANEL)]
                selected.extend(items)
            out = [x for part in pool.map(scan_frame, selected) for x in part]
    metrics, disputed = consensus(out)
    return {'schemaVersion':1,'stage':'half_time_candidate','gameClock':clock,'score':score,
            'metrics':metrics,'disputed':disputed,'screens':sorted(by_panel)}


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('video', type=Path)
    args = ap.parse_args()
    print(json.dumps(analyze(args.video),ensure_ascii=False,indent=2))
