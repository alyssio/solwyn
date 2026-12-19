"""Judge ElevenLabs voices from their free library preview clips (no credits spent).

Usage (from the project folder):
    tools/.venv/Scripts/python tools/voice-check.py tools/voices-current.json
    tools/.venv/Scripts/python tools/voice-check.py candidates.json --refresh

The input is a JSON list of voices, each with at least "voice_id" and "preview_url"
(the public preview clip from the ElevenLabs voice library; look these up with a read-only
voice library search, e.g. the ElevenLabs MCP). Optional: "role", "name", "gender" ("male"/"female").

For each clip it measures, locally:
  - pitch variation (flat vs expressive), in semitones of spread around the speaker's own pitch
  - loudness of the speech, in dB below full scale (too quiet?)
  - speaking speed (estimated words per minute) and pauses per minute (rushing?)
and flags voices that look robotic, too quiet or rushed.

Optional: if a Gemini API key is set, each clip is also sent to Gemini for a one-line
description (tone, emotion, naturalness, AI-sounding or not). The key is read from the
GEMINI_API_KEY environment variable, or from the file %USERPROFILE%\\.config\\solwyn\\gemini-key.txt.
It is never printed, logged or written anywhere else. No key: that step is skipped.

Setup once:  python -m venv tools/.venv
             tools/.venv/Scripts/python -m pip install -r tools/requirements-voice.txt
"""
import argparse
import base64
import json
import math
import os
import pathlib
import sys
import urllib.error
import urllib.request

import numpy as np
import parselmouth
import soundfile as sf

HERE = pathlib.Path(__file__).resolve().parent
CACHE = HERE / '.voice-cache'
UA = {'User-Agent': 'voice-check/1.0'}

# Thresholds for read speech (character dialogue / narration).
FLAT_ST = 2.0        # pitch spread below this (semitones) sounds flat
LIVELY_ST = 3.5      # above this sounds very expressive
QUIET_DB = -26.0     # speech level below this (dBFS) is quiet
FAST_WPM = 190       # faster than this sounds rushed
SLOW_WPM = 120       # slower than this sounds dragging
FEW_PAUSES = 0.05    # pausing less than 5% of the time: runs words together
MANY_PAUSES = 0.35   # pausing more than 35% of the time: halting


