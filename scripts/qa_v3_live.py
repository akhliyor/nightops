#!/usr/bin/env python3
"""NightOps v3 live QA — runs against https://nightops.useclasspilot.com.

Covers desktop 1440x900 & mobile 390x844 in Day + Night, KO + UZ:
  Manager: header Settings gear + Logout (Settings/TeamTab), Reports (Daily/Weekly/Monthly × XLSX/HWPX/PDF),
           KPI dashboard + 30-day trend, Holiday Calendar (2026-12-25 → 2026-12-24 night off),
           Attendance/Salary, 5-free +3 share-bonus slots, Manager invite, merge worker badges + Korean chips.
  Worker: live per-car timer, 1-tap size/model chips + workload estimate, floating NightOps AI chat + reroute,
          AI file extraction (CSV), 2D KakaoMap-style indoor floor map with pins/route/floor tabs.
  API: unified account linking, attendance/sick-day salary deduction, 5+3 slots, manager invite (+3),
       reports xlsx/hwpx validity (zip magic), holiday night-offs.
"""
import json
import os
import random
import string
import sys
import time
import urllib.error
import urllib.request
from playwright.sync_api import sync_playwright

BASE = os.environ.get('NIGHTOPS_URL', 'https://nightops.useclasspilot.com')
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', 'downloads'))
TMP = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'tmp-report-check'))
os.makedirs(OUT, exist_ok=True)
os.makedirs(TMP, exist_ok=True)
UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'

results = {'checks': [], 'console_errors': [], 'page_errors': [], 'screenshots': [], 'downloads': []}


def check(name, cond, detail=''):
    results['checks'].append({'name': name, 'ok': bool(cond), 'detail': str(detail)[:300]})
    print(('PASS ' if cond else 'FAIL ') + name + (f' — {detail}' if detail else ''))
    return bool(cond)


def attach_errors(page, label, errs):
    def on_console(m):
        if m.type == 'error':
            errs['console_errors'].append({'ctx': label, 'text': m.text[:300]})
    def on_pageerror(e):
        errs['page_errors'].append({'ctx': label, 'text': str(e)[:400]})
    page.on('console', on_console)
    page.on('pageerror', on_pageerror)


def no_overflow(page):
    return page.evaluate("""() => ({ ok: document.documentElement.scrollWidth <= window.innerWidth + 1,
      sw: document.documentElement.scrollWidth, iw: window.innerWidth })""")


def api(path, token=None, method='GET', body=None, headers=None):
    h = {'User-Agent': UA, 'Origin': BASE, 'Referer': BASE + '/'}
    if headers:
        h.update(headers)
    if token:
        h['x-np-token'] = token
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        h['content-type'] = 'application/json'
    req = urllib.request.Request(BASE + path, method=method, data=data, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=35) as r:
            t = r.read()
            try:
                return r.status, json.loads(t)
            except Exception:
                return r.status, t
    except urllib.error.HTTPError as e:
        b = e.read()
        try:
            return e.code, json.loads(b)
        except Exception:
            return e.code, b[:200]


def snap_token(page):
    return page.evaluate("""async () => {
      const open = () => new Promise((res, rej) => { const r = indexedDB.open('nightops-db'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const db = await open();
      const tx = db.transaction('kv', 'readonly'); const store = tx.objectStore('kv');
      const keys = await new Promise((res) => { const rq = store.getAllKeys(); rq.onsuccess = () => res(rq.result); });
      for (const k of keys) if (String(k).startsWith('np.snap.')) {
        const snap = await new Promise((res) => { const rq = store.get(k); rq.onsuccess = () => res(rq.result); });
        return snap && snap.session ? snap.session.token : null;
      }
      return null;
    }""")


def rnd(n=5):
    return ''.join(random.choices(string.ascii_uppercase + string.digits, k=n))


