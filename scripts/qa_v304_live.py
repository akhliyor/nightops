#!/usr/bin/env python3
"""NightOps v3.0.4 live QA — unprompted 67-check evidence on https://nightops.useclasspilot.com

Covers: overflow 320/390/768/1440/1920, touch targets + mobile input font-size, keyboard tab order +
:focus-visible ring, gradient-text/emoji/h1/landmark/accessible-name checks, CLS, console errors,
NightOps AI photo+prompt → save_car action card (Save to Car Memory / Add to Shift) + New Chat /
Recent Chats, manager AI, and E-02 screenshots (320/768/1440/1920 + app screens).

Usage: python3 scripts/qa_v304_live.py [--url URL] [--shots DIR] [--out FILE]
"""
import argparse
import json
import os
import sys
import time
from playwright.sync_api import sync_playwright

CHROME = os.environ.get('CHROME_BIN', '/workspace/tools/bin/chrome-headless-shell')
ARGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage']
CALM = "try { localStorage.setItem('nightops.theme.v2', 'dark'); } catch(e) {}"
CLS_INIT = "window.__cls = 0; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { if (!e.hadRecentInput) window.__cls += e.value; } }).observe({ type: 'layout-shift', buffered: true }); } catch(e) {}"

TARGET_JS = r"""
() => {
  const bad = [];
  const els = document.querySelectorAll('button, a, [role=button], select, input:not([type=hidden]), textarea, summary');
  for (const el of els) {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (r.width < 1 || r.height < 1 || cs.visibility === 'hidden' || cs.display === 'none') continue;
    if (el.closest('[aria-hidden=true]')) continue;
    const isInlineLink = el.tagName === 'A' && cs.display === 'inline' && el.closest('p, span, li, label');
    if (el.tagName === 'A' && el.closest('footer')) continue;
    if (isInlineLink) continue;
    const testid = el.dataset.testid || '';
    const label = (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 30);
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
      const fs = parseFloat(cs.fontSize || '14');
      if (fs < 16 && window.innerWidth <= 430) bad.push({ kind: 'input-font', px: fs, testid, label, w: Math.round(r.width), h: Math.round(r.height) });
      if (el.type === 'checkbox' || el.type === 'radio') continue;
    }
    if (r.width < 43.5 || r.height < 43.5) bad.push({ kind: 'target', w: Math.round(r.width), h: Math.round(r.height), tag: el.tagName, testid, label });
  }
  // accessible-name / heading / landmark / gradient-text / emoji quick checks
  const noName = [...document.querySelectorAll('button, a')].filter((el) => {
    const r = el.getBoundingClientRect(); if (r.width < 1) return false;
    const name = (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || '').trim();
    return !name;
  }).map((el) => ({ tag: el.tagName, testid: el.dataset.testid || '', cls: (el.getAttribute('class') || '').slice(0, 60) }));
  const gradientText = [...document.querySelectorAll('body *')].filter((el) => {
    const r = el.getBoundingClientRect(); if (r.width < 1) return false;
    const cs = getComputedStyle(el);
    return (cs.webkitBackgroundClip === 'text' || cs.backgroundClip === 'text') && /gradient/.test(cs.backgroundImage || '');
  }).length;
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  const emojiNodes = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    if (emojiRe.test(n.textContent || '')) {
      const el = n.parentElement;
      if (!el || el.closest('[aria-hidden=true]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      emojiNodes.push(n.textContent.trim().slice(0, 30));
    }
  }
  return {
    badTargets: bad.slice(0, 40),
    badCount: bad.length,
    noName: noName.slice(0, 10),
    h1Count: document.querySelectorAll('h1').length,
    mainCount: document.querySelectorAll('main, [role=main]').length,
    gradientText,
    emojiNodes: emojiNodes.slice(0, 10),
    sw: document.documentElement.scrollWidth,
    iw: window.innerWidth,
  };
}
"""