def download(v, refresh):
    CACHE.mkdir(exist_ok=True)
    path = CACHE / f"{v['voice_id']}.mp3"
    if path.exists() and path.stat().st_size > 1000 and not refresh:
        return path
    req = urllib.request.Request(v['preview_url'], headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        path.write_bytes(r.read())
    return path


def analyse(path, gender=''):
    data, sr = sf.read(str(path), always_2d=True)
    mono = data.mean(axis=1).astype(np.float64)
    snd = parselmouth.Sound(mono, sampling_frequency=sr)
    dur = snd.get_total_duration()

    # Loudness: energy-weighted level of the frames that contain speech.
    frame = int(sr * 0.03)
    n = len(mono) // frame
    rms = np.sqrt(np.mean(mono[: n * frame].reshape(n, frame) ** 2, axis=1) + 1e-12)
    db = 20 * np.log10(rms)
    speech = db > db.max() - 35
    level = 10 * np.log10(np.mean(rms[speech] ** 2) + 1e-12)
    peak = 20 * np.log10(np.abs(mono).max() + 1e-12)

    # Pitch (Praat), with a range suited to the voice.
    lo, hi = (65, 300) if gender == 'male' else (100, 500) if gender == 'female' else (70, 450)
    pitch = snd.to_pitch_ac(time_step=0.01, pitch_floor=lo, pitch_ceiling=hi)
    f0 = pitch.selected_array['frequency']
    voiced = f0[f0 > 0]
    med = float(np.median(voiced)) if len(voiced) else 0.0
    st = 12 * np.log2(voiced / med) if med else np.array([0.0])
    spread = float(np.std(st))
    rng = float(np.percentile(st, 95) - np.percentile(st, 5)) if len(st) > 10 else 0.0

    # Syllable nuclei and pauses (after de Jong & Wempe, 2009).
    inten = snd.to_intensity(minimum_pitch=50, time_step=0.01)
    iv = inten.values[0]
    it = inten.xs()
    thr = np.percentile(iv, 99) - 25
    # Pauses: below a level between the clip's noise floor and its speech (handles room noise).
    p5, p99 = np.percentile(iv, 5), np.percentile(iv, 99)
    sounding = iv > max(thr, p5 + 0.45 * (p99 - p5))
    idx = np.where(sounding)[0]
    start, end = (it[idx[0]], it[idx[-1]]) if len(idx) else (0.0, dur)
    pauses, pause_time, run = 0, 0.0, 0
    for i in range(idx[0] if len(idx) else 0, (idx[-1] + 1) if len(idx) else 0):
        if not sounding[i]:
            run += 1
        else:
            if run * 0.01 >= 0.25:
                pauses += 1
                pause_time += run * 0.01
            run = 0
    peaks = [i for i in range(1, len(iv) - 1) if iv[i] > thr and iv[i] >= iv[i - 1] and iv[i] > iv[i + 1]]
    nuclei, last = [], None
    for p in peaks:
        f = pitch.get_value_at_time(it[p])
        if not f or math.isnan(f):
            continue
        if last is not None and iv[last:p + 1].min() > min(iv[last], iv[p]) - 2:
            if iv[p] > iv[last]:
                nuclei[-1] = p
                last = p
            continue
        nuclei.append(p)
        last = p
    span = max(end - start, 0.1)
    phon = max(span - pause_time, 0.1)
    syl_rate = len(nuclei) / span
    art_rate = len(nuclei) / phon
    wpm = syl_rate / 1.45 * 60            # English averages about 1.45 syllables per word
    ppm = pauses / span * 60
    gaps = np.diff([it[i] for i in nuclei]) if len(nuclei) > 2 else np.array([0.0])
    gaps = gaps[gaps < 0.5]               # within phrases only
    rhythm_cv = float(np.std(gaps) / np.mean(gaps)) if len(gaps) > 3 and np.mean(gaps) > 0 else 0.0

    flags = []
    if spread < FLAT_ST:
        flags.append('flat pitch')
    if level < QUIET_DB:
        flags.append('quiet')
    if wpm > FAST_WPM or art_rate > 6.0:
        flags.append('rushed')
    share = round(pause_time / span, 2)
    if span >= 6 and share < FEW_PAUSES:
        flags.append('few pauses')
    if spread < FLAT_ST and (rhythm_cv and rhythm_cv < 0.35 or (span >= 6 and share < FEW_PAUSES)):
        flags.append('may sound robotic')
    return {
        'seconds': round(dur, 1), 'level_db': round(level, 1), 'peak_db': round(peak, 1),
        'median_hz': round(med), 'pitch_spread_st': round(spread, 2), 'pitch_range_st': round(rng, 1),
        'wpm': round(wpm), 'articulation_syl_s': round(art_rate, 2), 'pauses_per_min': round(ppm, 1),
        'pauses': pauses, 'pause_share': round(pause_time / span, 2), 'speech_seconds': round(span, 1), 'rhythm_cv': round(rhythm_cv, 2), 'flags': flags,
    }


def plain(m):
    p = m['pitch_spread_st']
    pitch = 'flat' if p < FLAT_ST else 'very expressive' if p >= LIVELY_ST else 'expressive' if p >= 2.7 else 'some variation'
    loud = 'quiet' if m['level_db'] < QUIET_DB else 'loud' if m['level_db'] > -12 else 'normal'
    pace = 'fast' if m['wpm'] > FAST_WPM else 'slow' if m['wpm'] < SLOW_WPM else 'steady'
    sh = m['pause_share']
    pz = 'few pauses' if sh < FEW_PAUSES else 'lots of pauses' if sh > MANY_PAUSES else 'natural pauses'
    return {
        'pitch': f"{pitch} ({p:.1f} st)",
        'loudness': f"{loud} ({m['level_db']:.0f} dB)",
        'pace': f"{pace}, ~{m['wpm']} wpm",
        'pauses': f"{pz} ({m['pauses']} in {m['speech_seconds']:.0f}s, {sh:.0%})" + (' short clip' if m['speech_seconds'] < 6 else ''),
    }


# ---------------- Gemini (optional) ----------------
def gemini_key():
    k = os.environ.get('GEMINI_API_KEY', '').strip()
    if k:
        return k
    f = pathlib.Path.home() / '.config' / 'solwyn' / 'gemini-key.txt'
    return f.read_text(encoding='utf-8').strip() if f.exists() else ''


def gemini_call(url, key, body=None):
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None,
                                 headers={**UA, 'x-goog-api-key': key, 'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=90) as r:
        return json.loads(r.read())


def gemini_model(key):
    if os.environ.get('GEMINI_MODEL'):
        return os.environ['GEMINI_MODEL']
    try:
        models = gemini_call('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', key).get('models', [])
        ok = [m['name'].split('/')[-1] for m in models
              if 'generateContent' in m.get('supportedGenerationMethods', [])
              and 'flash' in m['name'] and not any(x in m['name'] for x in ('lite', 'image', 'tts', 'live', 'exp', 'preview', 'audio'))]
        def ver(n):
            nums = [float(x) for x in __import__('re').findall(r'(\d+(?:\.\d+)?)', n)]
            return nums[0] if nums else 0
        if ok:
            return sorted(ok, key=ver)[-1]
    except Exception:
        pass
    return 'gemini-2.5-flash'


PROMPT = ('This is a short sample of a voice that will read character dialogue in an audio story. '
          'In ONE line of at most 30 words, describe its tone, the emotion it carries, how natural it sounds, '
          'and whether it sounds AI-generated. Format: tone; emotion; naturalness; AI-sounding: no/somewhat/yes.')


def gemini_describe(path, key, model):
    body = {'contents': [{'parts': [{'text': PROMPT},
                                    {'inline_data': {'mime_type': 'audio/mp3', 'data': base64.b64encode(path.read_bytes()).decode()}}]}],
            'generationConfig': {'temperature': 0.2, 'maxOutputTokens': 400}}
    try:
        r = gemini_call(f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent', key, body)
        parts = r['candidates'][0]['content']['parts']
        return ' '.join(p.get('text', '') for p in parts).strip().splitlines()[0]
    except urllib.error.HTTPError as e:
        return f'(Gemini error {e.code})'
    except Exception as e:
        return f'(Gemini failed: {type(e).__name__})'


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('voices', help='JSON list of voices with voice_id and preview_url')
    ap.add_argument('--refresh', action='store_true', help='download the preview clips again')
    ap.add_argument('--no-gemini', action='store_true', help='skip Gemini even if a key is set')
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding='utf-8')
    voices = json.loads(pathlib.Path(a.voices).read_text(encoding='utf-8'))
    key = '' if a.no_gemini else gemini_key()
    model = gemini_model(key) if key else ''
    print(f"Gemini: {'on (' + model + ')' if key else 'off (no GEMINI_API_KEY)'}", file=sys.stderr)

    rows = []
    for v in voices:
        if not v.get('preview_url'):
            rows.append({**v, 'error': 'no preview clip'})
            continue
        try:
            path = download(v, a.refresh)
            m = analyse(path, (v.get('gender') or '').lower())
            rows.append({**v, **m, 'plain': plain(m), 'gemini': gemini_describe(path, key, model) if key else ''})
        except Exception as e:
            rows.append({**v, 'error': f'{type(e).__name__}: {e}'})
        print('.', end='', file=sys.stderr, flush=True)
    print(file=sys.stderr)

    CACHE.mkdir(exist_ok=True)
    (CACHE / 'report.json').write_text(json.dumps(rows, indent=1), encoding='utf-8')
    head = '| Role | Voice | Pitch | Loudness | Pace | Pauses | Flags |' + (' Gemini |' if key else '')
    print(head)
    print('|' + '---|' * (head.count('|') - 1))
    for r in rows:
        name = __import__('re').split(r' [-–—] ', r.get('name') or r['voice_id'])[0].strip()
        if 'error' in r:
            print(f"| {r.get('role', '')} | {name} | {r['error']} |")
            continue
        p = r['plain']
        line = f"| {r.get('role', '')} | {name} | {p['pitch']} | {p['loudness']} | {p['pace']} | {p['pauses']} | {', '.join(r['flags']) or 'none'} |"
        print(line + (f" {r['gemini']} |" if key else ''))


if __name__ == '__main__':
    main()
