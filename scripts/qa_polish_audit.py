#!/usr/bin/env python3
"""NightOps copy & layout polish audit (live).

Runs 1440x900 and 390x844 × KO/UZ × Night/Day:
  - Landing hero hook copy (exact KO/UZ strings), ticker language purity, zero horizontal overflow
  - Every .card / .card-inset / .hero descendant stays inside its parent card's right edge
    (skipping content that is clipped by a scroll/overflow ancestor inside the card)
  - QualityTab notice template cards: title stays readable, copy button fully inside the card
  - All Manager tabs (Dispatch, Live, Buildings, Quality, Team) and Worker tabs (Today, Route,
    Cars, Learn, Me) via 1-tap demo sessions
  - Zero console errors and zero page errors
Saves:
  downloads/nightops-v2-quality-fixed-desktop.png
  downloads/nightops-v2-landing-ko-hook.png
  downloads/nightops-v2-landing-uz-hook.png
and qa-polish-results.json next to the repo root.
"""
import json
import os
import re
import sys
import time
from playwright.sync_api import sync_playwright

BASE = os.environ.get('NIGHTOPS_URL', 'https://nightops.useclasspilot.com')
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', 'downloads'))
os.makedirs(OUT, exist_ok=True)

results = {'checks': [], 'console_errors': [], 'page_errors': [], 'offenders': [], 'screenshots': [], 'scans': 0}


def check(name, cond, detail=''):
    results['checks'].append({'name': name, 'ok': bool(cond), 'detail': str(detail)[:400]})
    print(('PASS ' if cond else 'FAIL ') + name + (f' — {str(detail)[:240]}' if detail != '' else ''))
    return bool(cond)


HERO = {
    'ko': {
        'eyebrow': '지하 세차 현장 전용 OS',
        'h1': '지하 B1–B5 세차 동선, 한 번에 잡힌다.',
        'sub': '카톡 목록 붙여넣기 한 번이면 끝. 층별 3D 동선, 차량 기억, B5 오프라인까지.',
    },
    'uz': {
        'eyebrow': 'Yer osti avtoyuvish OS',
        'h1': 'B1–B5 garaj marshruti — bir soniyada tayyor.',
        'sub': 'Kakao ro‘yxatini joylang: qavatma-qavat 3D xarita, mashina xotirasi va B5 oflayn.',
    },
}

OVERFLOW_JS = r"""
(scopeSel) => {
  const root = document.querySelector(scopeSel) || document.body;
  const cardSel = '[class~="card"], [class~="card-inset"], [class~="hero"]';
  const allCards = Array.from(root.querySelectorAll(cardSel)).filter((el) => {
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    return r.width > 1 && r.height > 1 && cs.display !== 'none' && cs.visibility !== 'hidden';
  });
  const cardSet = new Set(allCards);
  const clippedInside = (el, card) => {
    const cr = card.getBoundingClientRect();
    let p = el.parentElement;
    while (p && p !== card && p !== document.body) {
      const cs = getComputedStyle(p);
      const clips = /(hidden|clip|auto|scroll)/.test(cs.overflowX) || /(hidden|clip|auto|scroll)/.test(cs.overflowY);
      if (clips) {
        const pr = p.getBoundingClientRect();
        if (pr.width > 0 && pr.right <= cr.right + 1) return true;
      }
      p = p.parentElement;
    }
    return false;
  };
  const out = [];
  const seen = new Set();
  for (const card of allCards) {
    const cr = card.getBoundingClientRect();
    for (const el of card.querySelectorAll('*')) {
      if (cardSet.has(el)) continue;
      let p = el.parentElement, nested = false;
      while (p && p !== card) { if (cardSet.has(p)) { nested = true; break; } p = p.parentElement; }
      if (nested) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
      if (cs.position === 'fixed') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      if (r.right <= cr.right + 1) continue;
      if (clippedInside(el, card)) continue;
      const cardId = (card.getAttribute('data-testid') || String(card.className)).slice(0, 50);
      const elId = el.tagName.toLowerCase()
        + (el.getAttribute('data-testid') ? '[' + el.getAttribute('data-testid') + ']' : '')
        + '.' + String(el.className).slice(0, 60);
      const key = cardId + '|' + elId;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ card: cardId, el: elId, overflowPx: Math.round((r.right - cr.right) * 10) / 10, text: (el.innerText || '').trim().slice(0, 40) });
    }
  }
  return out.slice(0, 30);
}
"""

