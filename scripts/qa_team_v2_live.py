#!/usr/bin/env python3
"""Live QA — v3.0.8 Manager Jamoa (TeamTab):
  1) mobile KPI stacked cards (< sm) — 100% width at 390, zero horizontal scroll, 4-stat grid + 4-bar trend;
     desktop table stays for ≥ sm.
  2) optimistic attendance — tap Keldi / Kasallik / Kelmadi flips the status chip AND the payroll
     counts in < 50 ms while POST /api/attendance is stalled, persists after the response, and
     rolls back if the request fails.

Writes qa-team-v2-results.json and downloads/nightops-kpi-cards-390.png (+ -day, -1440, -320).
"""
import argparse
import json
import os
import time
from playwright.sync_api import sync_playwright

CHROME = os.environ.get('CHROME_BIN', '/workspace/tools/bin/chrome-headless-shell')
ARGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage']
DL = '/workspace/downloads'
DEFAULT_URL = 'https://nightops.useclasspilot.com/'

# Stalls POST /api/attendance (default 900 ms) so an optimistic UI flip is provably not waiting on the server.
# `window.__attFailNext = true` makes the next POST fail (503) after 120 ms to exercise rollback.
FETCH_WRAPPER = r"""
(() => {
  const orig = window.fetch.bind(window);
  window.__attCalls = [];
  window.__attDelay = 900;
  window.__attFailNext = false;
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
    if (String(url).includes('/api/attendance') && method === 'POST') {
      let body = null;
      try { body = JSON.parse((init && init.body) || '{}'); } catch (e) {}
      window.__attCalls.push({ t: performance.now(), status: body && body.status, session_id: body && body.session_id });
      if (window.__attFailNext) {
        window.__attFailNext = false;
        await new Promise((r) => setTimeout(r, 120));
        return new Response(JSON.stringify({ error: 'simulated offline' }), { status: 503, headers: { 'content-type': 'application/json' } });
      }
      await new Promise((r) => setTimeout(r, Number(window.__attDelay ?? 900)));
    }
    return orig(input, init);
  };
})();
"""

KPI_JS = r"""
() => {
  const r1 = (v) => Math.round(v * 10) / 10;
  const vis = (el) => !!(el && el.offsetParent !== null);
  const wrap = document.querySelector('[data-testid=team-kpi-cards]');
  const table = document.querySelector('[data-testid=team-kpi-table]');
  const cards = wrap ? [...wrap.querySelectorAll('[data-testid=team-kpi-card]')] : [];
  const cardInfo = cards.map((card) => {
    const cr = card.getBoundingClientRect();
    const stats = [...card.querySelectorAll('[data-testid^=kpi-card-]')].map((s) => {
      const r = s.getBoundingClientRect();
      return { tid: s.dataset.testid, text: s.textContent.trim(), left: r1(r.left), top: r1(r.top), right: r1(r.right),
               w: r1(r.width), sw: s.scrollWidth, cw: s.clientWidth,
               parentW: r1(s.parentElement.getBoundingClientRect().width), parentSW: s.parentElement.scrollWidth, parentCW: s.parentElement.clientWidth };
    });
    const trend = card.querySelector('[data-testid=weekly-trend]');
    const over = [];
    for (const el of card.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || getComputedStyle(el).display === 'none') continue;
      if (r.right > cr.right + 0.6 || r.left < cr.left - 0.6) {
        over.push({ tag: el.tagName, cls: String(el.className || '').slice(0, 50), text: (el.textContent || '').trim().slice(0, 30),
                    left: r1(r.left), right: r1(r.right), cardL: r1(cr.left), cardR: r1(cr.right) });
      }
    }
    const trendR = trend ? trend.getBoundingClientRect() : null;
    return {
      w: r1(cr.width), left: r1(cr.left), right: r1(cr.right), scrollW: card.scrollWidth, clientW: card.clientWidth,
      text: card.innerText.replace(/\n+/g, ' | ').slice(0, 240),
      stats, hasTrend: !!trend, trendBars: trend ? trend.querySelectorAll('div[title]').length : 0,
      trendIn: trendR ? (trendR.right <= cr.right + 0.5 && trendR.left >= cr.left - 0.5) : false,
      over: over.slice(0, 4),
    };
  });
  const cellInfo = cards.length ? [...cards[0].querySelectorAll('.grid > div')].map((d) => {
    const r = d.getBoundingClientRect();
    const kids = [...d.children];
    const linesOf = (el) => {
      if (!el) return 0;
      const cs = getComputedStyle(el);
      const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3;
      return Math.max(1, Math.round(el.getBoundingClientRect().height / lh));
    };
    return { l: r1(r.left), t: r1(r.top), w: r1(r.width), label: kids[0] ? kids[0].textContent.trim() : '',
             labelLines: linesOf(kids[0]), valLines: linesOf(kids[1]), val: kids[1] ? kids[1].textContent.trim() : '' };
  }) : [];
  const wr = wrap ? wrap.getBoundingClientRect() : null;
  return {
    sw: document.documentElement.scrollWidth, iw: window.innerWidth,
    cardsVisible: vis(wrap), tableVisible: vis(table),
    cardsCount: cards.length,
    wrap: wr ? { left: r1(wr.left), right: r1(wr.right), w: r1(wr.width), scrollW: wrap.scrollWidth, clientW: wrap.clientWidth } : null,
    cardInfo, cellInfo,
  };
}
"""