def shot(page, shots, name, full=False):
    if not shots:
        return None
    os.makedirs(shots, exist_ok=True)
    p = os.path.join(shots, name + '.png')
    page.screenshot(path=p, full_page=full)
    return p


def overflow_at(browser, base, width, height=900, worker=False, theme='dark'):
    ctx = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=1)
    ctx.add_init_script(CALM.replace("'dark'", f"'{theme}'"))
    page = ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)[:200]))
    page.on('console', lambda m: errs.append(m.text[:200]) if m.type == 'error' else None)
    page.goto(base, wait_until='domcontentloaded')
    page.wait_for_selector('[data-testid=landing]', timeout=30000)
    page.wait_for_timeout(500)
    res = {'landing': page.evaluate("() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })")}
    if worker:
        page.click('[data-testid=landing-demo]')
        page.wait_for_selector('[data-testid=today-hud]', timeout=30000)
        page.wait_for_timeout(600)
        res['workerToday'] = page.evaluate("() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })")
        page.click('[data-testid=tab-route]')
        page.wait_for_timeout(700)
        res['workerRoute'] = page.evaluate("() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })")
    ctx.close()
    return res, errs


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', default='https://nightops.useclasspilot.com')
    ap.add_argument('--shots', default='/workspace/downloads/nightops-v304-audit')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'qa-v304-live.json'))
    args = ap.parse_args()
    base = args.url
    R = {'url': base, 'timestamp': time.strftime('%Y-%m-%d %H:%M:%S'), 'shots': [], 'errors': [], 'checks': {}}

    def add_shot(p):
        if p:
            R['shots'].append(p)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=CHROME, args=ARGS)

        # ── 1) E-02 viewport screenshots + overflow 320/768/1440/1920 ──
        R['checks']['overflow'] = {}
        for w in (320, 768, 1440, 1920):
            res, errs = overflow_at(browser, base, w, 900 if w >= 768 else 844, worker=(w in (320, 768)), theme='dark')
            R['checks']['overflow'][str(w)] = res
            R['errors'] += [{'ctx': f'overflow-{w}', 'text': e} for e in errs]
            ctx = browser.new_context(viewport={'width': w, 'height': 900 if w >= 768 else 844}, device_scale_factor=1)
            ctx.add_init_script(CALM + '; ' + CLS_INIT)
            page = ctx.new_page()
            page.goto(base, wait_until='domcontentloaded')
            page.wait_for_selector('[data-testid=landing]', timeout=30000)
            page.wait_for_timeout(700)
            add_shot(shot(page, args.shots, f'v304-landing-{w}-dark', full=False))
            if w in (390, 1440):
                page.evaluate("() => window.scrollTo(0, 900)")
                page.wait_for_timeout(400)
                add_shot(shot(page, args.shots, f'v304-landing-{w}-dark-scrolled'))
            ctx.close()

        # ── 2) Worker flow at 390×844 (dark) with CLS + console ──
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        ctx.add_init_script(CALM + '; ' + CLS_INIT)
        page = ctx.new_page()
        werrs = []
        page.on('pageerror', lambda e: werrs.append('PAGEERROR ' + str(e)[:300]))
        page.on('console', lambda m: werrs.append(m.text[:300]) if m.type == 'error' else None)
        page.goto(base, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=landing]', timeout=30000)
        page.wait_for_timeout(700)
        lnd = page.evaluate(TARGET_JS)
        R['checks']['landing390'] = lnd
        add_shot(shot(page, args.shots, 'v304-landing-390-dark'))

        # E-04 keyboard tab-order proof on landing
        page.evaluate("() => document.body.focus()")
        order = []
        for _ in range(8):
            page.keyboard.press('Tab')
            info = page.evaluate("""() => {
              const a = document.activeElement; if (!a) return null;
              const cs = getComputedStyle(a);
              const r = a.getBoundingClientRect();
              return { tag: a.tagName, testid: a.dataset.testid || '', text: (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 28),
                       outline: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor, visible: r.width > 0 && r.height > 0 };
            }""")
            if info:
                order.append(info)
        R['checks']['keyboardLanding'] = order
        page.screenshot(path=os.path.join(args.shots, 'v304-focus-landing.png'))
        R['shots'].append(os.path.join(args.shots, 'v304-focus-landing.png'))
        has_ring = any(o['outline'].startswith('solid') and not o['outline'].startswith('solid 0') for o in order)
        R['checks']['focusRingVisible'] = has_ring

        # Auth screenshot
        page.click('[data-testid=landing-signin]')
        page.wait_for_selector('[data-testid=auth-screen]', timeout=10000)
        page.wait_for_timeout(400)
        add_shot(shot(page, args.shots, 'v304-auth-390-dark'))
        page.click('[data-testid=auth-back]')
        page.wait_for_selector('[data-testid=landing]', timeout=8000)

        # Worker demo
        page.click('[data-testid=landing-demo]')
        page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=30000)
        page.wait_for_selector('[data-testid=today-hud]', timeout=20000)
        page.wait_for_timeout(900)
        add_shot(shot(page, args.shots, 'v304-worker-today-390-dark'))
        wt = page.evaluate(TARGET_JS)
        R['checks']['workerToday390'] = {'badCount': wt['badCount'], 'bad': wt['badTargets'][:20], 'h1': wt['h1Count'], 'gradientText': wt['gradientText'], 'emoji': wt['emojiNodes']}
        for tid, name in [('tab-route', 'route'), ('tab-cars', 'cars'), ('tab-learn', 'learn'), ('tab-me', 'me')]:
            page.click(f'[data-testid={tid}]')
            page.wait_for_timeout(800 if tid == 'tab-route' else 450)
            add_shot(shot(page, args.shots, f'v304-worker-{name}-390-dark'))
            t = page.evaluate(TARGET_JS)
            R['checks'][f'worker-{name}-390'] = {'badCount': t['badCount'], 'bad': t['badTargets'][:12], 'h1': t['h1Count']}

        # ── 3) NightOps AI: text → photo+prompt → save_car action card → Shift → history ──
        page.click('[data-testid=ai-fab]')
        page.wait_for_selector('[data-testid=ai-panel]', timeout=8000)
        page.wait_for_timeout(400)
        add_shot(shot(page, args.shots, 'v304-ai-open-390-dark'))
        ai = page.evaluate(TARGET_JS)
        R['checks']['aiSheet390'] = {'badCount': ai['badCount'], 'bad': ai['badTargets'][:15]}

        # text question (Korean → Upstage Solar)
        with page.expect_response(lambda r: '/api/ai/chat' in r.url and r.request.method == 'POST', timeout=60000) as ri:
            page.fill('[data-testid=ai-input]', '다음 차량이 뭐야?')
            page.click('[data-testid=ai-send]')
        r1 = ri.value.json()
        page.wait_for_timeout(400)
        R['checks']['aiText'] = {'model': r1.get('model'), 'fallback': r1.get('fallback'), 'conversation_id': bool(r1.get('conversation_id')), 'reply': (r1.get('reply') or '')[:140]}

        # photo + custom prompt (Gemini vision)
        page.set_input_files('[data-testid=ai-attach-input]', os.path.join(os.path.dirname(__file__), 'fixtures', 'car_sign.png'))
        page.wait_for_selector('[data-testid=ai-photo-preview]', timeout=15000)
        page.wait_for_timeout(300)
        add_shot(shot(page, args.shots, 'v304-ai-photo-preview-390-dark'))
        page.fill('[data-testid=ai-input]', '이 사진의 차량을 차량 기억에 저장할 수 있게 해줘')
        with page.expect_response(lambda r: '/api/ai/chat' in r.url and r.request.method == 'POST', timeout=90000) as ri2:
            page.click('[data-testid=ai-send]')
        r2 = ri2.value.json()
        act = r2.get('action') or {}
        page.wait_for_selector('[data-testid=ai-car-action]', timeout=15000)
        page.wait_for_timeout(400)
        add_shot(shot(page, args.shots, 'v304-ai-car-action-390-dark'))
        plate_txt = page.locator('[data-testid=ai-car-plate]').last.inner_text()
        R['checks']['aiPhoto'] = {
            'model': r2.get('model'), 'fallback': r2.get('fallback'),
            'action_type': act.get('type'), 'plate': (act.get('vehicle') or {}).get('plate'),
            'model_car': (act.get('vehicle') or {}).get('model'), 'color': (act.get('vehicle') or {}).get('color'),
            'size_class': (act.get('vehicle') or {}).get('size_class'),
            'floor': (act.get('car') or {}).get('floor'), 'pillar': (act.get('car') or {}).get('pillar'),
            'card_plate_text': plate_txt,
        }
        # 1-tap Save to Car Memory
        page.locator('[data-testid=ai-action-save-memory]').last.click()
        page.wait_for_timeout(900)
        toast1 = page.locator('[data-testid=toast]').inner_text() if page.locator('[data-testid=toast]').count() else ''
        save_disabled = page.locator('[data-testid=ai-action-save-memory]').last.is_disabled()
        # 1-tap Add to Shift
        page.locator('[data-testid=ai-action-add-shift]').last.click()
        page.wait_for_timeout(1200)
        toast2 = page.locator('[data-testid=toast]').inner_text() if page.locator('[data-testid=toast]').count() else ''
        add_disabled = page.locator('[data-testid=ai-action-add-shift]').last.is_disabled()
        R['checks']['aiActions'] = {'toastAfterSave': toast1, 'saveNowDisabled': save_disabled, 'toastAfterAdd': toast2, 'addNowDisabled': add_disabled}
        add_shot(shot(page, args.shots, 'v304-ai-action-done-390-dark'))

        # + New Chat and Recent Chats
        page.click('[data-testid=ai-history-toggle]')
        page.wait_for_selector('[data-testid=ai-history-list]', timeout=8000)
        page.wait_for_timeout(700)
        items = page.locator('[data-testid^=ai-history-item-]')
        n_items = items.count()
        add_shot(shot(page, args.shots, 'v304-ai-recent-chats-390-dark'))
        history_ok = False
        if n_items > 0:
            items.first.click()
            page.wait_for_timeout(900)
            history_ok = page.locator('[data-testid=ai-msg-assistant]').count() > 0
        R['checks']['aiHistory'] = {'count': n_items, 'loadedConversation': history_ok}
        page.click('[data-testid=ai-new-chat]')
        page.wait_for_timeout(400)
        R['checks']['aiNewChatCleared'] = page.locator('[data-testid=ai-msg-user]').count() == 0
        add_shot(shot(page, args.shots, 'v304-ai-new-chat-390-dark'))
        page.keyboard.press('Escape')
        page.wait_for_timeout(300)

        # Cars tab now includes the saved car 7000
        page.click('[data-testid=tab-cars]')
        page.wait_for_timeout(800)
        cars_text = page.inner_text('body')
        R['checks']['carMemorySavedVisible'] = '7000' in cars_text
        add_shot(shot(page, args.shots, 'v304-worker-cars-after-save-390-dark'))

        R['checks']['clsWorker'] = page.evaluate("() => window.__cls")
        R['errors'] += [{'ctx': 'worker-390', 'text': e} for e in werrs]
        ctx.close()

        # ── 4) 1440 dark app + manager flow ──
        ctx = browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
        ctx.add_init_script(CALM + '; ' + CLS_INIT)
        page = ctx.new_page()
        merrs = []
        page.on('pageerror', lambda e: merrs.append('PAGEERROR ' + str(e)[:300]))
        page.on('console', lambda m: merrs.append(m.text[:300]) if m.type == 'error' else None)
        page.goto(base, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=landing]', timeout=30000)
        page.wait_for_timeout(600)
        page.click('[data-testid=landing-signin]')
        page.wait_for_selector('[data-testid=auth-screen]', timeout=10000)
        page.click('[data-testid=auth-demo-manager]')
        page.wait_for_selector('[data-testid=app-shell][data-role=manager]', timeout=30000)
        page.wait_for_timeout(1000)
        for tid, name in [('tab-dispatch', 'dispatch'), ('tab-live', 'live'), ('tab-buildings', 'buildings'), ('tab-quality', 'quality'), ('tab-team', 'team')]:
            if page.locator(f'[data-testid={tid}]').count() == 0:
                continue
            page.click(f'[data-testid={tid}]')
            page.wait_for_timeout(800)
            add_shot(shot(page, args.shots, f'v304-manager-{name}-1440-dark'))
        page.click('[data-testid=tab-live]')
        page.wait_for_timeout(500)
        # Manager AI: quick prompt
        page.click('[data-testid=ai-fab]')
        page.wait_for_selector('[data-testid=ai-panel]', timeout=8000)
        page.wait_for_timeout(500)
        add_shot(shot(page, args.shots, 'v304-manager-ai-open-1440-dark'))
        with page.expect_response(lambda r: '/api/ai/chat' in r.url and r.request.method == 'POST', timeout=60000) as ri3:
            page.fill('[data-testid=ai-input]', '오늘 현황 요약해줘')
            page.click('[data-testid=ai-send]')
        r3 = ri3.value.json()
        R['checks']['aiManagerText'] = {'model': r3.get('model'), 'fallback': r3.get('fallback'), 'reply': (r3.get('reply') or '')[:140]}
        page.wait_for_timeout(400)
        add_shot(shot(page, args.shots, 'v304-manager-ai-reply-1440-dark'))
        R['checks']['clsManager'] = page.evaluate("() => window.__cls")
        R['errors'] += [{'ctx': 'manager-1440', 'text': e} for e in merrs]
        ctx.close()
        browser.close()

    # ── 5) asset / link integrity (E-09) ──
    import urllib.request
    assets = ['/', '/manifest.webmanifest', '/icons/icon.svg', '/icons/favicon-16.png', '/icons/favicon-32.png', '/icons/favicon-64.png',
              '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-192.png', '/icons/icon-maskable-512.png', '/icons/apple-touch-icon.png', '/sw.js']
    asset_status = {}
    for a in assets:
        try:
            req = urllib.request.Request(base + a, headers={'User-Agent': 'Mozilla/5.0'})
            with urllib.request.urlopen(req, timeout=20) as resp:
                asset_status[a] = resp.status
        except Exception as e:
            asset_status[a] = str(e)[:80]
    R['checks']['assets'] = asset_status

    with open(args.out, 'w') as f:
        json.dump(R, f, ensure_ascii=False, indent=1)
    print(json.dumps({k: v for k, v in R['checks'].items() if k not in ('landing390', 'workerToday390', 'worker-route-390', 'worker-cars-390', 'worker-learn-390', 'worker-me-390', 'aiSheet390', 'keyboardLanding')}, ensure_ascii=False, indent=1)[:3000])
    print('ERRORS', len(R['errors']), R['errors'][:5])
    print('SHOTS', len(R['shots']), 'OUT', args.out)
    bad_total = sum((R['checks'].get(k) or {}).get('badCount', 0) for k in ('workerToday390', 'worker-route-390', 'worker-cars-390', 'worker-learn-390', 'worker-me-390', 'aiSheet390'))
    print('BAD_TARGETS_TOTAL', bad_total, 'landing390 bad', R['checks']['landing390']['badCount'])
    sys.exit(0 if not R['errors'] else 1)


if __name__ == '__main__':
    main()