DOC_OVERFLOW_JS = r"""
() => {
  const de = document.documentElement;
  const main = document.querySelector('[data-testid=main-content]');
  return {
    docOk: de.scrollWidth <= window.innerWidth + 1,
    docSW: de.scrollWidth, iw: window.innerWidth,
    mainOk: !main || main.scrollWidth <= main.clientWidth + 1,
    mainSW: main ? main.scrollWidth : null, mainCW: main ? main.clientWidth : null,
  };
}
"""

NOTICE_JS = r"""
() => {
  const keys = ['done', 'scratch', 'rework', 'move', 'cantwork'];
  return keys.map((k) => {
    const c = document.querySelector('[data-testid="notice-' + k + '"]');
    if (!c) return { key: k, missing: true };
    const cr = c.getBoundingClientRect();
    const h3 = c.querySelector('h3'); const btn = c.querySelector('button'); const pre = c.querySelector('pre');
    const hr = h3.getBoundingClientRect(); const br = btn.getBoundingClientRect(); const pr = pre.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(c).paddingRight) || 0;
    return {
      key: k, cardRight: cr.right, cardLeft: cr.left, innerRight: cr.right - pad,
      titleH: Math.round(hr.height * 10) / 10, titleW: Math.round(hr.width * 10) / 10,
      btnLeft: br.left, btnRight: br.right, btnW: Math.round(br.width * 10) / 10, btnH: Math.round(br.height * 10) / 10,
      btnInside: br.right <= cr.right - pad + 0.5 && br.left >= cr.left - 0.5,
      preInside: pr.right <= cr.right - pad + 0.5,
      titleInside: hr.right <= cr.right - pad + 0.5,
    };
  });
}
"""


def attach(page, label, bucket):
    page.on('console', lambda m: bucket['console_errors'].append({'ctx': label, 'text': m.text[:300]}) if m.type == 'error' else None)
    page.on('pageerror', lambda e: bucket['page_errors'].append({'ctx': label, 'text': str(e)[:400]}))


def audit_cards(page, label, scope='[data-testid=main-content]'):
    results['scans'] += 1
    off = page.evaluate(OVERFLOW_JS, scope)
    for o in off:
        o['ctx'] = label
        results['offenders'].append(o)
    return off


def audit_doc(page, label):
    d = page.evaluate(DOC_OVERFLOW_JS)
    ok = d['docOk'] and d['mainOk']
    check(f'{label}: no horizontal overflow', ok, d)
    return ok


def set_landing_appearance(page, lang, theme):
    # theme: 'dark' | 'light'
    cur_theme = page.evaluate("() => document.documentElement.dataset.theme || 'dark'")
    if cur_theme != theme:
        page.click('[data-testid=theme-toggle]')
        page.wait_for_timeout(500)
    page.locator('[data-testid=lang-' + lang + ']').first.click()
    page.wait_for_timeout(350)


