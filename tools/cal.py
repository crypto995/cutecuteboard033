"""구글 캘린더 비공개 iCal 주소에서 이번 주 아이 일정만 골라 events.json으로 저장해요.

- 주소는 GitHub 저장소의 Actions 비밀값 ICAL_URL에서만 읽어요. 화면이나 기록에 주소를 찍지 않아요.
- 제목에 아이 이름이나 KID_WORDS에 있는 단어가 들어간 일정만 남겨요. 나머지 일정은 저장하지 않아요.
- 제목에 '알림장'이 들어간 일정은 메모 칸 글을 notes로 따로 담아요. 보드의 알림장 칸에 떠요.
- 바깥 라이브러리 없이 파이썬 기본 기능만 써요.
"""
import datetime as dt
import html
import json
import os
import re
import sys
import urllib.request
from zoneinfo import ZoneInfo

TZ = ZoneInfo('Asia/Seoul')
WORDS = [w.strip() for w in os.environ.get('KID_WORDS', '해인,연우,아이들,🥽').split(',') if w.strip()]
NOTE_WORD = '알림장'
PAGE = os.environ.get('PAGE_URL', '').rstrip('/')
DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']


def unfold(text):
    out = []
    for ln in text.replace('\r\n', '\n').replace('\r', '\n').split('\n'):
        if ln[:1] in (' ', '\t') and out:
            out[-1] += ln[1:]
        else:
            out.append(ln)
    return out


def plain(v):
    v = re.sub(r'(?i)<br\s*/?>|</p>|</div>|</li>', '\n', v)
    v = re.sub(r'(?i)<li[^>]*>', '\n- ', v)
    v = re.sub(r'<[^>]+>', '', v)
    return html.unescape(v)


def unescape(v):
    return re.sub(r'\\([\\;,nN])', lambda m: '\n' if m.group(1) in 'nN' else m.group(1), v)


def parse(text):
    evs, cur = [], None
    for ln in unfold(text):
        if ln == 'BEGIN:VEVENT':
            cur = {}
        elif ln == 'END:VEVENT':
            if cur is not None:
                evs.append(cur)
            cur = None
        elif cur is not None and ':' in ln:
            head, val = ln.split(':', 1)
            parts = head.split(';')
            name = parts[0].upper()
            params = {}
            for p in parts[1:]:
                if '=' in p:
                    k, v = p.split('=', 1)
                    params[k.upper()] = v.strip('"')
            cur.setdefault(name, []).append((params, val))
    return evs


def first(ev, name, default=None):
    v = ev.get(name)
    return v[0] if v else default


def when(params, val):
    """(값, 하루 종일 여부)를 돌려줘요. 시간은 서울 시간으로 바꿔요."""
    val = val.strip()
    if params.get('VALUE') == 'DATE' or re.fullmatch(r'\d{8}', val):
        return dt.date(int(val[:4]), int(val[4:6]), int(val[6:8])), True
    m = re.fullmatch(r'(\d{8})T(\d{6})(Z?)', val)
    if not m:
        raise ValueError('time')
    d, t, z = m.groups()
    naive = dt.datetime(int(d[:4]), int(d[4:6]), int(d[6:8]), int(t[:2]), int(t[2:4]), int(t[4:6]))
    if z:
        tz = dt.timezone.utc
    else:
        try:
            tz = ZoneInfo(params['TZID']) if 'TZID' in params else TZ
        except Exception:
            tz = TZ
    return naive.replace(tzinfo=tz).astimezone(TZ), False


def duration(s):
    m = re.fullmatch(r'([+-]?)P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?', s.strip())
    if not m:
        return None
    sign = -1 if m.group(1) == '-' else 1
    w, d, h, mi, se = (int(x or 0) for x in m.groups()[1:])
    return sign * dt.timedelta(weeks=w, days=d, hours=h, minutes=mi, seconds=se)


def rule_of(s):
    r = {}
    for p in s.split(';'):
        if '=' in p:
            k, v = p.split('=', 1)
            r[k.upper()] = v
    return r


def nth_weekday_ok(day, spec):
    """BYDAY 한 칸(예: TU, 2TU, -1FR)이 그 달 기준으로 day와 맞는지 봐요."""
    m = re.fullmatch(r'([+-]?\d+)?(MO|TU|WE|TH|FR|SA|SU)', spec)
    if not m or DAYS.index(m.group(2)) != day.weekday():
        return False
    if not m.group(1):
        return True
    n = int(m.group(1))
    if n > 0:
        return (day.day - 1) // 7 + 1 == n
    nxt = (day.replace(day=28) + dt.timedelta(days=4)).replace(day=1)
    last = nxt - dt.timedelta(days=1)
    return (last.day - day.day) // 7 + 1 == -n