ATT_STATE_JS = r"""
(id) => {
  const row = document.querySelector(`[data-testid="attendance-row-${id}"]`);
  if (!row) return null;
  const chip = row.querySelector('.chip');
  const rows = [...document.querySelectorAll('[data-testid^="attendance-row-"]')];
  const idx = rows.indexOf(row);
  const pcard = document.querySelectorAll('[data-testid="payroll-card"]')[idx];
  const btnCls = (st) => { const b = document.querySelector(`[data-testid="attendance-${id}-${st}"]`); return b ? b.className : ''; };
  return {
    idx, chip: chip ? chip.textContent.trim() : '',
    sel: { present: btnCls('present').includes('bg-accent'), sick: btnCls('sick').includes('bg-warn'), absent: btnCls('absent').includes('bg-bad') },
    counts: pcard ? [...pcard.querySelectorAll('.grid.grid-cols-3 .num')].map((x) => x.textContent.trim()) : [],
    net: pcard && pcard.querySelector('[data-testid=payroll-card-net]') ? pcard.querySelector('[data-testid=payroll-card-net]').textContent.trim() : '',
    ded: pcard && pcard.querySelector('[data-testid=payroll-card-deduction]') ? pcard.querySelector('[data-testid=payroll-card-deduction]').textContent.trim() : '',
    netAll: [...document.querySelectorAll('[data-testid=payroll-card-net]')].map((x) => x.textContent.trim()),
    calls: (window.__attCalls || []).length,
  };
}
"""