def landing_scan(page, vp, lang, theme, bucket):
    label = f'landing {vp} {lang} {theme}'
    page.goto(BASE, wait_until='domcontentloaded')
    page.wait_for_selector('[data-testid=landing]', timeout=25000)
    page.wait_for_timeout(900)
    set_landing_appearance(page, lang, theme)
    # exact hero hook
    h1 = re.sub(r'\s+', ' ', page.locator('[data-testid=landing-hero] h1').inner_text()).strip()
    eyebrow = page.locator('[data-testid=landing-hero] span.inline-flex').first.inner_text().strip()
    sub = re.sub(r'\s+', ' ', page.locator('[data-testid=landing-hero] p').first.inner_text()).strip()
    exp = HERO[lang]
    check(f'{label}: hero headline exact', h1 == exp['h1'], h1)
    check(f'{label}: hero eyebrow exact', eyebrow == exp['eyebrow'], eyebrow)
    check(f'{label}: hero subhead exact', sub == exp['sub'], sub)
    whole = page.locator('[data-testid=landing]').inner_text()
    check(f'{label}: no legacy hero copy', ('밤새 비우는' not in whole) and ('Tun bo‘yi garajda' not in whole) and ('Qavat-baqavat' not in whole))
    # ticker language purity
    ticker = page.evaluate("""() => { const t = document.querySelector('[data-testid=landing] .np-marquee'); return t ? t.innerText : ''; }""")
    if lang == 'ko':
        check(f'{label}: ticker fully Korean', 'Tirnalish' not in ticker and 'Yuvish' not in ticker, ticker[:90])
    else:
        check(f'{label}: ticker fully Uzbek', ('기스주의' not in ticker) and ('Wax 세차' not in ticker) and ('Qavatma-qavat' in ticker), ticker[:90])
    # reveal all sections, then audit
    page.evaluate("""async () => { const sc = window; const h = document.documentElement.scrollHeight;
      for (let y = 0; y <= h; y += 500) { sc.scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); } sc.scrollTo(0, 0); }""")
    page.wait_for_timeout(700)
    audit_doc(page, label)
    off = audit_cards(page, label, '[data-testid=landing]')
    check(f'{label}: zero card-child overflow on landing', len(off) == 0, off[:4])
    # required hook screenshots — desktop, Night, at the top
    if vp == '1440x900' and theme == 'dark':
        page.evaluate("() => window.scrollTo(0, 0)")
        page.wait_for_timeout(300)
        fn = f'nightops-v2-landing-{lang}-hook.png'
        page.screenshot(path=os.path.join(OUT, fn), full_page=False)
        results['screenshots'].append('downloads/' + fn)
        results.setdefault('hook_copy', {})[lang] = {'h1': h1, 'eyebrow': eyebrow, 'sub': sub}


WORKER_TABS = ['tab-today', 'tab-route', 'tab-cars', 'tab-learn', 'tab-me']
MANAGER_TABS = ['tab-dispatch', 'tab-live', 'tab-buildings', 'tab-quality', 'tab-team']

ME_JS = r"""
() => {
  const main = document.querySelector('[data-testid=main-content]');
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const text = main.innerText;
  const cards = Array.from(main.querySelectorAll('.card-inset'));
  const findCard = (needle) => cards.find((c) => norm(c.innerText).toLowerCase().includes(needle.toLowerCase()));
  const cardText = (needle) => { const c = findCard(needle); return c ? norm(c.innerText) : null; };
  const lineCount = (el) => {
    if (!el) return -1;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n; const lines = [];
    while ((n = walker.nextNode())) {
      const t = n.data; if (!t.trim()) continue;
      const r = document.createRange(); let lastTop = null, cur = '';
      for (let k = 0; k < t.length; k++) { r.setStart(n, k); r.setEnd(n, k + 1); const b = r.getBoundingClientRect(); if (lastTop !== null && Math.abs(b.top - lastTop) > 2) { lines.push(cur); cur = ''; } lastTop = b.top; cur += t[k]; }
      lines.push(cur);
    }
    return lines;
  };
  const themeBtns = ['me-theme-dark', 'me-theme-light'].map((id) => {
    const b = document.querySelector('[data-testid=' + id + ']');
    if (!b) return { id, missing: true };
    const lines = lineCount(b);
    return { id, h: Math.round(b.getBoundingClientRect().height * 10) / 10, lines: lines.length, text: norm(b.innerText) };
  });
  const installP = Array.from(main.querySelectorAll('p')).find((p) => p.innerText.includes('→'));
  const installLines = installP ? lineCount(installP) : [];
  const dock = document.querySelector('nav[aria-label=tabs] > div');
  const active = document.querySelector('.tab-btn-on');
  let dockInfo = null;
  if (dock) {
    const r = dock.getBoundingClientRect(); const cs = getComputedStyle(dock); const ar = active ? active.getBoundingClientRect() : null; const acs = active ? getComputedStyle(active) : null;
    dockInfo = { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height), iw: window.innerWidth, ih: window.innerHeight,
      radius: parseFloat(cs.borderTopLeftRadius), backdrop: cs.backdropFilter || cs.webkitBackdropFilter, shadow: cs.boxShadow, activeRadius: acs ? parseFloat(acs.borderTopLeftRadius) : null,
      activeBg: acs ? acs.backgroundColor : null, activeText: active ? norm(active.innerText) : null };
  }
  return { text: norm(text), placeholders: text.match(/\{[A-Za-z0-9_]+\}/g) || [],
    totalDoneCard: cardText('Jami bajarilgan') ?? cardText('총 완료'), issuesCard: cardText('Muammo') ?? cardText('문제'),
    profile: norm(main.querySelector('.card') ? main.querySelector('.card').innerText : ''),
    roleLine: (Array.from(main.querySelectorAll('p')).find((p) => /^(Siz|현재):/.test(p.innerText.trim())) || {}).innerText || '',
    themeBtns, installLines, dock: dockInfo };
}
"""