def matches(rule, start_day, day):
    """반복 규칙이 day에 일정을 만드는지 봐요(횟수, 끝 날짜는 따로 봐요)."""
    if day < start_day:
        return False
    freq = rule.get('FREQ', '')
    iv = max(1, int(rule.get('INTERVAL', '1') or 1))
    byday = [x for x in rule.get('BYDAY', '').split(',') if x]
    bymd = [int(x) for x in rule.get('BYMONTHDAY', '').split(',') if x.lstrip('-').isdigit()]
    bymon = [int(x) for x in rule.get('BYMONTH', '').split(',') if x.isdigit()]
    if bymon and day.month not in bymon:
        return False
    if freq == 'DAILY':
        if byday and DAYS[day.weekday()] not in [b[-2:] for b in byday]:
            return False
        return (day - start_day).days % iv == 0
    if freq == 'WEEKLY':
        wkst = DAYS.index(rule.get('WKST', 'MO')) if rule.get('WKST', 'MO') in DAYS else 0
        days = [b[-2:] for b in byday] or [DAYS[start_day.weekday()]]
        if DAYS[day.weekday()] not in days:
            return False
        ws = lambda x: x - dt.timedelta(days=(x.weekday() - wkst) % 7)
        return ((ws(day) - ws(start_day)).days // 7) % iv == 0
    if freq == 'MONTHLY':
        if ((day.year - start_day.year) * 12 + day.month - start_day.month) % iv:
            return False
        if byday:
            return any(nth_weekday_ok(day, b) for b in byday)
        if bymd:
            nxt = (day.replace(day=28) + dt.timedelta(days=4)).replace(day=1)
            last = (nxt - dt.timedelta(days=1)).day
            return any(day.day == (x if x > 0 else last + 1 + x) for x in bymd)
        return day.day == start_day.day
    if freq == 'YEARLY':
        if (day.year - start_day.year) % iv:
            return False
        if byday and bymon:
            return any(nth_weekday_ok(day, b) for b in byday)
        months = bymon or [start_day.month]
        mdays = bymd or [start_day.day]
        return day.month in months and day.day in mdays
    return False


def occurrences(ev, lo, hi):
    """lo~hi 날짜 사이에 이 일정이 시작하는 시각들을 돌려줘요."""
    p, v = first(ev, 'DTSTART')
    start, allday = when(p, v)
    sday = start if allday else start.date()
    rr = first(ev, 'RRULE')
    if not rr:
        return [start], allday
    rule = rule_of(rr[1])
    until = None
    if 'UNTIL' in rule:
        try:
            u, uall = when({}, rule['UNTIL'])
            until = u if uall else u.date()
        except ValueError:
            pass
    count = int(rule['COUNT']) if rule.get('COUNT', '').isdigit() else None
    ex = set()
    for ep, evs in ev.get('EXDATE', []):
        for x in evs.split(','):
            try:
                t, a = when(ep, x)
                ex.add(t if a else t.replace(second=0, microsecond=0))
            except ValueError:
                pass
    out = []
    day = sday if count else max(sday, lo)
    n = 0
    while day < hi:
        if until and day > until:
            break
        if matches(rule, sday, day):
            n += 1
            if count and n > count:
                break
            occ = day if allday else dt.datetime.combine(day, start.timetz()).astimezone(TZ)
            key = occ if allday else occ.replace(second=0, microsecond=0)
            if day >= lo and key not in ex:
                out.append(occ)
        day += dt.timedelta(days=1)
    return out, allday


def build(text, now):
    today = now.date()
    ws = today - dt.timedelta(days=today.weekday())
    we = ws + dt.timedelta(days=7)
    lo = ws - dt.timedelta(days=13)
    evs = parse(text)
    moved = {}
    for e in evs:
        rid = first(e, 'RECURRENCE-ID')
        uid = first(e, 'UID', ({}, ''))[1]
        if rid:
            try:
                t, a = when(*rid)
                moved[(uid, t if a else t.replace(second=0, microsecond=0))] = True
            except ValueError:
                pass
    out, notes = [], []
    nlo, nhi = today - dt.timedelta(days=1), today + dt.timedelta(days=11)
    for e in evs:
        title = unescape(first(e, 'SUMMARY', ({}, ''))[1]).strip()
        is_note = NOTE_WORD in title
        if not title or not (is_note or any(w in title for w in WORDS)):
            continue
        if first(e, 'DTSTART') is None:
            continue
        uid = first(e, 'UID', ({}, ''))[1]
        cancelled = first(e, 'STATUS', ({}, ''))[1].upper() == 'CANCELLED'
        try:
            p, v = first(e, 'DTSTART')
            s0, allday = when(p, v)
            if first(e, 'DTEND'):
                e0, _ = when(*first(e, 'DTEND'))
                span = e0 - s0
            elif first(e, 'DURATION'):
                span = duration(first(e, 'DURATION')[1]) or dt.timedelta(hours=1)
            else:
                span = dt.timedelta(days=1) if allday else dt.timedelta(0)
            occ, allday = occurrences(e, nlo if is_note else lo, nhi if is_note else we)
        except (ValueError, KeyError):
            continue
        is_override = first(e, 'RECURRENCE-ID') is not None
        for s in occ:
            key = s if allday else s.replace(second=0, microsecond=0)
            if not is_override and (uid, key) in moved:
                continue
            if cancelled:
                continue
            if is_note:
                day = s if allday else s.date()
                if nlo <= day < nhi:
                    text = plain(unescape(first(e, 'DESCRIPTION', ({}, ''))[1])).strip()
                    if not text:
                        text = re.sub(r'^.*?알림장\s*[:：/-]?\s*', '', title).strip()
                    notes.append({'id': f'{uid}|{day.isoformat()}', 'title': title, 'day': day.isoformat(), 'text': text[:3000]})
                continue
            en = s + span
            if allday:
                if not (s < we and en > ws):
                    continue
                st, ed, k = {'date': s.isoformat()}, {'date': en.isoformat()}, s.isoformat()
            else:
                if not (s.date() < we and en.date() >= ws):
                    continue
                st, ed, k = {'dateTime': s.isoformat()}, {'dateTime': en.isoformat()}, int(s.timestamp() * 1000)
            out.append({'id': f'{uid}|{k}', 'summary': title, 'colorId': '', 'start': st, 'end': ed})
    out.sort(key=lambda x: x['start'].get('dateTime') or x['start'].get('date'))
    notes.sort(key=lambda x: x['day'])
    return {'wk': ws.isoformat(), 'at': int(now.timestamp() * 1000), 'events': out, 'notes': notes}


def previous(wk):
    if not PAGE:
        return None
    try:
        with urllib.request.urlopen(PAGE + '/events.json', timeout=20) as r:
            j = json.loads(r.read().decode('utf-8'))
        return j if j.get('wk') == wk and isinstance(j.get('events'), list) else None
    except Exception:
        return None


def fetch(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'routine-board'})
    with urllib.request.urlopen(req, timeout=40) as r:
        text = r.read().decode('utf-8', 'replace')
    if 'BEGIN:VCALENDAR' not in text:
        raise ValueError('not ical')
    return text


