#!/usr/bin/env python3
"""NightOps v3.0.7 live QA — AI ChatGPT/Claude chat redesign, payroll/holiday wrap fixes,
calendar .ics sync (Worker + Manager) and separated Sign In / Sign Up auth.

Usage: python3 scripts/qa_v307_live.py [--url URL] [--out FILE]
"""
import argparse
import json
import os
import re
import sys
import time
import urllib.request
import urllib.error
from playwright.sync_api import sync_playwright

CHROME = os.environ.get('CHROME_BIN', '/workspace/tools/bin/chrome-headless-shell')
ARGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage']
CALM = "try { localStorage.setItem('nightops.theme.v2', 'dark'); } catch(e) {}"

TARGET_JS = r"""
(rootSel) => {
  const root = rootSel ? document.querySelector(rootSel) : document.body;
  if (!root) return { badCount: 999, bad: [] };
  const bad = [];
  const els = root.querySelectorAll('button, a, [role=button], select, input:not([type=hidden]):not([type=file]), textarea, summary');
  for (const el of els) {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (r.width < 1 || r.height < 1 || cs.visibility === 'hidden' || cs.display === 'none') continue;
    if (el.closest('[aria-hidden=true]')) continue;
    const testid = el.dataset.testid || '';
    const label = (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30);
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
      const fs = parseFloat(cs.fontSize || '14');
      if (fs < 16 && window.innerWidth <= 430) bad.push({ kind: 'input-font', px: fs, testid, label });
      continue;
    }
    if (r.width < 43.5 || r.height < 43.5) bad.push({ kind: 'target', w: Math.round(r.width), h: Math.round(r.height), testid, label });
  }
  return { badCount: bad.length, bad: bad.slice(0, 25) };
}
"""

AUDIT_JS = r"""
() => {
  const vw = window.innerWidth;
  const clippedPills = [];
  const brokenNumbers = [];
  const docOver = document.documentElement.scrollWidth - window.innerWidth;
  // clipped pill / button text
  for (const el of document.querySelectorAll('.chip, .btn-primary, .btn-quiet, button, a.btn-primary, a.btn-quiet')) {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (r.width < 1 || r.height < 1 || cs.display === 'none' || cs.visibility === 'hidden') continue;
    if (el.closest('[aria-hidden=true]')) continue;
    if (el.scrollWidth > el.clientWidth + 1 && !el.closest('.overflow-x-auto')) {
      clippedPills.push({ text: (el.textContent || '').trim().slice(0, 34), testid: el.dataset.testid || '', sw: el.scrollWidth, cw: el.clientWidth });
    }
  }
  // numbers / times / money must never wrap mid-token
  const numRe = /(-?\d[\d,]*\s*원|\d{1,2}:\d{2}(\s*[–-]\s*\d{1,2}:\d{2})?|\d{4}-\d{2}-\d{2})/;
  const isNumeric = (t) => /^\s*-?\d[\d,]*\s*원\s*$/.test(t) || /^\s*\d{1,2}:\d{2}(\s*[–-]\s*\d{1,2}:\d{2})?\s*$/.test(t) || /^\s*\d{4}-\d{2}-\d{2}\s*$/.test(t);
  for (const el of document.querySelectorAll('span, td, th, div, p, strong, b')) {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (r.width < 1 || r.height < 1 || cs.display === 'none' || cs.visibility === 'hidden') continue;
    if (el.children.length > 0) continue; // leaf text only
    const txt = (el.textContent || '').trim();
    if (!txt || txt.length > 40) continue;
    if (!isNumeric(txt) && !el.classList.contains('num')) continue;
    const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3;
    const lines = Math.round(r.height / lh);
    // count line fragments through a Range
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter((x) => x.width > 0.5 && x.height > 0.5);
    const tops = new Set(rects.map((x) => Math.round(x.top)));
    if (tops.size > 1) brokenNumbers.push({ text: txt.slice(0, 30), lines: tops.size, testid: el.dataset.testid || '', cls: (el.getAttribute('class') || '').slice(0, 40) });
    if (el.scrollWidth > el.clientWidth + 2 && cs.overflow !== 'visible') brokenNumbers.push({ text: txt.slice(0, 30), clipped: true, sw: el.scrollWidth, cw: el.clientWidth, testid: el.dataset.testid || '' });
  }
  // any element sticking out to the right of the viewport (excluding content inside horizontal scrollers)
  let rightOver = 0;
  for (const el of document.querySelectorAll('main *')) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (getComputedStyle(el).display === 'none') continue;
    if (el.closest('.overflow-x-auto, .overflow-hidden')) continue;
    if (r.right > vw + 1) rightOver++;
  }
  return { docOver, rightOver, clippedPills: clippedPills.slice(0, 20), brokenNumbers: brokenNumbers.slice(0, 20) };
}
"""