def iphone_me_checks(page, lang, theme, bucket):
    label = f'iphone-me 390x844 {lang} {theme}'
    m = page.evaluate(ME_JS)
    check(f'{label}: no un-interpolated {{placeholder}} in MeTab', len(m['placeholders']) == 0, m['placeholders'])
    exp_issue = 'Muammo' if lang == 'uz' else '문제'
    check(f'{label}: issues KPI shows clean "{exp_issue}" + 0 (no {{N}})', m['issuesCard'] is not None and exp_issue.lower() in m['issuesCard'].lower() and '{' not in m['issuesCard'] and m['issuesCard'].rstrip().endswith('0'), m['issuesCard'])
    td = m['totalDoneCard'] or ''
    bad_unit = ('daq' in td.lower()) or ('분' in td) or (' min' in td.lower())
    check(f'{label}: Total Completed shows a count, not minutes', (not bad_unit) and any(u in td for u in [' ta', '대']), td)
    if lang == 'uz':
        check(f'{label}: profile localized (no NightOps 데모팀 / 작업자)', ('데모팀' not in m['profile']) and ('작업자' not in m['profile']) and ('NightOps demo jamoasi' in m['profile']) and ('Ishchi' in m['profile']), m['profile'][:120])
        check(f'{label}: header company localized in UZ', '데모팀' not in page.locator('[data-testid=app-shell] header').inner_text(), page.locator('[data-testid=app-shell] header').inner_text().replace('\n', ' · ')[:120])
        check(f'{label}: role line reads "Siz: Ishchi" (no raw worker)', 'Siz: Ishchi' in m['roleLine'] and 'worker' not in m['roleLine'].lower(), m['roleLine'])
    else:
        check(f'{label}: profile Korean (NightOps 데모팀 · 작업자)', ('NightOps 데모팀' in m['profile']) and ('작업자' in m['profile']), m['profile'][:120])
        check(f'{label}: role line reads "현재: 작업자" (no raw worker)', '현재: 작업자' in m['roleLine'] and 'worker' not in m['roleLine'].lower(), m['roleLine'])
    for tb in m['themeBtns']:
        check(f"{label}: theme button {tb['id']} label stays on one line", tb.get('missing') is not True and tb.get('lines') == 1 and tb.get('h', 99) <= 60, tb)
    il = m['installLines']
    split_word = any((not ln.endswith(' ')) and (i < len(il) - 1) and (not ln.endswith(('—', '-', '→', '.', ','))) for i, ln in enumerate(il[:-1]))
    check(f'{label}: install hint wraps only between words (no o‘/rnatiladi)', len(il) >= 1 and not split_word, il)
    d = m['dock']
    check(f'{label}: floating dock is a floating pill inside the viewport', bool(d) and d['left'] >= 8 and d['right'] <= d['iw'] - 8 and d['bottom'] <= d['ih'] - 4 and d['width'] <= d['iw'] - 24 and d['radius'] >= 24, d)
    check(f'{label}: dock has frosted glass + shadow + active pill', bool(d) and ('blur' in (d['backdrop'] or '')) and d['shadow'] not in ('none', '') and (d['activeRadius'] or 0) >= 16 and d['activeBg'] not in (None, 'rgba(0, 0, 0, 0)'), d)
    return m


