#!/usr/bin/env python3
"""관내 내신 현황 시트(구글 시트, 링크 공개)를 CSV로 받아 참고 페이지용 JSON을 만든다.

- 공개 허용 열만 가져온다(사용자 지정 2026-12-08): 교번, 학교명, 교사 수, 유치원 내신 희망.
  전입 가능 수는 2026-12-09부터 비공개(사용자 지시).
  그 밖의 열(만기, 내신 희망, 유예, 교장·교감, 근평, 비교과 등)은 절대 옮기지 않는다.
- 사용: python3 scripts/update_status.py [CSV파일] > status/data.json
  CSV 파일을 안 주면 시트에서 바로 내려받는다.
"""
import csv, io, json, re, sys, urllib.request
from datetime import datetime, timezone, timedelta

SHEET_ID = '1CFsJ-jEIRdnmExw66v6PjDyReCL7W5KFwULdE3R958s'
URL = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/export?format=csv&gid=0'

# 헤더 이름(줄바꿈·공백 제거 후 앞부분)으로 열을 찾는다. 열 순서가 바뀌어도 동작.
COLS = {
    'no': '교번', 'name': '학교명', 'teachers': '교사수',
    'kinder': '유치원',
}

def norm(s):
    return re.sub(r'\s+', '', s or '')

def num_pair(s):
    """'5(8)' -> (5, 8), '7' -> (7, 7), '' -> (None, None)"""
    s = norm(s)
    m = re.match(r'^(-?\d+)(?:\((-?\d+)\)?)?', s)
    if not m:
        return None, None
    a = int(m.group(1)); b = int(m.group(2)) if m.group(2) else a
    return a, b

def find_no_by_position(rows, hi, name_col):
    """'교번' 제목이 지워진 경우: 학교명 바로 왼쪽 열이 제목은 비고 값은 모두 번호일 때만 교번으로 본다."""
    j = name_col - 1
    if j < 0 or norm(rows[hi][j]):
        return None
    vals = [norm(r[j]) for r in rows[hi + 1:] if len(r) > name_col and norm(r[name_col])]
    return j if vals and all(re.fullmatch(r'\d+', v) for v in vals) else None

def main():
    if len(sys.argv) > 1:
        text = open(sys.argv[1], encoding='utf-8-sig').read()
    else:
        req = urllib.request.Request(URL, headers={'User-Agent': 'naesinseo-status-bot'})
        text = urllib.request.urlopen(req, timeout=60).read().decode('utf-8-sig')
    rows = list(csv.reader(io.StringIO(text)))
    hi = next(i for i, r in enumerate(rows) if any(norm(c) == '학교명' for c in r))
    head = [norm(c) for c in rows[hi]]
    idx = {}
    for k, key in COLS.items():
        for j, h in enumerate(head):
            if h.startswith(key) or (k == 'teachers' and h.startswith('현원')):
                idx[k] = j; break
        else:
            if k == 'no':
                j = find_no_by_position(rows, hi, head.index('학교명'))
                if j is not None:
                    idx[k] = j
                    continue
            sys.exit(f'열을 찾지 못함: {key}')
    get = lambda r, k: (r[idx[k]].strip() if idx[k] < len(r) else '')
    out = []
    for r in rows[hi + 1:]:
        name = get(r, 'name')
        if not name:
            continue
        kinder = get(r, 'kinder')
        out.append({
            'no': get(r, 'no'), 'name': name,
            'teachers': get(r, 'teachers'),
            'kinder': kinder,
            'filled': bool(get(r, 'teachers')),
        })
    kst = timezone(timedelta(hours=9))
    json.dump({'updated': datetime.now(kst).strftime('%Y-%m-%d %H:%M'), 'schools': out},
              sys.stdout, ensure_ascii=False, indent=1)
    sys.stdout.write('\n')

if __name__ == '__main__':
    main()