def api(url, method='GET', data=None, headers=None, timeout=70):
    h = {'User-Agent': 'Mozilla/5.0'}
    if headers:
        h.update(headers)
    body = None
    if data is not None:
        body = json.dumps(data).encode()
        h['content-type'] = 'application/json'
    req = urllib.request.Request(url, data=body, headers=h, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read()
            return resp.status, {k.lower(): v for k, v in resp.headers.items()}, raw
    except urllib.error.HTTPError as e:
        return e.code, {k.lower(): v for k, v in e.headers.items()}, e.read()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', default='https://nightops.useclasspilot.com')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'qa-v307-live.json'))
    ap.add_argument('--shots', default='/workspace/downloads')
    args = ap.parse_args()
    base = args.url.rstrip('/')
    R = {'url': base, 'timestamp': time.strftime('%Y-%m-%d %H:%M:%S'), 'checks': {}, 'errors': [], 'shots': []}
    passed = 0
    failed = 0

    def check(name, ok, detail=''):
        nonlocal passed, failed
        if ok:
            passed += 1
        else:
            failed += 1
        R['checks'][name] = {'ok': bool(ok), 'detail': str(detail)[:400]}
        print(('PASS ' if ok else 'FAIL ') + name + ('' if ok else f'  -> {str(detail)[:260]}'))

    def shot(page, name, full=False):
        os.makedirs(args.shots, exist_ok=True)
        p = os.path.join(args.shots, name)
        page.screenshot(path=p, full_page=full)
        R['shots'].append(p)
        return p

    # ── 1) API: calendar .ics (public holidays + token shifts) & AI DELETE cross-user 404 ──
    st, hd, raw = api(f'{base}/api/calendar.ics?lang=uz')
    ics = raw.decode('utf-8', 'replace')
    ct = hd.get('content-type', hd.get('Content-Type', ''))
    check('api: GET /api/calendar.ics 200 text/calendar + BEGIN:VCALENDAR', st == 200 and 'text/calendar' in ct.lower() and ics.startswith('BEGIN:VCALENDAR\r\n'), f'{st} {ct}')
    check('api: .ics has Christmas Eve 2026-12-24, 2026-12-31 and Seollal night-off VEVENTs',
          all(k in ics for k in ['UID:nightoff-2026-12-24@', 'UID:nightoff-2026-12-31@', 'nightoff-2027-02-05@', 'BEGIN:VEVENT', 'END:VEVENT']), ics[:120])
    long_lines = [l for l in ics.split('\r\n') if len(l.encode('utf-8')) > 75]
    check('api: .ics lines folded <=75 octets, CRLF only, Asia/Seoul VTIMEZONE', not long_lines and '\n' not in ics.replace('\r\n', '') and 'TZID:Asia/Seoul' in ics, f'long={len(long_lines)}')

    # two demo sessions for cross-user DELETE check
    stA, _, rawA = api(f'{base}/api/onboard', 'POST', {'role': 'worker', 'name': 'QA A', 'lang': 'uz', 'demo': True, 'company': {}, 'building': {}})
    stB, _, rawB = api(f'{base}/api/onboard', 'POST', {'role': 'worker', 'name': 'QA B', 'lang': 'uz', 'demo': True, 'company': {}, 'building': {}})
    A = json.loads(rawA) if stA == 200 else {}
    B = json.loads(rawB) if stB == 200 else {}
    tokA = (A.get('session') or {}).get('token', '')
    tokB = (B.get('session') or {}).get('token', '')
    check('api: demo sessions created for tenant test', bool(tokA and tokB), f'{stA}/{stB}')
    conv_id = ''
    if tokA:
        stC, _, rawC = api(f'{base}/api/ai/chat', 'POST', {'message': 'Qisqacha holat qanday?', 'lang': 'uz', 'role': 'worker'}, headers={'x-np-token': tokA})
        C = json.loads(rawC) if rawC else {}
        conv_id = C.get('conversation_id', '')
        check('api: AI chat creates conversation', stC == 200 and bool(conv_id) and bool(C.get('reply')), f'{stC} conv={bool(conv_id)} model={C.get("model")}')
    if conv_id and tokB:
        stX, _, rawX = api(f'{base}/api/ai/conversations/{conv_id}?role=worker', 'DELETE', headers={'x-np-token': tokB})
        check('api: DELETE conversation cross-user → 404 (not deleted)', stX == 404, stX)
        stL, _, rawL = api(f'{base}/api/ai/conversations?role=worker', 'GET', headers={'x-np-token': tokA})
        L = json.loads(rawL) if rawL else {}
        check('api: owner still sees conversation after cross-user delete attempt', any(c['id'] == conv_id for c in L.get('conversations', [])), L)
        stD, _, rawD = api(f'{base}/api/ai/conversations/{conv_id}?role=worker', 'DELETE', headers={'x-np-token': tokA})
        check('api: owner DELETE conversation → 200 {ok, deleted}', stD == 200 and json.loads(rawD or b'{}').get('deleted') == conv_id, rawD[:120])
        stL2, _, rawL2 = api(f'{base}/api/ai/conversations?role=worker', 'GET', headers={'x-np-token': tokA})
        L2 = json.loads(rawL2) if rawL2 else {}
        check('api: deleted conversation gone from list', not any(c['id'] == conv_id for c in L2.get('conversations', [])), L2)
        # .ics with a token includes shift VEVENTs
        stI, _, rawI = api(f'{base}/api/calendar.ics?lang=uz&token={tokA}')
        ics2 = rawI.decode('utf-8', 'replace')
        check('api: .ics with token adds shift VEVENTs', stI == 200 and 'UID:shift-' in ics2 and 'Tungi smena' in ics2, ics2[:80])

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=CHROME, args=ARGS)

        # ── 2) Worker mobile 390×844: AI redesign + MeTab calendar + wrap audit ──
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        ctx.add_init_script(CALM)
        page = ctx.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)[:200]))
        page.on('console', lambda m: errs.append(m.text[:200]) if m.type == 'error' else None)
        page.goto(base, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=landing]', timeout=30000)
        page.wait_for_timeout(500)

        # Auth screen (390): Sign In / Sign Up + role selection
        page.click('[data-testid=landing-signin]')
        page.wait_for_selector('[data-testid=auth-screen]', timeout=10000)
        page.wait_for_timeout(350)
        check('auth390: segmented Sign In selected by default', page.get_attribute('[data-testid=auth-tab-signin]', 'aria-selected') == 'true'
              and page.get_attribute('[data-testid=auth-tab-signup]', 'aria-selected') == 'false')
        check('auth390: Sign In view has Google/Kakao/Telegram + demo + invite',
              all(page.locator(f'[data-testid={t}]').count() > 0 for t in ['auth-google', 'auth-kakao', 'auth-telegram', 'auth-demo-box', 'auth-invite-toggle']))
        shot(page, 'nightops-auth-signin-390.png')
        ta = page.evaluate(TARGET_JS, '[data-testid=auth-screen]')
        check('auth390: Sign In touch targets & input font OK', ta['badCount'] == 0, ta)
        page.click('[data-testid=auth-tab-signup]')
        page.wait_for_selector('[data-testid=auth-signup-role-card]', timeout=5000)
        page.wait_for_timeout(250)
        check('auth390: Sign Up shows Worker/Manager role picker with invite input', page.get_attribute('[data-testid=auth-signup-role-worker]', 'aria-pressed') == 'true'
              and page.locator('[data-testid=auth-signup-invite-code]').is_visible())
        page.fill('[data-testid=auth-signup-invite-code]', 'ZEN-4K7')
        page.click('[data-testid=auth-signup-role-manager]')
        page.wait_for_timeout(150)
        check('auth390: choosing Manager hides invite code & persists choice',
              page.get_attribute('[data-testid=auth-signup-role-manager]', 'aria-pressed') == 'true'
              and page.locator('[data-testid=auth-signup-invite-code]').count() == 0
              and 'manager' in (page.evaluate("() => localStorage.getItem('np.signup.v1')") or '')
              and 'np_signup_role=manager' in (page.evaluate("() => document.cookie") or ''))
        page.click('[data-testid=auth-signup-role-worker]')
        page.fill('[data-testid=auth-signup-invite-code]', 'ZEN-4K7')
        page.wait_for_timeout(150)
        shot(page, 'nightops-auth-signup-390.png')
        ta2 = page.evaluate(TARGET_JS, '[data-testid=auth-screen]')
        au = page.evaluate(AUDIT_JS)
        check('auth390: Sign Up touch targets + zero overflow', ta2['badCount'] == 0 and au['docOver'] <= 0 and au['rightOver'] == 0, {'t': ta2, 'a': au})
        # OAuth URL carries role + prefs persisted before redirect (intercept navigation)
        page.route('**/api/auth/google*', lambda route: route.fulfill(status=200, content_type='text/html', body='<html><body>oauth-stub</body></html>'))
        page.click('[data-testid=auth-signup-role-manager]')
        page.wait_for_timeout(120)
        with page.expect_request(lambda r: '/api/auth/google' in r.url, timeout=8000) as ri:
            page.click('[data-testid=auth-google]')
        gurl = ri.value.url
        check('auth390: Sign Up Google OAuth request carries role=manager', 'role=manager' in gurl and 'from=' in gurl, gurl)
        page.unroute('**/api/auth/google*')
        page.goto(base, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=landing]', timeout=30000)
        page.wait_for_timeout(300)

        # Worker demo → AI
        page.click('[data-testid=landing-demo]')
        page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=30000)
        page.wait_for_timeout(700)
        page.click('[data-testid=ai-fab]')
        page.wait_for_selector('[data-testid=ai-panel]', timeout=8000)
        page.wait_for_timeout(450)
        shot(page, 'nightops-ai-chatgpt-empty-390.png')
        hdr = page.evaluate("""() => {
          const h = document.querySelector('[data-testid=ai-panel] header').getBoundingClientRect();
          const btns = ['ai-history-toggle', 'ai-new-chat', 'ai-close'].map((id) => { const r = document.querySelector(`[data-testid=${id}]`).getBoundingClientRect(); return { id, w: Math.round(r.width), h: Math.round(r.height) }; });
          const quick = document.querySelector('[data-testid=ai-quick]');
          const chips = [...quick.querySelectorAll('button')].map((b) => { const r = b.getBoundingClientRect(); const p = document.querySelector('[data-testid=ai-panel]').getBoundingClientRect(); return { text: b.textContent, l: r.left >= p.left, r: r.right <= p.right, h: Math.round(r.height) }; });
          return { hh: Math.round(h.height), btns, chips, flexWrap: getComputedStyle(quick).flexWrap, qsw: quick.scrollWidth, qcw: quick.clientWidth,
                   text: document.querySelector('[data-testid=ai-panel]').innerText };
        }""")
        R['checks']['aiHeader'] = hdr
        check('ai390: 1-row header 48–52px + 3 icon buttons ≥44px', 48 <= hdr['hh'] <= 52 and all(b['w'] >= 44 and b['h'] >= 44 for b in hdr['btns']), hdr['hh'])
        check('ai390: empty state has short prompt + 3 wrapped chips, no clipped text',
              'Bugungi smena bo‘yicha nima yordam kerak?' in hdr['text'] and len(hdr['chips']) == 3
              and hdr['flexWrap'] == 'wrap' and hdr['qsw'] <= hdr['qcw'] + 1 and all(c['l'] and c['r'] and c['h'] >= 44 for c in hdr['chips']),
              hdr['chips'])
        check('ai390: footer clutter removed (no "Faqat mening brigadam" / "30 kun tarixi")',
              'Faqat mening brigadam' not in hdr['text'] and '30 kun tarixi' not in hdr['text'])
        check('ai390: no history box floating in main chat when drawer closed', page.locator('[data-testid=ai-history-list]').count() == 0)
        ta3 = page.evaluate(TARGET_JS, '[data-testid=ai-panel]')
        check('ai390: AI sheet touch targets + 16px textarea OK', ta3['badCount'] == 0, ta3)
        au3 = page.evaluate(AUDIT_JS)
        check('ai390: empty state zero overflow / no wrapped numbers', au3['docOver'] <= 0 and au3['rightOver'] == 0 and not au3['brokenNumbers'], au3)

        # send first chat → reply
        page.fill('[data-testid=ai-input]', 'Keyingi mashina qaysi?')
        with page.expect_response(lambda r: '/api/ai/chat' in r.url and r.request.method == 'POST', timeout=70000) as ri1:
            page.click('[data-testid=ai-send]')
        r1 = ri1.value.json()
        page.wait_for_selector('[data-testid=ai-msg-assistant]', timeout=15000)
        page.wait_for_timeout(600)
        shot(page, 'nightops-ai-chatgpt-reply-390.png')
        styles = page.evaluate("""() => {
          const u = document.querySelector('[data-testid=ai-msg-user] > div');
          const a = document.querySelector('[data-testid=ai-msg-assistant] > div > div');
          const copy = document.querySelector('[data-testid^=ai-copy-]');
          const cr = copy ? copy.getBoundingClientRect() : null;
          return { userRadius: getComputedStyle(u).borderTopLeftRadius, userAlign: Math.round(u.getBoundingClientRect().right - u.parentElement.getBoundingClientRect().right),
                   aiBorder: getComputedStyle(a).borderTopWidth, aiBg: getComputedStyle(a).backgroundColor, aiW: Math.round(a.getBoundingClientRect().width),
                   copy: cr ? { w: Math.round(cr.width), h: Math.round(cr.height) } : null, reply: (document.querySelector('[data-testid=ai-msg-assistant]')||{}).innerText || '' };
        }""")
        R['checks']['aiReplyStyles'] = styles
        check('ai390: live AI reply (model, text) rendered', r1.get('reply') and len(styles['reply']) > 5, f'model={r1.get("model")} fallback={r1.get("fallback")}')
        check('ai390: user bubble rounded-2xl right; assistant borderless prose + 44px copy',
              styles['userRadius'] == '16px' and styles['aiBorder'] == '0px' and (styles['aiBg'] == 'rgba(0, 0, 0, 0)' or styles['aiBg'] == 'transparent')
              and styles['copy'] and styles['copy']['w'] >= 44 and styles['copy']['h'] >= 44, styles)

        # second chat + drawer with delete
        page.click('[data-testid=ai-new-chat]')
        page.wait_for_timeout(250)
        check('ai390: + New Chat clears the thread', page.locator('[data-testid=ai-msg-user]').count() == 0)
        page.fill('[data-testid=ai-input]', 'Bugun qolgan mashinalar va taxminiy vaqt?')
        with page.expect_response(lambda r: '/api/ai/chat' in r.url and r.request.method == 'POST', timeout=70000):
            page.click('[data-testid=ai-send]')
        page.wait_for_selector('[data-testid=ai-msg-assistant]', timeout=15000)
        page.wait_for_timeout(400)
        page.click('[data-testid=ai-history-toggle]')
        page.wait_for_selector('[data-testid=ai-history-list]', timeout=8000)
        page.wait_for_timeout(500)
        shot(page, 'nightops-ai-chatgpt-drawer-390.png')
        dr = page.evaluate("""() => {
          const d = document.querySelector('[data-testid=ai-history-list]');
          const r = d.getBoundingClientRect();
          const items = [...d.querySelectorAll('[data-testid^=ai-history-item-]')];
          const dels = [...d.querySelectorAll('[data-testid^=ai-delete-]')].map((b) => { const x = b.getBoundingClientRect(); return { w: Math.round(x.width), h: Math.round(x.height) }; });
          return { text: d.innerText, w: Math.round(r.width), left: Math.round(r.left), items: items.length, dels };
        }""")
        R['checks']['aiDrawer'] = dr
        check('ai390: drawer groups Today, shows saved chats, 44px delete buttons',
              'Bugun' in dr['text'] and dr['items'] >= 1 and len(dr['dels']) == dr['items'] and dr['w'] <= 320 and all(x['w'] >= 44 and x['h'] >= 44 for x in dr['dels']), dr)
        first_del = page.locator('[data-testid^=ai-delete-]').first
        del_id = (first_del.get_attribute('data-testid') or '').replace('ai-delete-', '')
        before_items = dr['items']
        with page.expect_response(lambda r: '/api/ai/conversations/' in r.url and r.request.method == 'DELETE', timeout=15000) as rd:
            first_del.click()
        del_status = rd.value.status
        page.wait_for_timeout(350)
        after_items = page.locator('[data-testid^=ai-history-item-]').count()
        check('ai390: individual delete calls DELETE /api/ai/conversations/:id and removes row optimistically',
              del_status == 200 and after_items == before_items - 1, f'{del_status} {before_items}->{after_items} id={del_id}')
        if after_items > 0:
            page.locator('[data-testid^=ai-history-item-]').first.click()
            page.wait_for_timeout(800)
            loaded = page.locator('[data-testid=ai-msg-assistant]').count() > 0
            check('ai390: 1-tap reopening a saved chat restores messages', loaded)
        # photo preview inside the pill composer
        page.click('[data-testid=ai-new-chat]')
        page.wait_for_timeout(200)
        page.set_input_files('[data-testid=ai-attach-input]', os.path.join(os.path.dirname(__file__), 'fixtures', 'car_sign.png'))
        page.wait_for_selector('[data-testid=ai-photo-preview]', timeout=15000)
        in_pill = page.evaluate("() => !!document.querySelector('[data-testid=ai-composer] [data-testid=ai-photo-preview] img')")
        page.click('[data-testid=ai-photo-remove]')
        page.wait_for_timeout(200)
        check('ai390: photo thumbnail preview with × lives inside pill composer', in_pill and page.locator('[data-testid=ai-photo-preview]').count() == 0, in_pill)
        page.click('[data-testid=ai-close]')
        page.wait_for_timeout(300)

        # Worker MeTab (Profilim) calendar section + wrap audit
        page.click('[data-testid=tab-me]')
        page.wait_for_timeout(700)
        page.locator('[data-testid=me-holidays]').scroll_into_view_if_needed()
        page.wait_for_timeout(400)
        shot(page, 'nightops-me-holidays-390.png')
        meh = page.evaluate("""() => {
          const c = document.querySelector('[data-testid=me-holidays]');
          const txt = c.innerText;
          const dl = document.querySelector('[data-testid=cal-download-ics]');
          const ap = document.querySelector('[data-testid=cal-apple]');
          const gg = document.querySelectorAll('[data-testid^=cal-google-]');
          return { txt: txt.slice(0, 400), ics: dl ? dl.getAttribute('href') : '', webcal: ap ? ap.getAttribute('href') : '',
                   google: gg.length, googleHref: gg[0] ? gg[0].getAttribute('href') : '', pays: txt.includes('(Pay)'),
                   payshanba: txt.includes('Payshanba'), time: txt.includes('21:00–03:00') };
        }""")
        R['checks']['meCalendar'] = meh
        check('me390: Worker Profilim has holiday calendar + .ics/Apple/Google sync',
              meh['payshanba'] and not meh['pays'] and meh['time'] and '/api/calendar.ics?token=' in meh['ics'] and 'lang=uz' in meh['ics']
              and meh['webcal'].startswith('webcal://nightops.useclasspilot.com/api/calendar.ics?') and meh['google'] >= 2
              and 'calendar.google.com/calendar/render?action=TEMPLATE' in meh['googleHref'] and 'dates=' in meh['googleHref'], meh)
        au_me = page.evaluate(AUDIT_JS)
        ta_me = page.evaluate(TARGET_JS, 'body')
        R['checks']['meAudit'] = au_me
        check('me390: UZ wrap/clip audit clean (no broken numbers, no clipped pills, no overflow)',
              au_me['docOver'] <= 0 and au_me['rightOver'] == 0 and not au_me['clippedPills'] and not au_me['brokenNumbers'], au_me)
        check('me390: touch targets OK on Profilim', ta_me['badCount'] == 0, ta_me)
        R['errors'] += [{'ctx': 'worker-390', 'text': e} for e in errs]
        ctx.close()

        # ── 3) Manager mobile 390×844: TeamTab payroll cards + holidays + calendar buttons ──
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        ctx.add_init_script(CALM)
        page = ctx.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)[:200]))
        page.on('console', lambda m: errs.append(m.text[:200]) if m.type == 'error' else None)
        page.goto(base, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=landing]', timeout=30000)
        page.wait_for_timeout(500)
        # Worker demo crew (1 worker) → switch to the Manager view, exactly like the user's phone session
        page.click('[data-testid=landing-demo]')
        page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=30000)
        page.wait_for_timeout(800)
        page.click('[data-testid=tab-me]')
        page.wait_for_timeout(500)
        page.click('[data-testid=me-role-switch]')
        page.wait_for_selector('[data-testid=tab-team]', timeout=10000)
        page.wait_for_timeout(500)
        page.click('[data-testid=tab-team]')
        page.wait_for_selector('[data-testid=team-attendance-card]', timeout=15000)
        page.wait_for_timeout(900)
        page.locator('[data-testid=payroll-cards]').scroll_into_view_if_needed()
        page.wait_for_timeout(350)
        shot(page, 'nightops-team-payroll-390.png')
        pay = page.evaluate("""() => {
          const cards = [...document.querySelectorAll('[data-testid=payroll-card]')];
          const tbl = document.querySelector('[data-testid=payroll-table]');
          const cardInfo = cards.map((c) => {
            const net = c.querySelector('[data-testid=payroll-card-net]');
            const ded = c.querySelector('[data-testid=payroll-card-deduction]');
            const out = (el) => { const r = el.getBoundingClientRect(); const range = document.createRange(); range.selectNodeContents(el); const rects = [...range.getClientRects()].filter(x => x.width > 0.5); return { text: el.textContent.trim(), lines: new Set(rects.map(x => Math.round(x.top))).size, sw: el.scrollWidth, cw: el.clientWidth, fits: r.right <= c.getBoundingClientRect().right + 0.5 && r.left >= c.getBoundingClientRect().left - 0.5 }; };
            return { net: out(net), ded: out(ded), text: c.innerText.replace(/\\n/g, ' | ').slice(0, 140) };
          });
          return { count: cards.length, tableVisible: !!(tbl && tbl.offsetParent !== null), cardsVisible: cards.some((c) => c.offsetParent !== null), cardInfo };
        }""")
        R['checks']['payrollMobile'] = pay
        check('team390: payroll uses stacked cards on mobile (table hidden), numbers never wrap',
              pay['count'] >= 1 and pay['cardsVisible'] and not pay['tableVisible']
              and all(x['net']['lines'] == 1 and x['ded']['lines'] == 1 and x['net']['sw'] <= x['net']['cw'] + 1 and x['ded']['sw'] <= x['ded']['cw'] + 1 and x['net']['fits'] and x['ded']['fits'] for x in pay['cardInfo']),
              pay['cardInfo'])
        # holidays card
        page.locator('[data-testid=team-holidays]').scroll_into_view_if_needed()
        page.wait_for_timeout(350)
        shot(page, 'nightops-team-holidays-390.png')
        hol = page.evaluate("""() => {
          const c = document.querySelector('[data-testid=team-holidays]');
          const txt = c.innerText;
          const timeSpan = [...c.querySelectorAll('span')].find((s) => /^\\(?21:00[–-]03:00\\)?$/.test(s.textContent.trim()));
          let timeLines = null, timeText = '';
          if (timeSpan) { const range = document.createRange(); range.selectNodeContents(timeSpan); timeText = timeSpan.textContent.trim(); timeLines = new Set([...range.getClientRects()].filter(x => x.width > 0.5).map(x => Math.round(x.top))).size; }
          const subSpan = [...c.querySelectorAll('span')].find((s) => s.textContent.includes('Bayramdan oldingi'));
          let subLines = null; if (subSpan) { subLines = Math.round(subSpan.getBoundingClientRect().height / (parseFloat(getComputedStyle(subSpan).lineHeight) || 18)); }
          const xmas = document.querySelector('[data-testid=holiday-2026-12-24]');
          const xmasRange = xmas ? (() => { const range = document.createRange(); range.selectNodeContents(xmas); return [...range.getClientRects()].filter(x => x.width > 0.5).map(r => r.top); })() : [];
          const googles = [...document.querySelectorAll('[data-testid=team-holidays] a[data-testid^=cal-google-]')].map(a => a.getAttribute('href'));
          const dl = document.querySelector('[data-testid=cal-download-ics]');
          const ap = document.querySelector('[data-testid=cal-apple]');
          return { pays: txt.includes('(Pay)'), payshanba: txt.includes('Payshanba'), xmasText: xmas ? xmas.innerText.replace(/\\n/g, ' ') : '',
                   timeText, timeLines, subLines, googles: googles.length, g0: googles[0] || '',
                   ics: dl ? dl.getAttribute('href') : '', webcal: ap ? ap.getAttribute('href') : '',
                   shiftGoogle: !!document.querySelector('[data-testid=cal-shift-google]') };
        }""")
        R['checks']['teamHolidayMobile'] = hol
        check('team390: holiday card clean Uzbek (Payshanba · Tungi dam, no "(Pay)") + 21:00–03:00 never wraps',
              hol['payshanba'] and not hol['pays'] and 'Payshanba' in hol['xmasText'] and 'Tungi dam' in hol['xmasText']
              and hol['timeLines'] == 1 and (hol['subLines'] is None or hol['subLines'] <= 1), hol)
        check('team390: calendar sync buttons + Google links wired (.ics / webcal / TEMPLATE)',
              '/api/calendar.ics?token=' in hol['ics'] and 'lang=uz' in hol['ics'] and hol['webcal'].startswith('webcal://nightops.useclasspilot.com/api/calendar.ics?')
              and hol['googles'] >= 5 and 'calendar.google.com/calendar/render?action=TEMPLATE' in hol['g0'] and 'dates=' in hol['g0'] and hol['shiftGoogle'], hol)
        au_team = page.evaluate(AUDIT_JS)
        ta_team = page.evaluate(TARGET_JS, 'body')
        R['checks']['teamAudit'] = au_team
        check('team390: UZ wrap/clip audit clean on TeamTab (no broken numbers, no clipped pills, no overflow)',
              au_team['docOver'] <= 0 and au_team['rightOver'] == 0 and not au_team['clippedPills'] and not au_team['brokenNumbers'], au_team)
        check('team390: touch targets OK on TeamTab', ta_team['badCount'] == 0, ta_team)
        # download .ics link actually returns a valid file (with session token in href)
        if hol['ics']:
            stIcs, hdIcs, rawIcs = api(base + hol['ics'] if hol['ics'].startswith('/') else hol['ics'])
            check('team390: Download .ics href returns 200 text/calendar + BEGIN:VCALENDAR', stIcs == 200 and 'text/calendar' in (hdIcs.get('content-type') or '').lower() and rawIcs.decode('utf-8', 'replace').startswith('BEGIN:VCALENDAR'), f'{stIcs} {hdIcs.get("content-type")}')
        R['errors'] += [{'ctx': 'manager-390', 'text': e} for e in errs]
        ctx.close()

        # ── 4) Desktop 1440×900: Manager payroll table + AI chat + Auth Sign Up ──
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
        ctx.add_init_script(CALM)
        page = ctx.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append('PAGEERROR ' + str(e)[:200]))
        page.on('console', lambda m: errs.append(m.text[:200]) if m.type == 'error' else None)
        page.goto(base, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=landing]', timeout=30000)
        page.wait_for_timeout(500)
        # Auth 1440
        page.click('[data-testid=landing-signin]')
        page.wait_for_selector('[data-testid=auth-screen]', timeout=10000)
        page.wait_for_timeout(300)
        shot(page, 'nightops-auth-signin-1440.png')
        page.click('[data-testid=auth-tab-signup]')
        page.wait_for_selector('[data-testid=auth-signup-role-card]', timeout=5000)
        page.click('[data-testid=auth-signup-role-manager]')
        page.wait_for_timeout(250)
        shot(page, 'nightops-auth-signup-1440.png')
        au_auth = page.evaluate(AUDIT_JS)
        check('auth1440: Sign Up role picker clean (no overflow/clipped pills)',
              page.locator('[data-testid=auth-signup-role-manager]').get_attribute('aria-pressed') == 'true' and au_auth['docOver'] <= 0 and not au_auth['clippedPills'], au_auth)
        # Manager 1440 (worker demo crew switched to Manager view so the payroll table has a worker row)
        page.goto(base, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=landing]', timeout=30000)
        page.wait_for_timeout(500)
        page.click('[data-testid=landing-demo]')
        page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=30000)
        page.wait_for_timeout(800)
        page.click('[data-testid=tab-me]')
        page.wait_for_timeout(500)
        page.click('[data-testid=me-role-switch]')
        page.wait_for_selector('[data-testid=tab-team]', timeout=10000)
        page.wait_for_timeout(500)
        page.click('[data-testid=tab-team]')
        page.wait_for_selector('[data-testid=team-attendance-card]', timeout=15000)
        page.wait_for_timeout(900)
        page.locator('[data-testid=payroll-table]').scroll_into_view_if_needed()
        page.wait_for_timeout(300)
        payd = page.evaluate("""() => {
          const tbl = document.querySelector('[data-testid=payroll-table]');
          const wrap = tbl.closest('.overflow-x-auto');
          const cells = [...tbl.querySelectorAll('td, th')].slice(0, 14).map((c) => { const r = c.getBoundingClientRect(); const range = document.createRange(); range.selectNodeContents(c); const tops = new Set([...range.getClientRects()].filter(x => x.width > 0.5).map(x => Math.round(x.top))); return { t: c.innerText.trim().slice(0, 16), lines: tops.size, ws: getComputedStyle(c).whiteSpace }; });
          return { visible: tbl.offsetParent !== null, overX: wrap ? getComputedStyle(wrap).overflowX : '', minW: getComputedStyle(tbl).minWidth, cells };
        }""")
        R['checks']['payrollDesktop'] = payd
        check('team1440: desktop payroll table visible in overflow-x-auto with nowrap cells (no mid-number wrap)',
              payd['visible'] and payd['overX'] == 'auto' and all(c['ws'] == 'nowrap' and c['lines'] == 1 for c in payd['cells']), payd['cells'][:5])
        shot(page, 'nightops-team-1440.png')
        au_d = page.evaluate(AUDIT_JS)
        check('team1440: desktop audit clean', au_d['docOver'] <= 0 and not au_d['brokenNumbers'], au_d)

        # AI 1440 with reply
        page.click('[data-testid=ai-fab]')
        page.wait_for_selector('[data-testid=ai-panel]', timeout=8000)
        page.wait_for_timeout(400)
        page.fill('[data-testid=ai-input]', 'Bugun holat qanday?')
        with page.expect_response(lambda r: '/api/ai/chat' in r.url and r.request.method == 'POST', timeout=70000) as ri1440:
            page.click('[data-testid=ai-send]')
        page.wait_for_selector('[data-testid=ai-msg-assistant]', timeout=15000)
        page.wait_for_timeout(500)
        shot(page, 'nightops-ai-chatgpt-1440.png')
        desk = page.evaluate("""() => {
          const p = document.querySelector('[data-testid=ai-panel]').getBoundingClientRect();
          const h = document.querySelector('[data-testid=ai-panel] header').getBoundingClientRect();
          const c = document.querySelector('[data-testid=ai-composer]').getBoundingClientRect();
          return { pw: Math.round(p.width), ph: Math.round(p.height), left: Math.round(p.left), right: Math.round(p.right), hh: Math.round(h.height), cw: Math.round(c.width), vw: window.innerWidth };
        }""")
        R['checks']['ai1440'] = desk
        check('ai1440: centered ~576px sheet, 52px header, pill composer inside', desk['pw'] <= 600 and abs((desk['left'] + desk['right']) / 2 - desk['vw'] / 2) <= 2 and 48 <= desk['hh'] <= 52 and desk['cw'] < desk['pw'], desk)
        # Enter sends on desktop
        page.fill('[data-testid=ai-input]', 'Rahmat')
        with page.expect_response(lambda r: '/api/ai/chat' in r.url and r.request.method == 'POST', timeout=70000):
            page.keyboard.press('Enter')
        page.wait_for_timeout(500)
        check('ai1440: Enter sends on desktop, composer clears', page.input_value('[data-testid=ai-input]') == '')
        au_ai_d = page.evaluate(AUDIT_JS)
        check('ai1440: no overflow / broken numbers in AI sheet', au_ai_d['docOver'] <= 0 and not au_ai_d['brokenNumbers'], au_ai_d)
        R['errors'] += [{'ctx': 'manager-1440', 'text': e} for e in errs]
        ctx.close()
        browser.close()

    R['summary'] = {'passed': passed, 'failed': failed, 'total': passed + failed, 'errors': len(R['errors'])}
    # Never persist session tokens embedded in .ics/webcal hrefs.
    blob = re.sub(r'token=[A-Za-z0-9_%.\-]+', 'token=<redacted>', json.dumps(R, ensure_ascii=False, indent=1))
    with open(args.out, 'w') as f:
        f.write(blob)
    print(f'\nTOTAL {passed}/{passed + failed} PASS, {failed} FAIL, errors={len(R["errors"])} -> {args.out}')
    if R['errors']:
        print('ERRORS:', R['errors'][:4])
    sys.exit(0 if failed == 0 and not R['errors'] else 1)


if __name__ == '__main__':
    main()