def worker_scan(page, vp, lang, theme, bucket):
    label = f'worker {vp} {lang} {theme}'
    page.click('[data-testid=landing-demo]')
    page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=30000)
    page.wait_for_selector('[data-testid=today-hud]', timeout=15000)
    page.wait_for_timeout(900)
    check(f'{label}: app lang applied', page.get_attribute('[data-testid=app-shell]', 'data-lang') == lang,
          page.get_attribute('[data-testid=app-shell]', 'data-lang'))
    for t in WORKER_TABS:
        page.click(f'[data-testid={t}]')
        page.wait_for_timeout(900 if t == 'tab-route' else 450)
        txt = page.locator('[data-testid=main-content]').inner_text()
        ph = re.findall(r'\{[A-Za-z0-9_]+\}', txt)
        check(f'{label} {t}: no literal {{placeholder}} on screen', len(ph) == 0, ph)
        audit_doc(page, f'{label} {t}')
        off = audit_cards(page, label + ' ' + t)
        check(f'{label} {t}: zero card-child overflow', len(off) == 0, off[:4])
        if t == 'tab-me' and vp == '390x844':
            iphone_me_checks(page, lang, theme, bucket)
            if lang == 'uz' and theme in ('dark', 'light'):
                page.evaluate("() => { const m = document.querySelector('[data-testid=main-content]'); if (m) m.scrollTo(0, 0); }")
                page.wait_for_timeout(350)
                fn = f'nightops-v2-iphone-metab-uz-{theme}-390.png'
                page.screenshot(path=os.path.join(OUT, fn), full_page=False)
                results['screenshots'].append('downloads/' + fn)
                if theme == 'dark':
                    page.evaluate("() => { const m = document.querySelector('[data-testid=main-content]'); if (m) m.scrollTo(0, m.scrollHeight); }")
                    page.wait_for_timeout(450)
                    fn2 = 'nightops-v2-iphone-metab-install-uz-390.png'
                    page.screenshot(path=os.path.join(OUT, fn2), full_page=False)
                    results['screenshots'].append('downloads/' + fn2)
            if lang == 'ko' and theme == 'dark':
                page.evaluate("() => { const m = document.querySelector('[data-testid=main-content]'); if (m) m.scrollTo(0, 0); }")
                page.wait_for_timeout(350)
                fn = 'nightops-v2-iphone-metab-ko-dark-390.png'
                page.screenshot(path=os.path.join(OUT, fn), full_page=False)
                results['screenshots'].append('downloads/' + fn)
    # leave session → back to landing
    page.click('[data-testid=tab-me]')
    page.wait_for_timeout(300)
    page.click('[data-testid=me-leave]')
    page.wait_for_timeout(300)
    if page.locator('[data-testid=me-leave-confirm]').count():
        page.click('[data-testid=me-leave-confirm]')
    page.wait_for_selector('[data-testid=landing]', timeout=15000)
    page.wait_for_timeout(500)


def manager_scan(page, vp, lang, theme, bucket):
    label = f'manager {vp} {lang} {theme}'
    page.locator('#preview').scroll_into_view_if_needed()
    page.wait_for_timeout(500)
    page.click('[data-testid=cta-demo-manager]')
    page.wait_for_selector('[data-testid=app-shell][data-role=manager]', timeout=30000)
    page.wait_for_timeout(1100)
    for t in MANAGER_TABS:
        page.click(f'[data-testid={t}]')
        page.wait_for_timeout(900 if t == 'tab-buildings' else 500)
        if t == 'tab-quality':
            # fill the notice template with a real job so the longest Uzbek/Korean titles + notice body render
            sel = page.locator('[data-testid=q-notice-job]')
            if sel.count():
                opts = sel.locator('option').all()
                if len(opts) > 1:
                    val = opts[1].get_attribute('value')
                    if val:
                        sel.select_option(val)
                        page.wait_for_timeout(350)
            notes = page.evaluate(NOTICE_JS)
            check(f'{label} quality: 5 notice cards rendered', len(notes) == 5 and not any(n.get('missing') for n in notes), [n.get('key') for n in notes if n.get('missing')])
            for n in notes:
                if n.get('missing'):
                    continue
                ok = n['btnInside'] and n['preInside'] and n['titleInside']
                check(f"{label} quality notice-{n['key']}: copy button + title + body inside card", ok, n)
                if vp == '1440x900':
                    check(f"{label} quality notice-{n['key']}: title on one line (not squished) and button not stretched",
                          n['titleH'] <= 30 and n['btnW'] < 320, {'titleH': n['titleH'], 'btnW': n['btnW'], 'btnH': n['btnH']})
                    check(f"{label} quality notice-{n['key']}: title + button fit inside the row",
                          n['titleW'] + n['btnW'] + 12 <= n['innerRight'] - n['cardLeft'], {'titleW': n['titleW'], 'btnW': n['btnW'], 'innerW': round(n['innerRight'] - n['cardLeft'], 1)})
                else:
                    check(f"{label} quality notice-{n['key']}: title readable on mobile (<= 2 lines)",
                          n['titleH'] <= 56 and n['btnW'] <= (n['cardRight'] - n['cardLeft']), {'titleH': n['titleH'], 'btnW': n['btnW']})
            if vp == '1440x900' and lang == 'uz' and theme == 'dark':
                page.evaluate("""() => { const c = document.querySelector('[data-testid=notice-scratch]'); if (c) c.scrollIntoView({ block: 'center' }); }""")
                page.wait_for_timeout(500)
                fn = 'nightops-v2-quality-fixed-desktop.png'
                page.screenshot(path=os.path.join(OUT, fn), full_page=False)
                results['screenshots'].append('downloads/' + fn)
        audit_doc(page, f'{label} {t}')
        mtxt = page.locator('[data-testid=main-content]').inner_text()
        mph = re.findall(r'\{[A-Za-z0-9_]+\}', mtxt)
        check(f'{label} {t}: no literal {{placeholder}} on screen', len(mph) == 0, mph)
        off = audit_cards(page, label + ' ' + t)
        check(f'{label} {t}: zero card-child overflow', len(off) == 0, off[:4])