ATT_TAP_JS = r"""
({ id, status }) => new Promise((resolve) => {
  const row = document.querySelector(`[data-testid="attendance-row-${id}"]`);
  const chip = row.querySelector('.chip');
  const btn = document.querySelector(`[data-testid="attendance-${id}-${status}"]`);
  const rows = [...document.querySelectorAll('[data-testid^="attendance-row-"]')];
  const idx = rows.indexOf(row);
  const pcard = document.querySelectorAll('[data-testid="payroll-card"]')[idx];
  const read = () => ({
    chip: chip.textContent.trim(),
    counts: pcard ? [...pcard.querySelectorAll('.grid.grid-cols-3 .num')].map((x) => x.textContent.trim()) : [],
    net: pcard && pcard.querySelector('[data-testid=payroll-card-net]') ? pcard.querySelector('[data-testid=payroll-card-net]').textContent.trim() : '',
  });
  const before = read();
  const t0 = performance.now();
  let done = false;
  const finish = (after, how) => {
    if (done) return; done = true; obs.disconnect();
    resolve({ ms: Math.round((performance.now() - t0) * 10) / 10, how, before, after });
  };
  const obs = new MutationObserver(() => {
    const after = read();
    if (after.chip === before.chip) return;
    // require both the status chip and the payroll counts to have flipped in the same commit
    if (JSON.stringify(after.counts) !== JSON.stringify(before.counts)) finish(after, 'mutation');
  });
  obs.observe(document.querySelector('[data-testid=team-attendance-card]'), { subtree: true, childList: true, attributes: true, characterData: true });
  btn.click();
  setTimeout(() => finish(read(), 'timeout'), 500);
})
"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', default=DEFAULT_URL)
    args = ap.parse_args()
    base = args.url
    R = {'url': base, 'timestamp': time.strftime('%Y-%m-%d %H:%M:%S'), 'checks': [], 'shots': [], 'errors': []}

    def check(name, ok, detail=''):
        R['checks'].append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:500]})
        print(('PASS ' if ok else 'FAIL ') + name + (f' — {str(detail)[:260]}' if detail != '' else ''))
        return bool(ok)

    def enter_manager(page):
        page.goto(base, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=landing]', timeout=30000)
        page.wait_for_timeout(600)
        page.click('[data-testid=landing-demo]')
        page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=30000)
        page.wait_for_timeout(900)
        page.click('[data-testid=tab-me]')
        page.wait_for_timeout(500)
        page.click('[data-testid=me-role-switch]')
        page.wait_for_selector('[data-testid=tab-team]', timeout=10000)
        page.wait_for_timeout(500)
        page.click('[data-testid=tab-team]')
        page.wait_for_selector('[data-testid=team-attendance-card]', timeout=15000)
        page.wait_for_timeout(1000)

    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True, executable_path=CHROME, args=ARGS)

        def make_page(width, height, mobile, theme, lang, suffix):
            ctx = b.new_context(viewport={'width': width, 'height': height}, device_scale_factor=2 if mobile else 1,
                                is_mobile=mobile, has_touch=mobile)
            ctx.add_init_script(
                f"try {{ localStorage.setItem('nightops.theme.v2', '{theme}'); localStorage.setItem('np.lang', '{lang}'); }} catch(e) {{}}\n" + FETCH_WRAPPER)
            page = ctx.new_page()
            errs = []
            page.on('pageerror', lambda e: errs.append(str(e)[:200]))
            page.on('console', lambda m: errs.append(m.text[:200]) if m.type == 'error' else None)
            return ctx, page, errs, f'{width}-{theme}-{lang}{suffix}'

        # ── 1) 390×844 UZ dark: KPI cards + optimistic attendance ──
        ctx, page, errs, label = make_page(390, 844, True, 'dark', 'uz', '')
        try:
            enter_manager(page)
            kpi = page.evaluate(KPI_JS)
            R['kpi390'] = kpi
            check('390: mobile KPI stacked cards visible, desktop table hidden',
                  kpi['cardsVisible'] and not kpi['tableVisible'] and kpi['cardsCount'] >= 1,
                  f"cardsVisible={kpi['cardsVisible']} tableVisible={kpi['tableVisible']} cards={kpi['cardsCount']}")
            check('390: zero horizontal overflow (page)', kpi['sw'] == kpi['iw'], f"{kpi['sw']} / {kpi['iw']}")
            wrap_ok = kpi['wrap'] and kpi['wrap']['scrollW'] <= kpi['wrap']['clientW'] + 1 and kpi['wrap']['right'] <= kpi['iw']
            check('390: KPI section has zero horizontal scroll (scrollWidth == clientWidth)',
                  wrap_ok, kpi['wrap'])
            cards = kpi['cardInfo']
            check('390: every KPI card fits 100% inside 390px with no child overflow',
                  all(c['right'] <= kpi['iw'] and c['left'] >= 0 and c['scrollW'] <= c['clientW'] + 1 and not c['over'] for c in cards),
                  [(c['w'], c['left'], c['right'], c['scrollW'], c['clientW'], c['over']) for c in cards])
            check('390: card header has name, role pill and 30d line',
                  all(('30d ·' in c['text']) and any(t in c['text'] for t in ('Ishchi', 'Menejer', '작업자')) for c in cards),
                  [c['text'][:120] for c in cards])
            stats_ok = all(
                [s['tid'] for s in c['stats']] == ['kpi-card-cars', 'kpi-card-avg', 'kpi-card-rate', 'kpi-card-issues']
                and all(s['sw'] <= s['cw'] + 1 and s['parentSW'] <= s['parentCW'] + 1 and s['right'] <= c['right'] + 0.5 for s in c['stats'])
                for c in cards)
            check('390: 4 compact stats (ta/tun · daq/mashina · Muammo % · Muammo) fit their cells',
                  stats_ok, [c['stats'] for c in cards])
            # compact 2×2 stat grid on 390 (2 cols × 2 rows), no cell overflow
            cells = kpi['cellInfo']
            check('390: stat grid is a compact 2×2 grid (2 cols × 2 rows)',
                  len(cells) == 4 and len({round(x['t']) for x in cells}) == 2 and len({round(x['l']) for x in cells}) == 2, cells)
            check('390: every stat label & value stays on one line (no mid-word wrap)',
                  all(c['labelLines'] == 1 and c['valLines'] == 1 for c in cells), cells)
            check('390: weekly mini-trend lives inside every card (up to 4 bars)',
                  all(c['hasTrend'] and c['trendIn'] and c['trendBars'] <= 4 for c in cards),
                  [(c['hasTrend'], c['trendBars'], c['trendIn']) for c in cards])
            # screenshot — heading + KPI cards
            page.evaluate("""() => {
              const h = [...document.querySelectorAll('h2')].find((x) => x.textContent.includes('KPI'));
              if (h) { h.scrollIntoView({ block: 'start' }); window.scrollBy(0, -96); }
            }""")
            page.wait_for_timeout(450)
            shot = os.path.join(DL, 'nightops-kpi-cards-390.png')
            page.screenshot(path=shot)
            R['shots'].append(shot)

            # ── optimistic attendance ──
            ident = page.evaluate("""() => {
              const b = document.querySelector('[data-testid^=attendance-][data-testid$="-sick"]');
              const id = b ? b.dataset.testid.replace(/^attendance-/, '').replace(/-sick$/, '') : null;
              const st = id ? (() => {
                const row = document.querySelector(`[data-testid="attendance-row-${id}"]`);
                return { chip: row.querySelector('.chip').textContent.trim(), name: row.innerText.split('\\n')[0] };
              })() : null;
              return { id, st };
            }""")
            wid = ident['id']
            check('attendance: worker row present in manager Jamoa', bool(wid), ident)

            def state():
                return page.evaluate(ATT_STATE_JS, wid)

            s0 = state()
            R['attStart'] = s0
            page.evaluate("() => { window.__attDelay = 900; }")
            # 1) tap Kasallik (sick): must flip in < 50 ms while POST is stalled 900 ms
            tap_sick = page.evaluate(ATT_TAP_JS, {'id': wid, 'status': 'sick'})
            R['tapSick'] = tap_sick
            check('attendance: Kasallik flips status chip + payroll counts in < 50 ms (server stalled 900 ms)',
                  tap_sick['how'] == 'mutation' and tap_sick['ms'] < 50,
                  f"ms={tap_sick['ms']} how={tap_sick['how']} before={tap_sick['before']} after={tap_sick['after']}")
            check('attendance: Kasallik flips Keldi → Kasallik and increments Kasallik count',
                  'Kasallik' in tap_sick['after']['chip'] and int(tap_sick['after']['counts'][1]) == int(s0['counts'][1]) + 1
                  and int(tap_sick['after']['counts'][0]) == max(0, int(s0['counts'][0]) - 1),
                  f"counts {s0['counts']} → {tap_sick['after']['counts']}")
            page.wait_for_timeout(1250)  # let the stalled POST finish
            s_sick = state()
            check('attendance: Kasallik persists after POST /api/attendance returns (no refetch flicker)',
                  'Kasallik' in s_sick['chip'] and s_sick['sel']['sick'] and s_sick['counts'] == tap_sick['after']['counts']
                  and s_sick['calls'] == s0['calls'] + 1,
                  {'state': s_sick, 'calls': s_sick['calls']})

            # 2) tap Keldi (present): instant flip back
            page.evaluate("() => { window.__attDelay = 900; }")
            tap_pres = page.evaluate(ATT_TAP_JS, {'id': wid, 'status': 'present'})
            R['tapPresent'] = tap_pres
            check('attendance: Keldi flips status chip + payroll counts in < 50 ms (server stalled 900 ms)',
                  tap_pres['how'] == 'mutation' and tap_pres['ms'] < 50,
                  f"ms={tap_pres['ms']} how={tap_pres['how']} before={tap_pres['before']} after={tap_pres['after']}")
            check('attendance: Keldi flips Kasallik → Keldi and restores counts',
                  'Keldi' in tap_pres['after']['chip'] and tap_pres['after']['counts'] == s0['counts'],
                  f"counts {tap_sick['after']['counts']} → {tap_pres['after']['counts']}")
            page.wait_for_timeout(1250)
            s_pres = state()
            check('attendance: Keldi persists after POST returns',
                  'Keldi' in s_pres['chip'] and s_pres['sel']['present'] and s_pres['calls'] == s_sick['calls'] + 1, s_pres)

            # 3) failed request → optimistic flip happens, then rolls back to the previous status
            page.evaluate("() => { window.__attDelay = 0; window.__attFailNext = true; }")
            tap_fail = page.evaluate(ATT_TAP_JS, {'id': wid, 'status': 'absent'})
            R['tapFail'] = tap_fail
            check('attendance: Kelmadi optimistically flips in < 50 ms before the failing request resolves',
                  tap_fail['how'] == 'mutation' and tap_fail['ms'] < 50, f"ms={tap_fail['ms']} after={tap_fail['after']}")
            page.wait_for_timeout(550)
            s_after_fail = state()
            R['afterFail'] = s_after_fail
            check('attendance: failed POST rolls the worker back to Keldi + previous counts',
                  'Keldi' in s_after_fail['chip'] and s_after_fail['sel']['present'] and s_after_fail['counts'] == s0['counts']
                  and s_after_fail['calls'] == s_pres['calls'] + 1,
                  {'chip': s_after_fail['chip'], 'counts': s_after_fail['counts'], 'want': s0['counts']})
            calls = page.evaluate("() => window.__attCalls.map((c) => c.status)")
            check('attendance: API posts fired in background with sick → present → absent',
                  calls == ['sick', 'present', 'absent'], calls)
            R['errors'] += [{'ctx': label, 'text': e} for e in errs]
            check(f'{label}: console/page errors 0', not errs, errs[:3])
        finally:
            ctx.close()

        # ── 2) 390×844 UZ light (Day) — visual + fit regression, day screenshot ──
        ctx, page, errs, label = make_page(390, 844, True, 'light', 'uz', '-day')
        try:
            enter_manager(page)
            kpi_d = page.evaluate(KPI_JS)
            check('390-day: KPI cards fit with no horizontal scroll', kpi_d['cardsVisible'] and not kpi_d['tableVisible']
                  and kpi_d['sw'] == kpi_d['iw'] and all(c['scrollW'] <= c['clientW'] + 1 and not c['over'] for c in kpi_d['cardInfo']),
                  (kpi_d['sw'], kpi_d['iw'], [c['over'] for c in kpi_d['cardInfo']]))
            page.evaluate("""() => {
              const h = [...document.querySelectorAll('h2')].find((x) => x.textContent.includes('KPI'));
              if (h) { h.scrollIntoView({ block: 'start' }); window.scrollBy(0, -96); }
            }""")
            page.wait_for_timeout(400)
            shot = os.path.join(DL, 'nightops-kpi-cards-390-day.png')
            page.screenshot(path=shot)
            R['shots'].append(shot)
            R['errors'] += [{'ctx': label, 'text': e} for e in errs]
            check(f'{label}: console/page errors 0', not errs, errs[:3])
        finally:
            ctx.close()

        # ── 3) 320×844 narrow phone — cards fall back to a 2×2 stat grid, still zero scroll ──
        ctx, page, errs, label = make_page(320, 844, True, 'dark', 'uz', '')
        try:
            enter_manager(page)
            kpi_s = page.evaluate(KPI_JS)
            cells = kpi_s['cellInfo']
            check('320: KPI cards visible, zero horizontal overflow, 2×2 stat grid',
                  kpi_s['cardsVisible'] and not kpi_s['tableVisible'] and kpi_s['sw'] == kpi_s['iw']
                  and all(c['scrollW'] <= c['clientW'] + 1 and not c['over'] for c in kpi_s['cardInfo'])
                  and len(cells) == 4 and len({round(x['t']) for x in cells}) == 2 and len({round(x['l']) for x in cells}) == 2
                  and all(c['labelLines'] == 1 and c['valLines'] == 1 for c in cells),
                  {'sw': kpi_s['sw'], 'iw': kpi_s['iw'], 'cells': cells, 'over': [c['over'] for c in kpi_s['cardInfo']]})
            page.evaluate("""() => {
              const h = [...document.querySelectorAll('h2')].find((x) => x.textContent.includes('KPI'));
              if (h) { h.scrollIntoView({ block: 'start' }); window.scrollBy(0, -96); }
            }""")
            page.wait_for_timeout(400)
            shot = os.path.join(DL, 'nightops-kpi-cards-320.png')
            page.screenshot(path=shot)
            R['shots'].append(shot)
            R['errors'] += [{'ctx': label, 'text': e} for e in errs]
            check(f'{label}: console/page errors 0', not errs, errs[:3])
        finally:
            ctx.close()

        # ── 4) 1440×900 desktop — wide KPI table stays, cards hidden ──
        ctx, page, errs, label = make_page(1440, 900, False, 'dark', 'uz', '')
        try:
            enter_manager(page)
            kpi_w = page.evaluate(KPI_JS)
            check('1440: desktop KPI table visible, mobile cards hidden',
                  kpi_w['tableVisible'] and not kpi_w['cardsVisible'] and kpi_w['cardsCount'] >= 1
                  and kpi_w['sw'] == kpi_w['iw'],
                  {'tableVisible': kpi_w['tableVisible'], 'cardsVisible': kpi_w['cardsVisible'], 'sw': kpi_w['sw'], 'iw': kpi_w['iw']})
            page.evaluate("() => { document.querySelector('[data-testid=team-kpi-table]').scrollIntoView({ block: 'center' }); }")
            page.wait_for_timeout(400)
            shot = os.path.join(DL, 'nightops-kpi-table-1440.png')
            page.screenshot(path=shot)
            R['shots'].append(shot)
            R['errors'] += [{'ctx': label, 'text': e} for e in errs]
            check(f'{label}: console/page errors 0', not errs, errs[:3])
        finally:
            ctx.close()

        b.close()

    fails = [c for c in R['checks'] if not c['ok']]
    R['verdict'] = 'PASS' if not fails and not R['errors'] else 'FAIL'
    R['passed'] = len(R['checks']) - len(fails)
    R['total'] = len(R['checks'])
    json.dump(R, open('/workspace/work/nightops/qa-team-v2-results.json', 'w'), ensure_ascii=False, indent=1)
    print(f"\nVERDICT {R['verdict']} — {R['passed']}/{R['total']} checks, {len(R['errors'])} errors")
    print('SHOTS', R['shots'])
    raise SystemExit(0 if R['verdict'] == 'PASS' else 1)


if __name__ == '__main__':
    main()
