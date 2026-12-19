#!/usr/bin/env python3
"""NightOps v3.0.6 live QA — HQ reports period aggregation, real PDF, language match, demo history + TeamTab UI.

Usage: python3 scripts/qa_reports_v306.py [--url URL] [--out FILE]
"""
import argparse
import datetime
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

from playwright.sync_api import sync_playwright

CHROME = os.environ.get('CHROME_BIN', '/workspace/tools/bin/chrome-headless-shell')
ARGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage']
DL = '/workspace/downloads'
KST = datetime.timezone(datetime.timedelta(hours=9))


def rnd(n=8):
    import secrets, string
    return ''.join(secrets.choice(string.ascii_lowercase + string.digits) for _ in range(n))


def req(base, path, token=None, method='GET', body=None, auth=None):
    headers = {'user-agent': 'Mozilla/5.0'}
    if token:
        headers['x-np-token'] = token
    if auth:
        headers['Authorization'] = 'Bearer ' + auth
    data = None
    if body is not None:
        headers['content-type'] = 'application/json'
        data = json.dumps(body).encode()
    r = urllib.request.Request(base + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(r, timeout=120) as resp:
            raw = resp.read()
            hdr = {k.lower(): v for k, v in resp.headers.items()}
            try:
                return resp.status, hdr, json.loads(raw.decode('utf-8')) if raw[:1] in (b'{', b'[') else raw
            except Exception:
                return resp.status, hdr, raw
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            parsed = json.loads(raw.decode('utf-8'))
        except Exception:
            parsed = raw
        return e.code, {k.lower(): v for k, v in e.headers.items()}, parsed


def card(html_bytes, name):
    t = html_bytes.decode('utf-8', 'ignore') if isinstance(html_bytes, (bytes, bytearray)) else str(html_bytes)
    m = re.search(r'data-testid="report-%s">([^<]+)<' % name, t)
    return (m.group(1).strip() if m else None), t


def breakdown_sum(html_text, testid):
    """Sum the 3rd column (total cars) of each daily/weekly breakdown body row, excluding the total row."""
    m = re.search(r'data-testid="%s"[^>]*>.*?<tbody>(.*?)</tbody>' % testid, html_text, re.S)
    if not m:
        return None, 0
    total = 0
    n = 0
    for attrs, row in re.findall(r'<tr([^>]*)>(.*?)</tr>', m.group(1), re.S):
        if 'total' in attrs:
            continue
        cells = [re.sub(r'<[^>]+>', '', c).strip() for c in re.findall(r'<td[^>]*>(.*?)</td>', row, re.S)]
        if len(cells) >= 3:
            n += 1
            try:
                total += int(cells[2])
            except ValueError:
                pass
    return total, n


def breakdown_col_sum(html_text, testid, col_index, exclude_total=True):
    m = re.search(r'data-testid="%s"[^>]*>.*?<tbody>(.*?)</tbody>' % testid, html_text, re.S)
    if not m:
        return None
    total = 0
    for attrs, row in re.findall(r'<tr([^>]*)>(.*?)</tr>', m.group(1), re.S):
        if exclude_total and 'total' in attrs:
            continue
        cells = [re.sub(r'<[^>]+>', '', c).strip() for c in re.findall(r'<td[^>]*>(.*?)</td>', row, re.S)]
        if len(cells) > col_index:
            try:
                total += int(re.sub(r'[^0-9-]', '', cells[col_index]) or 0)
            except ValueError:
                pass
    return total


def att_summary(html_text):
    m = re.search(r'data-testid="report-attendance-summary"[^>]*>.*?<tbody>(.*?)</tbody>', html_text, re.S)
    out = {}
    if not m:
        return out
    for row in re.findall(r'<tr[^>]*>(.*?)</tr>', m.group(1), re.S):
        cells = [re.sub(r'<[^>]+>', '', c).strip() for c in re.findall(r'<td[^>]*>(.*?)</td>', row, re.S)]
        if len(cells) >= 4:
            out[cells[0]] = (int(re.sub(r'[^0-9]', '', cells[1]) or 0), int(re.sub(r'[^0-9]', '', cells[2]) or 0), int(re.sub(r'[^0-9]', '', cells[3]) or 0))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', default='https://nightops.useclasspilot.com')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'qa-reports-v306-results.json'))
    ap.add_argument('--no-ui', action='store_true')
    args = ap.parse_args()
    base = args.url
    R = {'url': base, 'timestamp': time.strftime('%Y-%m-%d %H:%M:%S'), 'checks': [], 'results': {}, 'screenshots': [], 'errors': []}
    passed = 0
    failed = 0

    def check(name, cond, detail=''):
        nonlocal passed, failed
        ok = bool(cond)
        if ok:
            passed += 1
        else:
            failed += 1
        R['checks'].append({'name': name, 'ok': ok, 'detail': str(detail)[:300]})
        print(('PASS' if ok else 'FAIL'), '-', name, ('| ' + str(detail)[:160]) if detail != '' else '')

    now_kst = datetime.datetime.now(KST)
    today = now_kst.date().isoformat()
    week_start = (now_kst.date() - datetime.timedelta(days=now_kst.weekday())).isoformat()
    week_end = (datetime.date.fromisoformat(week_start) + datetime.timedelta(days=6)).isoformat()
    month = today[:7]
    month_start = today[:8] + '01'

    # ── 1) demo manager: seeded history, distinct daily / weekly / monthly ──
    t0 = time.time()
    st, _, A = req(base, '/api/onboard', method='POST', body={'role': 'manager', 'name': '팀장님', 'lang': 'uz', 'demo': True, 'company': {}, 'building': {}})
    onboard_s = round(time.time() - t0, 2)
    tok = A['session']['token'] if isinstance(A, dict) and 'session' in A else ''
    R['results']['demoOnboardSeconds'] = onboard_s
    R['results']['demoShift'] = (A.get('shift') or {}).get('date') if isinstance(A, dict) else None
    check('demo: manager onboard succeeds with seeded data', st == 200 and bool(tok), st)
    check('demo: onboard stays fast (< 15s)', onboard_s < 15, f'{onboard_s}s')
    check('demo: today shift stays the active 5-car shift', A['shift']['date'] == today and len(A['jobs']) == 5 and all(j['status'] == 'queued' for j in A['jobs']),
          f"{A['shift']['date']} {len(A['jobs'])} jobs")

    st, _, team = req(base, '/api/team', tok)
    month_tot = (team.get('month') or {}).get('totals', {}) if isinstance(team, dict) else {}
    h30 = (team.get('history30') or {}).get('days', []) if isinstance(team, dict) else []
    check('demo: 30-day history seeded (>= 25 days) and month totals >= 600 cars', len(h30) >= 25 and month_tot.get('cars', 0) >= 600, f"days={len(h30)} month={month_tot}")
    check('demo: attendance & payroll settings seeded', len(team.get('attendance', {}).get('month', [])) >= 15 and team.get('payroll_settings', {}).get('monthly_rate') == 3000000,
          f"att={len(team.get('attendance', {}).get('month', []))} settings={team.get('payroll_settings')}")

    reps = {}
    for kind, q in (('daily', f'date={today}'), ('weekly', f'week={week_start}'), ('monthly', f'month={month}')):
        st, _, raw = req(base, f'/api/reports/{kind}.html?token={tok}&{q}&lang=uz')
        s_cars, t = card(raw, 'sum-cars')
        s_done, _ = card(raw, 'sum-done')
        s_rem, _ = card(raw, 'sum-remaining')
        s_avg, _ = card(raw, 'sum-avg')
        reps[kind] = {'cars': int(re.sub(r'[^0-9]', '', s_cars or '0') or 0), 'done': int(re.sub(r'[^0-9]', '', s_done or '0') or 0),
                      'remaining': int(re.sub(r'[^0-9]', '', s_rem or '0') or 0), 'avg': s_avg, 'status': st, 'html': t}
        print(f"  {kind}: cars={s_cars} done={s_done} remaining={s_rem} avg={s_avg}")
    R['results']['demoReports'] = {k: {kk: vv for kk, vv in v.items() if kk != 'html'} for k, v in reps.items()}
    check('demo daily = 5 cars (today active shift)', reps['daily']['cars'] == 5 and reps['daily']['done'] == 0, reps['daily'])
    check('demo weekly >= 150 cars and distinct from daily', reps['weekly']['cars'] >= 150 and reps['weekly']['cars'] != reps['daily']['cars'], reps['weekly']['cars'])
    check('demo monthly >= 600 cars and distinct from weekly/daily', reps['monthly']['cars'] >= 600 and reps['monthly']['cars'] not in (reps['daily']['cars'], reps['weekly']['cars']), reps['monthly']['cars'])

    # weekly: Daily breakdown table; monthly: Daily + Weekly breakdown tables
    wsum, wn = breakdown_sum(reps['weekly']['html'], 'report-daily-breakdown')
    check('weekly report has Daily breakdown table whose rows sum to the weekly total', wn >= 5 and wsum == reps['weekly']['cars'], f'rows={wn} sum={wsum}')
    msum, mn = breakdown_sum(reps['monthly']['html'], 'report-daily-breakdown')
    mwsum, mwn = breakdown_sum(reps['monthly']['html'], 'report-weekly-breakdown')
    check('monthly report has Daily breakdown table summing to monthly total', mn >= 12 and msum == reps['monthly']['cars'], f'rows={mn} sum={msum}')
    check('monthly report has Weekly breakdown table summing to monthly total', mwn >= 3 and mwsum == reps['monthly']['cars'], f'rows={mwn} sum={mwsum}')
    check('daily report has no period breakdown tables', 'report-daily-breakdown' not in reps['daily']['html'])

    # language match (uz) — report page + Uzbek labels + toolbar
    uz_w = reps['weekly']['html']
    check('uz report: Uzbek title & labels (no Korean UI text)', 'Haftalik operatsion hisobot' in uz_w and 'Kunlik natijalar' in uz_w and 'Haftalik xulosa' in uz_w
          and '주간 운영 보고서' not in uz_w and 'PDF로 저장' not in uz_w and '일별 실적' not in uz_w)
    check('uz report toolbar: Back + Download PDF + Print present', all(x in uz_w for x in ('data-testid="report-back"', 'data-testid="report-download-pdf"', 'data-testid="report-print"', '← Orqaga', 'PDF yuklab olish', 'Chop etish')))
    href_m = re.search(r'data-testid="report-download-pdf" href="([^"]+)"', uz_w)
    pdf_href = href_m.group(1).replace('&amp;', '&') if href_m else ''
    check('report HTML Download PDF link points at real .pdf endpoint with lang=uz', '/api/reports/weekly.pdf?' in pdf_href and 'lang=uz' in pdf_href, pdf_href[:120])

    st, _, ko_w = req(base, f'/api/reports/weekly.html?token={tok}&week={week_start}&lang=ko')
    ko_t = ko_w.decode('utf-8', 'ignore') if isinstance(ko_w, (bytes, bytearray)) else str(ko_w)
    check('ko report: Korean title & labels when lang=ko', '주간 운영 보고서' in ko_t and '일별 실적' in ko_t and 'PDF 다운로드' in ko_t and '← 뒤로' in ko_t and 'Haftalik operatsion hisobot' not in ko_t)

    # ── 2) real .pdf downloads (uz + ko, daily/weekly/monthly) ──
    try:
        import fitz  # PyMuPDF
    except Exception:
        fitz = None
    pdf_meta = {}
    for kind, q in (('daily', f'date={today}'), ('weekly', f'week={week_start}'), ('monthly', f'month={month}')):
        for lang in ('uz', 'ko'):
            st, hdr, raw = req(base, f'/api/reports/{kind}.pdf?token={tok}&{q}&lang={lang}')
            ct = hdr.get('content-type', '')
            cd = hdr.get('content-disposition', '')
            ok = st == 200 and ct.startswith('application/pdf') and 'attachment' in cd and f'filename="nightops-report-{kind}-' in cd \
                and isinstance(raw, (bytes, bytearray)) and raw[:5] == b'%PDF-' and raw.rstrip().endswith(b'%%EOF') and len(raw) > 30000
            txt = ''
            pages = 0
            if ok and fitz is not None:
                doc = fitz.open(stream=bytes(raw), filetype='pdf')
                pages = doc.page_count
                txt = doc[0].get_text()
                if kind == 'monthly' and lang == 'uz':
                    doc[0].get_pixmap(dpi=110).save(os.path.join(DL, 'nightops-report-monthly-uz.png'))
                    R['screenshots'].append(os.path.join(DL, 'nightops-report-monthly-uz.png'))
                doc.close()
            pdf_meta[f'{kind}-{lang}'] = {'status': st, 'ct': ct, 'cd': cd, 'bytes': len(raw) if isinstance(raw, (bytes, bytearray)) else 0, 'pages': pages}
            if kind == 'daily' and lang == 'uz':
                check(f'pdf {kind}/{lang}: 200 application/pdf attachment + valid %PDF- bytes', ok, f'{ct} | {cd} | {len(raw) if isinstance(raw,(bytes,bytearray)) else 0}B')
            if fitz is not None and ok:
                kword = {'uz': 'operatsion hisobot', 'ko': '운영 보고서'}[lang]
                label = {'uz': 'Kunlik natijalar', 'ko': '일별 실적'}[lang]
                if kind == 'daily':
                    expect_txt = 'NightOps' in txt and ('Bugungi xulosa' in txt if lang == 'uz' else '오늘의 요약' in txt)
                elif kind == 'weekly':
                    expect_txt = ('Kunlik natijalar' in txt if lang == 'uz' else '일별 실적' in txt)
                else:
                    expect_txt = ('Kunlik natijalar' in txt and 'Haftalik natijalar' in txt) if lang == 'uz' else ('일별 실적' in txt and '주별 실적' in txt)
                check(f'pdf {kind}/{lang}: embedded Korean/Uzbek text renders & breakdown table present', kword in txt and expect_txt, f'pages={pages} text_len={len(txt)}')
            if kind == 'monthly' and lang == 'uz' and isinstance(raw, (bytes, bytearray)):
                open(os.path.join(DL, 'nightops-report-monthly-uz.pdf'), 'wb').write(raw)
                R['screenshots'].append(os.path.join(DL, 'nightops-report-monthly-uz.pdf'))
        # xlsx / hwpx untouched and still valid zip
        st, _, x = req(base, f'/api/reports/{kind}.xlsx?token={tok}&{q}&lang=uz')
        st2, _, h = req(base, f'/api/reports/{kind}.hwpx?token={tok}&{q}&lang=uz')
        check(f'{kind}: xlsx + hwpx still valid (PK zip)', isinstance(x, (bytes, bytearray)) and x[:2] == b'PK' and isinstance(h, (bytes, bytearray)) and h[:2] == b'PK', f'{len(x)}/{len(h)}')
    R['results']['pdf'] = pdf_meta

    # ── 3) demo worker session also gets seeded history ──
    st, _, W = req(base, '/api/onboard', method='POST', body={'role': 'worker', 'name': '작업자', 'lang': 'uz', 'demo': True, 'company': {}, 'building': {}})
    wtok = W['session']['token']
    wd, _ = card(req(base, f'/api/reports/weekly.html?token={wtok}&week={week_start}&lang=uz')[2], 'sum-cars')
    wm, _ = card(req(base, f'/api/reports/monthly.html?token={wtok}&month={month}&lang=uz')[2], 'sum-cars')
    check('demo worker session: weekly >= 150 & monthly >= 600', int(re.sub(r'[^0-9]', '', wd or '0') or 0) >= 150 and int(re.sub(r'[^0-9]', '', wm or '0') or 0) >= 600, f'w={wd} m={wm}')

    # ── 4) real (non-demo) account: weekly/monthly aggregate ALL shifts, jobs, issues, attendance ──
    tag = rnd(6)
    st, _, M = req(base, '/api/onboard', method='POST', body={'role': 'manager', 'name': f'QA Mgr {tag}', 'lang': 'uz', 'company': {'name': f'QA Reports {tag}'}, 'building': {'name': f'QA Tower {tag}', 'levels': 3}})
    mtok = M['session']['token']
    invite = M['session']['invite_code']
    cid = M['company']['id']
    slug = M['session']['building_slug']
    st, _, WR = req(base, '/api/join', method='POST', body={'code': invite, 'name': f'QA Worker {tag}', 'lang': 'uz'})
    wid = WR['session']['id']
    req(base, '/api/team/settings', mtok, 'POST', {'monthly_rate': 3000000})

    # shift dates: month_start, week_start (if different), today — dedupe
    dates = []
    for d in (month_start, week_start, today):
        if d not in dates and d <= today:
            dates.append(d)
    shift_specs = {
        dates[0]: [('done', 600), ('done', 700), ('issue', 400), ('skipped', None)],   # 4 jobs: 2 done, 1 issue, 1 skipped
        dates[1]: [('done', 500), ('done', 620), ('done', 800), ('queued', None)],     # 4 jobs: 3 done, 1 queued
    }
    if len(dates) > 2:
        shift_specs[dates[2]] = [('done', 540), ('done', 660)]                          # 2 jobs: 2 done
    now_ms = int(time.time() * 1000)
    for d, jobs in shift_specs.items():
        sid = 'sh_qa_' + rnd(8)
        jl = []
        for i, (status, dur) in enumerate(jobs):
            jl.append({
                'id': 'jb_qa_' + rnd(8), 'shift_id': sid, 'company_id': cid, 'building_id': slug,
                'floor_code': 'B2', 'pillar_code': f'A0{i+1}', 'plate': f'88{i:02d}', 'plate_key': f'88{i:02d}', 'model_text': 'QA Car',
                'tags': [], 'route_order': i + 1, 'status': status, 'source': 'dispatch_parse',
                'assigned_worker_id': wid, 'assigned_name': f'QA Worker {tag}',
                'started_at': now_ms - 900000, 'done_at': now_ms - 300000 if status in ('done', 'issue') else None, 'duration_sec': dur,
            })
        sp = {'id': sid, 'company_id': cid, 'building_id': slug, 'date': d, 'starts_at': now_ms - 3600000, 'ends_at': now_ms + 3600000, 'status': 'dispatched'}
        req(base, '/api/sync', mtok, 'POST', {'ops': [{'client_uuid': 'cu_qa_' + rnd(10), 'entity': 'shift_save', 'op': 'insert', 'payload': {'shift': sp, 'jobs': jl}, 'client_ts': now_ms}]})
    # attendance logs: worker on each shift date + one extra day in the same week
    att_dates = {d: 'present' for d in dates}
    att_dates[week_start] = 'sick'
    if week_start != today:
        att_dates[today] = 'present'
    for d, status in att_dates.items():
        req(base, '/api/attendance', mtok, 'POST', {'session_id': wid, 'date': d, 'status': status})
    req(base, '/api/team/settings', mtok, 'POST', {'monthly_rate': 3000000, 'daily_rate': 120000})

    # expected sums
    in_week = [d for d in shift_specs if week_start <= d <= week_end]
    in_month = [d for d in shift_specs if d.startswith(month)]
    exp = {
        'daily': {'cars': len(shift_specs.get(today, [])), 'done': sum(1 for s, _ in shift_specs.get(today, []) if s == 'done')},
        'weekly': {'cars': sum(len(shift_specs[d]) for d in in_week), 'done': sum(1 for d in in_week for s, _ in shift_specs[d] if s == 'done'),
                   'issues': sum(1 for d in in_week for s, _ in shift_specs[d] if s == 'issue'), 'days': len(in_week)},
        'monthly': {'cars': sum(len(shift_specs[d]) for d in in_month), 'done': sum(1 for d in in_month for s, _ in shift_specs[d] if s == 'done'),
                    'issues': sum(1 for d in in_month for s, _ in shift_specs[d] if s == 'issue'), 'days': len(in_month)},
    }
    R['results']['realAccount'] = {'dates': dates, 'specs': {d: len(v) for d, v in shift_specs.items()}, 'expected': exp}
    print('  real expected', exp, 'dates', dates)

    # daily for today
    d_cars, d_html = card(req(base, f'/api/reports/daily.html?token={mtok}&date={today}&lang=uz')[2], 'sum-cars')
    d_done, _ = card(d_html, 'sum-done')
    check('real daily: only today shift', int(re.sub(r'[^0-9]', '', d_cars or '0') or 0) == exp['daily']['cars'] and int(re.sub(r'[^0-9]', '', d_done or '0') or 0) == exp['daily']['done'], f'{d_cars}/{d_done} vs {exp["daily"]}')

    # weekly for week_start
    w_cars, w_html = card(req(base, f'/api/reports/weekly.html?token={mtok}&week={week_start}&lang=uz')[2], 'sum-cars')
    w_done, _ = card(w_html, 'sum-done')
    w_rem, _ = card(w_html, 'sum-remaining')
    w_cars_n = int(re.sub(r'[^0-9]', '', w_cars or '0') or 0)
    w_done_n = int(re.sub(r'[^0-9]', '', w_done or '0') or 0)
    w_rem_n = int(re.sub(r'[^0-9]', '', w_rem or '0') or 0)
    wb_sum, wb_n = breakdown_sum(w_html, 'report-daily-breakdown')
    exp_rem = exp['weekly']['cars'] - exp['weekly']['done']
    check('real weekly: aggregates ALL shifts/jobs/issues in Mon–Sun week', w_cars_n == exp['weekly']['cars'] and w_done_n == exp['weekly']['done'] and w_rem_n == exp_rem,
          f'got {w_cars_n}/{w_done_n}/{w_rem_n} expected {exp["weekly"]} rem={exp_rem}')
    check('real weekly: Daily breakdown rows cover each shift day in the week & sum matches', wb_n == exp['weekly']['days'] and wb_sum == exp['weekly']['cars'], f'rows={wb_n} sum={wb_sum}')
    w_issues = breakdown_col_sum(w_html, 'report-daily-breakdown', 4)
    check('real weekly: issues aggregated across all week shifts', w_issues == exp['weekly']['issues'], f'got {w_issues} expected {exp["weekly"]["issues"]}')
    exp_att_w = [0, 0, 0]
    for d, status in att_dates.items():
        if week_start <= d <= week_end:
            exp_att_w[{'present': 0, 'sick': 1, 'absent': 2}[status]] += 1
    w_att = att_summary(w_html)
    w_att_vals = list(w_att.values())[0] if w_att else None
    check('real weekly: attendance logs aggregated across the whole week (Davr davomati)', 'Davr davomati' in w_html and w_att_vals == tuple(exp_att_w), f'got {w_att_vals} expected {tuple(exp_att_w)}')

    # monthly
    m_cars, m_html = card(req(base, f'/api/reports/monthly.html?token={mtok}&month={month}&lang=uz')[2], 'sum-cars')
    m_done, _ = card(m_html, 'sum-done')
    m_rem, _ = card(m_html, 'sum-remaining')
    m_cars_n = int(re.sub(r'[^0-9]', '', m_cars or '0') or 0)
    m_done_n = int(re.sub(r'[^0-9]', '', m_done or '0') or 0)
    m_rem_n = int(re.sub(r'[^0-9]', '', m_rem or '0') or 0)
    mb_sum, mb_n = breakdown_sum(m_html, 'report-daily-breakdown')
    mwb_sum, mwb_n = breakdown_sum(m_html, 'report-weekly-breakdown')
    check('real monthly: aggregates ALL shifts/jobs/issues in the month', m_cars_n == exp['monthly']['cars'] and m_done_n == exp['monthly']['done'] and m_rem_n == exp['monthly']['cars'] - exp['monthly']['done'],
          f'got {m_cars_n}/{m_done_n}/{m_rem_n} expected {exp["monthly"]}')
    check('real monthly: Daily + Weekly breakdown tables sum to monthly total', mb_sum == exp['monthly']['cars'] and mb_n == exp['monthly']['days'] and mwb_sum == exp['monthly']['cars'] and mwb_n >= 1,
          f'daily={mb_sum}/{mb_n} weekly={mwb_sum}/{mwb_n}')
    m_issues = breakdown_col_sum(m_html, 'report-daily-breakdown', 4)
    check('real monthly: issues aggregated across all month shifts', m_issues == exp['monthly']['issues'], f'got {m_issues} expected {exp["monthly"]["issues"]}')
    exp_att_m = [0, 0, 0]
    for d, status in att_dates.items():
        if d.startswith(month):
            exp_att_m[{'present': 0, 'sick': 1, 'absent': 2}[status]] += 1
    m_att = att_summary(m_html)
    m_att_vals = list(m_att.values())[0] if m_att else None
    check('real monthly: attendance logs aggregated across the month', m_att_vals == tuple(exp_att_m), f'got {m_att_vals} expected {tuple(exp_att_m)}')

    # ── 5) UI: TeamTab reports card + report page toolbar (mobile 390 + desktop 1440) ──
    if not args.no_ui:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, executable_path=CHROME, args=ARGS)
            for (w, h, mobile, shotname) in ((390, 844, True, 'nightops-reports-team-390.png'), (1440, 900, False, 'nightops-reports-team-1440.png')):
                ctx = browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile, accept_downloads=True)
                ctx.add_init_script("try { localStorage.setItem('np.lang', 'uz'); localStorage.setItem('nightops.theme.v2', 'light'); } catch(e) {}")
                page = ctx.new_page()
                errs = []
                page.on('pageerror', lambda e: errs.append(str(e)[:200]))
                page.on('console', lambda m: errs.append(m.text[:200]) if m.type == 'error' else None)
                page.goto(base, wait_until='domcontentloaded')
                page.wait_for_selector('[data-testid=landing]', timeout=30000)
                page.click('[data-testid=landing-signin]')
                page.wait_for_selector('[data-testid=auth-screen]', timeout=15000)
                page.click('[data-testid=auth-demo-manager]')
                page.wait_for_selector('[data-testid=app-shell][data-role=manager]', timeout=40000)
                page.wait_for_timeout(800)
                page.click('[data-testid=tab-team]')
                page.wait_for_selector('[data-testid=team-reports]', timeout=15000)
                page.wait_for_timeout(600)
                page.locator('[data-testid=team-reports]').scroll_into_view_if_needed()
                page.wait_for_timeout(400)
                page.locator('[data-testid=team-reports]').screenshot(path=os.path.join(DL, shotname))
                R['screenshots'].append(os.path.join(DL, shotname))
                kind_buttons = page.locator('[data-testid^=report-kind-]').count()
                pdf_href = page.get_attribute('[data-testid=report-pdf]', 'href') or ''
                print_href = page.get_attribute('[data-testid=report-print]', 'href') or ''
                dl_attr = page.get_attribute('[data-testid=report-pdf]', 'download')
                check(f'ui {w}: TeamTab reports card has Daily/Weekly/Monthly + Excel/HWPX/PDF/Print', kind_buttons == 3 and dl_attr is not None
                      and '/api/reports/daily.pdf?' in pdf_href and 'lang=uz' in pdf_href and '/api/reports/daily.html?' in print_href and 'autoprint=1' in print_href,
                      f'{kind_buttons} | {pdf_href[:80]} | {print_href[:80]}')
                # switch to monthly and check hrefs follow
                page.click('[data-testid=report-kind-monthly]')
                page.wait_for_timeout(250)
                mhref = page.get_attribute('[data-testid=report-pdf]', 'href') or ''
                print_href = page.get_attribute('[data-testid=report-print]', 'href') or ''
                check(f'ui {w}: monthly PDF link carries month={month} & lang=uz', f'/api/reports/monthly.pdf?' in mhref and f'month={month}' in mhref and 'lang=uz' in mhref, mhref[:110])

                # open the monthly print/PDF report page (same URL the app opens, without autoprint) and test toolbar + download + back
                from urllib.parse import urlsplit, parse_qsl, urlencode, urlunsplit
                parts = urlsplit(print_href)
                qs = urlencode([(k, v) for k, v in parse_qsl(parts.query) if k != 'autoprint'])
                rp = ctx.new_page()
                rp.goto(base + urlunsplit((parts.scheme, parts.netloc, parts.path, qs, parts.fragment)), wait_until='domcontentloaded')
                rp.wait_for_selector('[data-testid=report-toolbar]', timeout=20000)
                rp.wait_for_timeout(400)
                tb_ok = rp.locator('[data-testid=report-back]').is_visible() and rp.locator('[data-testid=report-download-pdf]').is_visible() and rp.locator('[data-testid=report-print]').is_visible()
                title = rp.locator('h1').inner_text()
                has_daily = rp.locator('[data-testid=report-daily-breakdown]').count() == 1
                has_weekly = rp.locator('[data-testid=report-weekly-breakdown]').count() == 1
                check(f'ui {w}: report page toolbar shows Back + Download PDF + Print, Uzbek title & breakdown tables', tb_ok and 'Oylik operatsion hisobot' in title and has_daily and has_weekly, f'{title} | {tb_ok}')
                rshot = f'nightops-report-monthly-uz-{w}.png'
                rp.screenshot(path=os.path.join(DL, rshot))
                R['screenshots'].append(os.path.join(DL, rshot))
                # real download click
                with rp.expect_download(timeout=30000) as dlinfo:
                    rp.click('[data-testid=report-download-pdf]')
                dl = dlinfo.value
                dpath = os.path.join('/workspace/tmp', f'ui-dl-{w}-' + dl.suggested_filename)
                dl.save_as(dpath)
                head = open(dpath, 'rb').read(5)
                check(f'ui {w}: Download PDF button downloads real .pdf file', dl.suggested_filename.endswith('.pdf') and head == b'%PDF-', f'{dl.suggested_filename} {os.path.getsize(dpath)}B')
                # back button (new tab: history.length == 1 → navigates to landing)
                rp.click('[data-testid=report-back]')
                rp.wait_for_timeout(1500)
                back_ok = rp.url.rstrip('/') == base.rstrip('/') and (rp.locator('[data-testid=landing]').count() > 0 or rp.locator('[data-testid=app-shell]').count() > 0)
                check(f'ui {w}: ← Back returns to the app (root URL)', back_ok, rp.url)
                rp.close()
                R['errors'] += [{'ctx': f'ui-{w}', 'text': e} for e in errs]
                check(f'ui {w}: zero console/page errors on Team tab & report page', len(errs) == 0, errs[:2])
                ctx.close()
            browser.close()

    R['summary'] = {'passed': passed, 'failed': failed, 'total': passed + failed}
    with open(args.out, 'w') as f:
        json.dump(R, f, ensure_ascii=False, indent=1)
    print(f"\nSUMMARY {json.dumps(R['summary'])} -> {args.out}")
    sys.exit(0 if failed == 0 else 1)


if __name__ == '__main__':
    main()