def logout_glitch_test(browser, vp_name, vps):
    """Demo logout: first tap lands on Landing immediately and stays out even when a slow
    /api/state or /api/live response from before the logout resolves afterwards."""
    label = f'logout {vp_name}'
    ctx = browser.new_context(viewport=vps, device_scale_factor=(2 if vp_name == '390x844' else 1),
                              is_mobile=(vp_name == '390x844'), has_touch=(vp_name == '390x844'))
    page = ctx.new_page()
    attach(page, label, results)
    # Slow down session/live poll responses (client-side) to reproduce the in-flight race deterministically.
    page.add_init_script("""(() => {
      const orig = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        const res = await orig(input, init);
        if (/\/api\/(state|live)/.test(url)) { await new Promise((r) => setTimeout(r, 1800)); }
        return res;
      };
    })();""")
    page.goto(BASE, wait_until='domcontentloaded')
    page.wait_for_selector('[data-testid=landing]', timeout=25000)
    page.wait_for_timeout(500)
    page.click('[data-testid=landing-demo]')
    page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=30000)
    page.wait_for_timeout(700)  # kick() /api/state poll is now in flight (slow response)
    page.click('[data-testid=tab-me]')
    page.wait_for_timeout(300)
    page.click('[data-testid=me-leave]')
    page.wait_for_selector('[data-testid=me-leave-confirm]', timeout=5000)
    t0 = time.time()
    page.click('[data-testid=me-leave-confirm]')
    first_tap = False
    try:
        page.wait_for_selector('[data-testid=landing]', timeout=1000)
        first_tap = True
    except Exception:
        first_tap = False
    dt = round((time.time() - t0) * 1000)
    check(f'{label}: Landing appears on the FIRST tap (sync logout)', first_tap and page.locator('[data-testid=app-shell]').count() == 0, f'{dt}ms')
    page.wait_for_timeout(2600)  # let the slow in-flight /api/state resolve
    check(f'{label}: stays logged out after slow in-flight /api/state resolves',
          page.locator('[data-testid=landing]').count() > 0 and page.locator('[data-testid=app-shell]').count() == 0,
          page.locator('[data-testid=app-shell]').count())
    tokens = page.evaluate("() => ({ cur: localStorage.getItem('np.currentSession'), auth: localStorage.getItem('np.authToken'), user: localStorage.getItem('np.authUser') })")
    check(f'{label}: localStorage session tokens cleared', tokens['cur'] is None and tokens['auth'] is None and tokens['user'] is None, tokens)
    idb = page.evaluate("""async () => {
      const open = () => new Promise((res, rej) => { const r = indexedDB.open('nightops-db'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const db = await open(); const tx = db.transaction(['kv', 'ops', 'photos'], 'readonly');
      const keys = await new Promise((res) => { const rq = tx.objectStore('kv').getAllKeys(); rq.onsuccess = () => res(rq.result); });
      return { snaps: keys.filter((k) => String(k).startsWith('np.snap.')), cur: keys.filter((k) => String(k) === 'np.currentSession'), ops: await new Promise((res) => { const rq = tx.objectStore('ops').count(); rq.onsuccess = () => res(rq.result); }), photos: await new Promise((res) => { const rq = tx.objectStore('photos').count(); rq.onsuccess = () => res(rq.result); }) };
    }""")
    check(f'{label}: IndexedDB has no stored session snapshot or demo queue after logout', len(idb['snaps']) == 0 and len(idb['cur']) == 0 and idb['ops'] == 0 and idb['photos'] == 0, idb)
    page.reload(wait_until='domcontentloaded')
    page.wait_for_selector('[data-testid=landing]', timeout=20000)
    page.wait_for_timeout(1200)
    check(f'{label}: stays logged out after page reload', page.locator('[data-testid=landing]').count() > 0 and page.locator('[data-testid=app-shell]').count() == 0)
    # second time: demo → manager live tab (polling /api/live) → role switch back → logout
    page.click('[data-testid=landing-demo]')
    page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=30000)
    page.wait_for_timeout(600)
    page.click('[data-testid=header-role-switch]')
    page.wait_for_selector('[data-testid=app-shell][data-role=manager]', timeout=15000)
    page.click('[data-testid=tab-live]')
    page.wait_for_timeout(700)  # /api/live in flight (slow response)
    page.click('[data-testid=header-role-switch]')
    page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=15000)
    page.click('[data-testid=tab-me]')
    page.wait_for_timeout(300)
    page.click('[data-testid=me-leave]')
    page.wait_for_selector('[data-testid=me-leave-confirm]', timeout=5000)
    page.click('[data-testid=me-leave-confirm]')
    ok2 = False
    try:
        page.wait_for_selector('[data-testid=landing]', timeout=1000)
        ok2 = True
    except Exception:
        ok2 = False
    check(f'{label}: second demo session logs out on the first tap too', ok2 and page.locator('[data-testid=app-shell]').count() == 0)
    page.wait_for_timeout(2600)
    check(f'{label}: second logout stays logged out after in-flight /api/live + /api/state resolve',
          page.locator('[data-testid=landing]').count() > 0 and page.locator('[data-testid=app-shell]').count() == 0)
    off = audit_cards(page, label, '[data-testid=landing]')
    check(f'{label}: landing clean after logout', len(off) == 0, off[:3])
    ctx.close()