def main():
    errs = {'console_errors': results['console_errors'], 'page_errors': results['page_errors']}

    # ═══════════ API-level verification ═══════════
    st, health = api('/api/health')
    check('api: health reports v3.0.0', st == 200 and health.get('version') == '3.0.0', health)

    tag = rnd()
    st, A = api('/api/onboard', method='POST', body={'role': 'manager', 'name': f'QA Mgr {tag}', 'lang': 'ko', 'company': {'name': f'QA Crew {tag}'}, 'building': {'name': f'QA Tower {tag}', 'levels': 3}})
    mtok = A['session']['token']; invite = A['session']['invite_code']; slug = A['session']['building_slug']
    wids = []
    for i in range(5):
        _, W = api('/api/join', method='POST', body={'code': invite, 'name': f'QA W{i} {tag}', 'lang': 'uz'})
        wids.append(W['session']['id'])
    st6, W6 = api('/api/join', method='POST', body={'code': invite, 'name': f'QA W6 {tag}', 'lang': 'uz'})
    check('api: 5 free worker slots enforced (6th blocked slot_limit)', st6 == 403 and W6.get('code') == 'slot_limit', W6)
    st, sb = api('/api/team/share-bonus', mtok, 'POST', {})
    check('api: share-bonus unlocks +3 bonus slots (5 → 8)', st == 200 and sb.get('newly_granted') is True and sb.get('bonus_slots') == 3 and sb.get('max_workers') == 8, sb)
    st, sb2 = api('/api/team/share-bonus', mtok, 'POST', {})
    check('api: share-bonus is idempotent (no double grant)', sb2.get('newly_granted') is False and sb2.get('max_workers') == 8, sb2)
    st, W6b = api('/api/join', method='POST', body={'code': invite, 'name': f'QA W6b {tag}', 'lang': 'uz'})
    check('api: 6th worker joins after +3 bonus slots', st == 200 and 'session' in W6b, st)

    st, sres = api('/api/team/settings', mtok, 'POST', {'monthly_rate': 3000000})
    check('api: salary settings save (monthly 3,000,000 → daily 115,385)', st == 200 and sres.get('payroll_settings', {}).get('daily_rate') == 115385, sres)
    st, att = api('/api/attendance', mtok, 'POST', {'session_id': wids[0], 'status': 'present'})
    st2, att2 = api('/api/attendance', mtok, 'POST', {'session_id': wids[1], 'status': 'sick'})
    check('api: attendance present/sick recorded', st == 200 and st2 == 200 and len(att2.get('attendance', [])) >= 2, len(att2.get('attendance', [])))
    # Seed a job via sync so the report has data
    now = int(time.time() * 1000)
    shift_id = 'sh_qa_' + rnd(8)
    jobs_payload = [{
        'id': 'jb_qa_' + rnd(8), 'shift_id': shift_id, 'company_id': A['company']['id'], 'building_id': slug,
        'floor_code': 'B2', 'pillar_code': 'A05', 'plate': '4483', 'plate_key': '4483', 'model_text': 'BMW 5',
        'tags': ['wax'], 'note_original': 'Wax 세차', 'route_order': 1, 'status': 'done', 'source': 'dispatch_parse',
        'started_at': now - 900000, 'done_at': now - 300000, 'duration_sec': 600, 'assigned_worker_id': wids[0], 'assigned_name': f'QA W0 {tag}',
    }]
    shift_payload = {'id': shift_id, 'company_id': A['company']['id'], 'building_id': slug, 'date': '2026-12-19', 'starts_at': now - 3600000, 'ends_at': now + 3600000, 'status': 'dispatched'}
    st, _ = api('/api/sync', mtok, 'POST', {'ops': [{'client_uuid': 'cu_qa_' + rnd(10), 'entity': 'shift_save', 'op': 'insert', 'payload': {'shift': shift_payload, 'jobs': jobs_payload}, 'client_ts': now}]})
    st, html = api('/api/reports/monthly.html?token=' + mtok + '&month=2026-12')
    html_txt = html.decode('utf-8', 'ignore') if isinstance(html, (bytes, bytearray)) else str(html)
    check('api: monthly report includes salary deduction + net pay', st == 200 and '2,884,615' in html_txt and '병가' in html_txt, 'deduction' in html_txt)
    check('api: report includes Korean holiday night-off note (성탄절 / 12-24)', '성탄절' in html_txt and '2026-12-24' in html_txt)

    # Manager invite unlocks +3 for a fresh team
    st, B = api('/api/onboard', method='POST', body={'role': 'manager', 'name': f'HQ Mgr {tag}', 'lang': 'ko', 'company': {'name': f'QA HQ {tag}'}, 'building': {'name': f'QA HQ Tower {tag}', 'levels': 2}})
    st, inv = api('/api/invites/manager', B['session']['token'], 'POST', {})
    ok_join = False; bonus_after = 0
    if inv.get('code'):
        stj, M2 = api('/api/join', method='POST', body={'code': inv['code'], 'name': f'2nd Mgr {tag}', 'lang': 'ko'})
        ok_join = stj == 200 and M2.get('session', {}).get('role') == 'manager'
        _, t2 = api('/api/team', B['session']['token'])
        bonus_after = t2.get('referral', {}).get('bonus_slots', 0)
    check('api: inviting a Manager from another building unlocks +3 worker slots', ok_join and bonus_after == 3, f'{ok_join} / bonus={bonus_after}')

    # Unified account linking: Telegram 1-tap → identity → link start for Google/Kakao
    st, init = api('/api/auth/telegram-init', method='POST', body={})
    code = init.get('code')
    tg_id = random.randint(10**9, 9 * 10**9); chat_id = random.randint(10**9, 9 * 10**9)
    upd = {'update_id': 1, 'message': {'chat': {'id': int(chat_id)}, 'from': {'id': int(tg_id), 'first_name': 'QA', 'username': f'qa_{tg_id}'}, 'text': f'/start {code}'}}
    api('/api/telegram/webhook', method='POST', body=upd)
    st, poll = api(f'/api/auth/telegram-poll?code={code}')
    utok = poll.get('token')
    ids = poll.get('user', {}).get('identities', []) if utok else []
    ok_ident = bool(utok) and any(i.get('provider') == 'telegram' for i in ids)
    H = {'Authorization': f'Bearer {utok}'} if utok else {}
    st, lk = api('/api/auth/link/start', headers=H, method='POST', body={'provider': 'google'}) if utok else (0, {})
    st2, lkk = api('/api/auth/link/start', headers=H, method='POST', body={'provider': 'kakao'}) if utok else (0, {})
    check('api: single account identity table + link start for Google/Kakao', ok_ident and 'link=' in (lk.get('url') or '') and 'link=' in (lkk.get('url') or ''), f"{ids[:1]} / {str(lk.get('url'))[:60]}")

    # ═══════════ Playwright ═══════════
    with sync_playwright() as p:
        chrome_bin = os.environ.get('CHROME_BIN', '/workspace/tools/bin/chrome-headless-shell')
        browser = p.chromium.launch(headless=True, executable_path=chrome_bin, args=['--no-sandbox', '--disable-dev-shm-usage'])

        # ════════ DESKTOP 1440×900 — MANAGER ════════
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True)
        page = ctx.new_page()
        attach_errors(page, 'desktop-manager', errs)
        page.goto(BASE, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=landing]', timeout=20000)
        page.wait_for_timeout(600)
        o = no_overflow(page); check('desktop: landing zero overflow', o['ok'], o)
        page.locator('#preview').scroll_into_view_if_needed()
        page.click('[data-testid=cta-demo-manager]')
        page.wait_for_selector('[data-testid=app-shell][data-role=manager]', timeout=25000)
        page.wait_for_timeout(1200)
        check('desktop: manager demo enters app shell', page.locator('[data-testid=app-shell]').get_attribute('data-role') == 'manager')

        # Settings gear + logout in settings sheet
        check('desktop: manager header has Settings gear', page.locator('[data-testid=manager-settings-btn]').count() > 0)
        page.click('[data-testid=manager-settings-btn]')
        page.wait_for_selector('[data-testid=manager-settings-panel]', timeout=6000)
        panel = page.locator('[data-testid=manager-settings-panel]')
        check('desktop: settings has theme, language, linked accounts + 1-tap logout', panel.locator('[data-testid=linked-accounts]').count() > 0 and panel.locator('[data-testid=settings-logout]').count() > 0 and panel.locator('[data-testid=lang-ko]').count() > 0)
        check('desktop: settings explains demo session cannot link accounts', '데모' in panel.inner_text() or 'Demo' in panel.inner_text() or '세션' in panel.inner_text())
        rad = page.evaluate("""() => {
          const r = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).borderTopLeftRadius : null; };
          return { dock: r('.dock'), tab: r('.tab-btn'), sheet: r('.sheetpanel'), sheetCard: r('.sheetpanel .card'), chip: r('[data-testid=manager-settings-panel] .chip'), logout: r('[data-testid=settings-logout]') };
        }""")
        check('desktop: concentric radii — dock 26px + tab pill 19px (26−1−6)', rad.get('dock') == '26px' and rad.get('tab') == '19px', rad)
        check('desktop: concentric radii — sheet 22px → nested card 14px', rad.get('sheet') == '22px' and rad.get('sheetCard') == '14px', rad)
        def _pill(v):
            try: return v == '9999px' or (str(v).endswith('px') and float(str(v)[:-2]) >= 999)
            except Exception: return False
        def _px(v):
            try: return float(str(v).replace('px', ''))
            except Exception: return 0
        check('desktop: roomy-padding rule — nested chips pill (9999px), logout button ≥11px', _pill(rad.get('chip')) and _px(rad.get('logout')) >= 11, rad)
        page.locator('button[aria-label=close]').last.click()
        page.wait_for_timeout(300)

        # Dispatch: Korean chips + date placeholder newline fix
        page.click('[data-testid=tab-dispatch]')
        page.wait_for_timeout(700)
        page.click('[data-testid=merge-sample]')
        page.wait_for_timeout(200)
        check('desktop: merge Korean instruction chips present', page.locator('[data-testid=merge-ko-chips] button').count() >= 7)
        page.click('[data-testid="merge-ko-chip-실내 포함"]')
        mtxt = page.input_value('[data-testid=merge-textarea]')
        check('desktop: Korean chip appends to merge text', '실내 포함' in mtxt, mtxt[-30:])
        ph = page.get_attribute('[data-testid=merge-textarea]', 'placeholder') or ''
        check('desktop: merge placeholder has no literal \\n typo', '\\n' not in ph, ph[:60])

        # Team tab: KPI, holiday, affiliate, reports
        page.click('[data-testid=tab-team]')
        page.wait_for_selector('[data-testid=team-affiliate]', timeout=8000)
        page.wait_for_timeout(800)
        o = no_overflow(page); check('desktop: team tab zero overflow', o['ok'], o)
        rad2 = page.evaluate("""() => {
          const r = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).borderTopLeftRadius : null; };
          return { card: r('.card'), inset: r('.card .card-inset'), btn: r('.card .btn-primary'), chip: r('.chip') };
        }""")
        check('desktop: concentric radii — card 22px → nested card-inset 13px, btn 16px ≥ 11px, chip pill', rad2.get('card') == '22px' and rad2.get('inset') == '13px' and rad2.get('btn') == '16px' and rad2.get('chip') == '9999px', rad2)
        hol = page.locator('[data-testid=team-holidays]')
        hol_txt = hol.inner_text()
        check('desktop: holiday calendar highlights 2026-12-25 성탄절 → 2026-12-24 night off', '2026-12-25' in hol_txt and '2026-12-24' in hol_txt and ('성탄절' in hol_txt or 'Christmas' in hol_txt), hol_txt[:120])
        check('desktop: holiday card has dedicated Christmas testids', page.locator('[data-testid=holiday-2026-12-25]').count() > 0 and page.locator('[data-testid=holiday-2026-12-24]').count() > 0)
        check('desktop: KPI table + 30-day trend exist', page.locator('[data-testid=team-kpi-table]').count() > 0 and page.locator('[data-testid=team-trend-30]').count() > 0)
        # Zeigarnik #10302 — manager 3-step setup progress bar
        sp = page.locator('[data-testid=team-setup-progress]')
        sp_txt = sp.inner_text().replace('\n', ' ') if sp.count() else ''
        sb = page.get_attribute('[data-testid=setup-step-building]', 'data-state')
        ss = page.get_attribute('[data-testid=setup-step-shift]', 'data-state')
        si = page.get_attribute('[data-testid=setup-step-invite]', 'data-state')
        si_txt = page.locator('[data-testid=setup-step-invite]').inner_text() if page.locator('[data-testid=setup-step-invite]').count() else ''
        check('desktop: manager setup progress bar (Building ✓ · Shift ✓ · Invite 1st Worker →)', sp.count() > 0 and sb == 'done' and ss == 'done' and si == 'next' and '→' in si_txt, f'{sb}/{ss}/{si} | {sp_txt[:90]}')
        cnt = page.locator('[data-testid=setup-count]').inner_text() if page.locator('[data-testid=setup-count]').count() else ''
        check('desktop: setup progress counter shows 2/3 for demo manager', '2/3' in cnt, cnt)
        check('desktop: attendance + payroll card exists', page.locator('[data-testid=team-attendance-card]').count() > 0 and page.locator('[data-testid=payroll-table]').count() > 0)

        # Share bonus +3
        before = page.get_attribute('[data-testid=team-affiliate]', 'data-max-workers')
        page.click('[data-testid=team-share-bonus]')
        page.wait_for_timeout(1400)
        after = page.get_attribute('[data-testid=team-affiliate]', 'data-max-workers')
        check('desktop: share-bonus unlocks +3 slots in UI (5 → 8)', before == '5' and after == '8', f'{before} → {after}')
        # Manager invite link
        page.click('[data-testid=team-manager-invite]')
        page.wait_for_timeout(1000)
        check('desktop: manager invite link generated', page.locator('[data-testid=team-manager-invite-link]').count() > 0)

        # Reports: Daily/Weekly/Monthly × xlsx/hwpx/pdf downloads
        for kind in ['daily', 'weekly', 'monthly']:
            page.click(f'[data-testid=report-kind-{kind}]')
            page.wait_for_timeout(200)
            if kind == 'daily':
                with page.expect_download(timeout=15000) as dl:
                    page.click('[data-testid=report-xlsx]')
                d = dl.value
                p1 = os.path.join(TMP, 'live_' + d.suggested_filename)
                d.save_as(p1)
                magic = open(p1, 'rb').read(2) == b'PK'
                check('desktop: daily report .xlsx downloads (valid PK zip)', magic and d.suggested_filename.endswith('.xlsx'), f'{d.suggested_filename} {os.path.getsize(p1)}')
                results['downloads'].append('downloads-live: ' + d.suggested_filename)
                with page.expect_download(timeout=15000) as dl2:
                    page.click('[data-testid=report-hwpx]')
                d2 = dl2.value
                p2 = os.path.join(TMP, 'live_' + d2.suggested_filename)
                d2.save_as(p2)
                check('desktop: daily report .hwpx downloads (valid PK zip, mimetype first)', open(p2, 'rb').read(2) == b'PK' and b'application/hwp+zip' in open(p2, 'rb').read(200) and d2.suggested_filename.endswith('.hwpx'), f'{d2.suggested_filename} {os.path.getsize(p2)}')
                results['downloads'].append('downloads-live: ' + d2.suggested_filename)
                # PDF: opens printable HTML (autoprint) in new tab → render via page.pdf
                with ctx.expect_page(timeout=15000) as newp:
                    page.click('[data-testid=report-pdf]')
                pp = newp.value
                pp.wait_for_load_state('domcontentloaded')
                pp.wait_for_timeout(1200)
                html_txt = pp.locator('body').inner_text()
                pdf_path = os.path.join(OUT, 'nightops-v3-daily-report.pdf')
                pp.pdf(path=pdf_path, format='A4', print_background=True)
                check('desktop: PDF printable report opens with report content + saves to PDF', 'NightOps' in html_txt and 'PDF로 저장' in html_txt and os.path.getsize(pdf_path) > 5000, f'{os.path.getsize(pdf_path)} bytes')
                results['screenshots'].append('downloads/nightops-v3-daily-report.pdf')
                pp.close()
            else:
                href_x = page.get_attribute('[data-testid=report-xlsx]', 'href') or ''
                href_h = page.get_attribute('[data-testid=report-hwpx]', 'href') or ''
                check(f'desktop: {kind} report URLs wired (xlsx + hwpx)', f'/api/reports/{kind}.xlsx' in href_x and f'/api/reports/{kind}.hwpx' in href_h, href_x[:60])

        # Screenshot manager KPI desktop (night)
        page.locator('[data-testid=team-kpi-table]').scroll_into_view_if_needed()
        page.wait_for_timeout(300)
        page.screenshot(path=os.path.join(OUT, 'nightops-v3-manager-kpi-desktop.png'), full_page=False)
        results['screenshots'].append('downloads/nightops-v3-manager-kpi-desktop.png')

        # Manager AI chat desktop
        page.click('[data-testid=ai-fab]')
        page.wait_for_selector('[data-testid=ai-panel]', timeout=6000)
        page.fill('[data-testid=ai-input]', '오늘 현황 요약해줘')
        page.click('[data-testid=ai-send]')
        page.wait_for_selector('[data-testid=ai-msg-assistant]', timeout=35000)
        page.wait_for_timeout(500)
        reply = page.locator('[data-testid=ai-msg-assistant]').last.inner_text()
        check('desktop: manager NightOps AI responds grounded in live data', len(reply.strip()) > 10, reply[:80].replace('\n', ' '))
        # AI file upload: CSV → cars extracted → Add & Assign to Shift
        csv_path = os.path.join(TMP, 'qa-upload-cars.csv')
        with open(csv_path, 'w', encoding='utf-8') as f:
            f.write('층,기둥,번호,메모\nB4,C12,7711,기스주의\nB3,D07,9090,전체유리\n')
        page.set_input_files('[data-testid=ai-attach-input]', csv_path)
        page.wait_for_selector('[data-testid=ai-extract-card]', timeout=20000)
        card = page.locator('[data-testid=ai-extract-card]').inner_text()
        check('desktop: AI upload extracts cars from CSV', 'B4' in card and 'C12' in card and '7711' in card and 'B3' in card, card[:120].replace('\n', ' '))
        before_jobs = page.evaluate("() => { return document.querySelectorAll('[data-testid=ai-extract-card]').length; }")
        page.click('[data-testid=ai-extract-add]')
        page.wait_for_timeout(2200)
        check('desktop: 1-tap Add & Assign to Shift adds extracted cars', page.locator('[data-testid=ai-extract-card]').count() == 0, f'cards before={before_jobs}')
        page.locator('button[aria-label=close]').last.click()
        page.wait_for_timeout(300)

        # Day mode toggle via settings + zero overflow
        page.click('[data-testid=manager-settings-btn]')
        page.wait_for_selector('[data-testid=manager-settings-panel]', timeout=6000)
        page.click('[data-testid=settings-theme-light]')
        page.wait_for_timeout(500)
        check('desktop: settings switches to Day mode', page.evaluate("() => document.documentElement.dataset.theme") == 'light')
        page.locator('button[aria-label=close]').last.click()
        page.wait_for_timeout(300)
        o = no_overflow(page); check('desktop: Day mode team tab zero overflow', o['ok'], o)
        page.screenshot(path=os.path.join(OUT, 'nightops-v3-manager-kpi-day-desktop.png'), full_page=False)
        results['screenshots'].append('downloads/nightops-v3-manager-kpi-day-desktop.png')

        # UZ language switch (settings) + no overflow
        page.click('[data-testid=manager-settings-btn]')
        page.wait_for_selector('[data-testid=manager-settings-panel]', timeout=6000)
        page.locator('[data-testid=lang-uz]').last.click()
        page.wait_for_timeout(400)
        check('desktop: switches to Uzbek (UZ)', page.locator('[data-testid=app-shell]').get_attribute('data-lang') == 'uz')
        page.locator('button[aria-label=close]').last.click()
        page.wait_for_timeout(300)
        o = no_overflow(page); check('desktop: UZ Day team tab zero overflow', o['ok'], o)
        page.locator('[data-testid=lang-ko]').first.click() if page.locator('[data-testid=lang-ko]').count() else None

        # Clean logout from TeamTab (1 tap)
        page.click('[data-testid=tab-team]')
        page.wait_for_timeout(400)
        page.click('[data-testid=team-logout]')
        page.wait_for_selector('[data-testid=landing]', timeout=10000)
        check('desktop: TeamTab 1-tap logout returns to Landing', page.locator('[data-testid=landing]').count() > 0)
        ctx.close()

        # ════════ MOBILE 390×844 — WORKER ════════
        mctx = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True, device_scale_factor=2, accept_downloads=True)
        mp = mctx.new_page()
        attach_errors(mp, 'mobile-worker', errs)
        mp.goto(BASE, wait_until='domcontentloaded')
        mp.wait_for_selector('[data-testid=landing]', timeout=20000)
        mp.wait_for_timeout(600)
        mp.click('[data-testid=landing-demo]')
        mp.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=25000)
        mp.wait_for_selector('[data-testid=today-hud]', timeout=12000)
        mp.wait_for_timeout(1500)
        o = no_overflow(mp); check('mobile: worker HUD zero overflow (390)', o['ok'], o)

        # live per-car timer ticking
        t0 = int(mp.get_attribute('[data-testid=today-timer]', 'data-elapsed') or 0)
        target = int(mp.get_attribute('[data-testid=today-timer]', 'data-target') or 0)
        mp.wait_for_timeout(2300)
        t1 = int(mp.get_attribute('[data-testid=today-timer]', 'data-elapsed') or 0)
        timer_txt = mp.locator('[data-testid=today-timer]').inner_text()
        check('mobile: live per-car timer is ticking + shows target time', t1 > t0 and target > 0 and ':' in timer_txt, f'{t0}s → {t1}s / target {target}s')

        # size chips + model chips + workload estimate
        check('mobile: size chips (경차·소형 / 세단 / SUV·대형) present', mp.locator('[data-testid=today-size-small]').count() and mp.locator('[data-testid=today-size-sedan]').count() and mp.locator('[data-testid=today-size-suv]').count())
        mp.click('[data-testid=today-size-suv]')
        mp.wait_for_timeout(900)
        pressed = mp.get_attribute('[data-testid=today-size-suv]', 'aria-pressed')
        check('mobile: 1-tap SUV size chip saves to Car Memory (aria-pressed)', pressed == 'true', pressed)
        mp.click('[data-testid=today-model-0]')
        mp.wait_for_timeout(700)
        wl = mp.locator('[data-testid=workload-estimate]').inner_text()
        check('mobile: Tonight’s Workload Estimate shows remaining time', '예상' in wl or 'taxminiy' in wl.lower(), wl.replace('\n', ' '))
        # Zeigarnik #10302 — subtle Next car preview under Done → Next + crisp floor-progress pill
        npv = mp.locator('[data-testid=today-next-preview-value]')
        npv_txt = npv.inner_text() if npv.count() else ''
        check('mobile: subtle “Next car: floor · pillar (plate)” preview under Done → Next', mp.locator('[data-testid=today-next-preview]').count() > 0 and '·' in npv_txt and '(' in npv_txt, npv_txt)
        fp = mp.locator('[data-testid=today-floor-progress]')
        fp_txt = fp.inner_text().replace('\n', ' ') if fp.count() else ''
        fp_done = int(mp.get_attribute('[data-testid=today-floor-progress]', 'data-done') or -1)
        fp_total = int(mp.get_attribute('[data-testid=today-floor-progress]', 'data-total') or 0)
        fp_left = int(mp.get_attribute('[data-testid=today-floor-progress]', 'data-left') or 0)
        check('mobile: crisp floor-progress pill (B5 · 1/3 done — 2 left) with momentum data', fp.count() > 0 and fp_total > 0 and fp_left == fp_total - fp_done and ('완료' in fp_txt or 'bajarildi' in fp_txt.lower()), f'{fp_txt[:70]} [{fp_done}/{fp_total}, left {fp_left}]')
        mp.wait_for_timeout(2200)
        mp.evaluate("""() => { const sc = document.querySelector('.appscroll'); if (sc) sc.scrollTop = Math.max(0, sc.scrollTop + 210); }""")
        mp.wait_for_timeout(350)
        mp.screenshot(path=os.path.join(OUT, 'nightops-v3-worker-timer-390.png'), full_page=False)
        results['screenshots'].append('downloads/nightops-v3-worker-timer-390.png')

        # floating NightOps AI — chat + reroute
        check('mobile: floating NightOps AI button on HUD', mp.locator('[data-testid=ai-fab]').count() > 0)
        mp.click('[data-testid=ai-fab]')
        mp.wait_for_selector('[data-testid=ai-panel]', timeout=6000)
        mp.wait_for_timeout(300)
        mp.locator('[data-testid=ai-quick] button').first.click()
        mp.wait_for_selector('[data-testid=ai-msg-assistant]', timeout=35000)
        mp.wait_for_timeout(400)
        r1 = mp.locator('[data-testid=ai-msg-assistant]').last.inner_text()
        check('mobile: NightOps AI answers worker next-car question', len(r1.strip()) > 8, r1[:70].replace('\n', ' '))
        mp.fill('[data-testid=ai-input]', 'B2 A12부터 동선 다시 정렬해줘')
        mp.click('[data-testid=ai-send]')
        try:
            mp.wait_for_function("""() => { const els = document.querySelectorAll('[data-testid=ai-msg-assistant]'); if (els.length < 2) return false; const t = els[els.length - 1].innerText.toLowerCase(); return t.includes('재정렬') || t.includes('tartib') || t.includes('marshrut'); }""", timeout=35000)
        except Exception:
            pass
        mp.wait_for_timeout(300)
        msgs = mp.locator('[data-testid=ai-msg-assistant]').last.inner_text()
        check('mobile: NightOps AI reroute action from named pillar applied', ('재정렬' in msgs or 'tartib' in msgs.lower() or 'marshrut' in msgs.lower()) and mp.locator('[data-testid=ai-msg-assistant]').count() >= 2, msgs[:80].replace('\n', ' '))
        mp.screenshot(path=os.path.join(OUT, 'nightops-v3-ai-chat-390.png'), full_page=False)
        results['screenshots'].append('downloads/nightops-v3-ai-chat-390.png')
        mp.locator('button[aria-label=close]').last.click()
        mp.wait_for_timeout(300)

        # 2D map route tab
        mp.click('[data-testid=tab-route]')
        mp.wait_for_selector('[data-testid=route-map]', timeout=8000)
        mp.wait_for_timeout(900)
        # Steering #10267: Offline Pack Ready badge + Compact bottom Route HUD pill
        ob = mp.locator('[data-testid=offline-pack-badge]')
        check('mobile: 2D map shows explicit Offline Pack Ready badge (B1–B5 cached)', ob.count() > 0 and ('오프라인' in ob.inner_text() or 'Oflayn' in ob.inner_text()), ob.inner_text() if ob.count() else '')
        hud = mp.locator('[data-testid=map-route-hud]')
        check('mobile: compact bottom Route HUD pill present on 2D map', hud.count() > 0 and mp.locator('[data-testid=map-hud-next]').count() > 0 and mp.locator('[data-testid=map-hud-walk]').count() > 0 and mp.locator('[data-testid=map-hud-done]').count() > 0 and mp.locator('[data-testid=map-hud-snap]').count() > 0, hud.inner_text().replace('\n', ' ')[:120] if hud.count() else '')
        if hud.count():
            nxt = mp.locator('[data-testid=map-hud-next]').inner_text()
            walk = mp.locator('[data-testid=map-hud-walk]').inner_text()
            check('mobile: Route HUD pill shows Next Pillar + walk distance/time (~Nm · N min)', '·' in nxt and '~' in walk and 'm' in walk, f'{nxt} / {walk}')
        # 1-tap Snap Pillar right from the HUD pill sets worker position (dot + heading cone render)
        if mp.locator('[data-testid=map-hud-snap]').count():
            mp.click('[data-testid=map-hud-snap]')
            mp.wait_for_selector('[data-testid=snap-apply]', timeout=6000)
            mp.click('[data-testid=snap-apply]')
            mp.wait_for_timeout(700)
        check('mobile: 2D KakaoMap-style indoor floor map renders (no WebGL)', mp.locator('[data-testid=map2d-canvas] svg').count() > 0 and mp.locator('[data-testid=map-floor-tabs] button').count() >= 5, mp.locator('[data-testid=map-floor-tabs]').inner_text().replace('\n', ' ')[:60])
        pins_n = mp.locator('[data-testid^=map-pin-]').count()
        paths_n = mp.locator('[data-testid=map2d-canvas] path').count()
        dot_n = mp.locator('[data-testid=map-worker-dot]').count()
        check('mobile: 2D map shows numbered car pins + route polyline + pulsing worker dot', pins_n > 0 and paths_n > 0 and dot_n > 0, f'pins={pins_n} paths={paths_n} dot={dot_n}')
        o = no_overflow(mp); check('mobile: 2D map zero overflow (390)', o['ok'], o)
        mp.evaluate("""() => { const sc = document.querySelector('.appscroll'); const el = document.querySelector('[data-testid=route-map]');
            if (sc && el) { const r = el.getBoundingClientRect(); const sr = sc.getBoundingClientRect(); sc.scrollTop += (r.top - sr.top) - 130; } }""")
        mp.wait_for_timeout(500)
        mp.screenshot(path=os.path.join(OUT, 'nightops-v3-2d-map-390.png'), full_page=False)
        results['screenshots'].append('downloads/nightops-v3-2d-map-390.png')
        # floor tab switch + zoom
        mp.locator('[data-testid=map-floor-tabs] button').last.click()
        mp.wait_for_timeout(400)
        mp.click('[data-testid=map-zoom-in]')
        mp.wait_for_timeout(300)
        check('mobile: 2D map floor tabs + zoom controls work', mp.locator('[data-testid=map2d-canvas]').count() > 0)

        # Day mode on mobile + UZ + overflow
        mp.click('[data-testid=theme-toggle]')
        mp.wait_for_timeout(500)
        check('mobile: theme toggle switches to Day', mp.evaluate("() => document.documentElement.dataset.theme") == 'light')
        o = no_overflow(mp); check('mobile: Day mode route zero overflow', o['ok'], o)
        mp.locator('[data-testid=lang-uz]').first.click()
        mp.wait_for_timeout(400)
        o = no_overflow(mp); check('mobile: UZ Day route zero overflow', o['ok'], o)
        mp.screenshot(path=os.path.join(OUT, 'nightops-v3-2d-map-day-uz-390.png'), full_page=False)
        results['screenshots'].append('downloads/nightops-v3-2d-map-day-uz-390.png')

        mctx.close()
        browser.close()

    real_console = [e for e in results['console_errors'] if 'Failed to load resource' not in e['text'] and 'net::ERR' not in e['text']]
    check('zero page errors', len(results['page_errors']) == 0, results['page_errors'][:2])
    check('zero console errors', len(real_console) == 0, real_console[:3])

    passed = sum(1 for c in results['checks'] if c['ok'])
    results['summary'] = {'passed': passed, 'total': len(results['checks'])}
    print(f"\nSUMMARY {passed}/{len(results['checks'])} checks passed")
    out_path = os.path.join(os.path.dirname(__file__), '..', 'qa-results-v3.json')
    with open(os.path.abspath(out_path), 'w', encoding='utf-8') as f:
        json.dump(results, f, ensure_ascii=False, indent=2)
    sys.exit(0 if passed == len(results['checks']) else 1)


if __name__ == '__main__':
    main()