def main():
    dest = sys.argv[1]
    now = dt.datetime.now(TZ)
    ws = (now.date() - dt.timedelta(days=now.weekday())).isoformat()
    if len(sys.argv) > 2:
        texts = []
        for path in sys.argv[2:]:
            with open(path, encoding='utf-8') as f:
                texts.append(f.read())
        names = [str(i + 1) for i in range(len(texts))]
    else:
        texts, names = [], []
        for n, key in (('1', 'ICAL_URL'), ('2', 'ICAL_URL_2'), ('3', 'CALANDER_URL'), ('3', 'CALENDAR_URL'), ('3', 'CALANDAR_URL'), ('3', 'CALENDER_URL')):
            url = os.environ.get(key, '').strip()
            if not url:
                continue
            if n == '3':
                print('3번은 비밀값', key, '에서 읽어요')
            try:
                texts.append(fetch(url))
                names.append(n)
                low = url.lower()
                which = '그룹(가족 등) 캘린더' if 'group.calendar.google.com' in low else '개인 기본 캘린더' if ('%40gmail.com' in low or '@gmail.com' in low) else '다른 캘린더'
                print(n + '번 주소:', which, '/ 일정 전체', texts[-1].count('BEGIN:VEVENT'), '개')
            except Exception as e:
                print(n + '번 캘린더를 못 읽었어요:', type(e).__name__, getattr(e, 'code', ''))
                kind = ('비밀 주소' if '/private-' in url else '공개 주소' if '/public/' in url else '구글 캘린더 iCal 주소 모양이 아님')
                print(n + '번 주소 모양:', kind, '/ .ics로 끝남' if url.endswith('.ics') else '/ .ics로 안 끝남')
                texts.append(None)
                names.append(n)
        if not names:
            print('ICAL_URL 비밀값이 아직 없어요.')
    good = [(n, t) for n, t in zip(names, texts) if t is not None]
    if not good:
        res = previous(ws) or {'wk': ws, 'at': 0, 'events': []}
        res['err'] = 'no_calendar'
    else:
        res = {'wk': ws, 'at': int(now.timestamp() * 1000), 'events': [], 'notes': []}
        seen, nseen = set(), set()
        for n, t in good:
            part = build(t, now)
            print(n + '번 캘린더에서 이번 주 아이 일정', len(part['events']), '개, 알림장', len(part['notes']), '개')
            for x in part['notes']:
                if x['id'] not in nseen and (x['title'], x['day'], x['text']) not in nseen:
                    nseen.add(x['id'])
                    nseen.add((x['title'], x['day'], x['text']))
                    res['notes'].append(x)
            for e in part['events']:
                st = e['start'].get('dateTime') or e['start'].get('date')
                k1, k2 = e['id'], (e['summary'], st)
                if k1 in seen or k2 in seen:
                    continue
                seen.add(k1)
                seen.add(k2)
                res['events'].append(e)
        res['events'].sort(key=lambda x: x['start'].get('dateTime') or x['start'].get('date'))
        if len(good) < len(names):
            res['err'] = 'partial'
    with open(dest, 'w', encoding='utf-8') as f:
        json.dump(res, f, ensure_ascii=False)
    print('합쳐서 이번 주 아이 일정', len(res['events']), '개, 알림장', len(res.get('notes', [])), '개')


if __name__ == '__main__':
    main()