def main():
    with sync_playwright() as p:
        chrome_bin = os.environ.get('CHROME_BIN', '/workspace/tools/bin/chrome-headless-shell')
        browser = p.chromium.launch(headless=True, executable_path=chrome_bin, args=[
            '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
            '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage',
        ])
        for vp, vps in [('1440x900', {'width': 1440, 'height': 900}), ('390x844', {'width': 390, 'height': 844})]:
            for lang in ('ko', 'uz'):
                for theme in ('dark', 'light'):
                    ctx = browser.new_context(viewport=vps, device_scale_factor=(2 if vp == '390x844' else 1),
                                              is_mobile=(vp == '390x844'), has_touch=(vp == '390x844'))
                    page = ctx.new_page()
                    attach(page, f'{vp} {lang} {theme}', results)
                    try:
                        landing_scan(page, vp, lang, theme, results)
                        worker_scan(page, vp, lang, theme, results)
                        manager_scan(page, vp, lang, theme, results)
                    except Exception as e:  # noqa: BLE001
                        check(f'{vp} {lang} {theme}: flow completed', False, repr(e)[:300])
                    ctx.close()
        # demo logout glitch regression — both viewports
        logout_glitch_test(browser, '1440x900', {'width': 1440, 'height': 900})
        logout_glitch_test(browser, '390x844', {'width': 390, 'height': 844})
        browser.close()

    ce = results['console_errors']
    pe = results['page_errors']
    check('zero page errors', len(pe) == 0, pe[:3])
    check('zero console errors', len(ce) == 0, ce[:3])
    check('zero card-child overflow offenders anywhere', len(results['offenders']) == 0, results['offenders'][:5])
    results['ok'] = all(c['ok'] for c in results['checks'])
    with open(os.path.join(os.path.dirname(__file__), '..', 'qa-polish-results.json'), 'w') as f:
        json.dump(results, f, ensure_ascii=False, indent=1)
    print('\nSUMMARY', sum(1 for c in results['checks'] if c['ok']), '/', len(results['checks']), 'checks passed; card scans:',
          results['scans'], '; offenders:', len(results['offenders']), '; page_errors:', len(pe), '; console_errors:', len(ce))
    sys.exit(0 if results['ok'] else 1)


if __name__ == '__main__':
    main()
