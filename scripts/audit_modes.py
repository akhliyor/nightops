#!/usr/bin/env python3
"""NightOps Day/Night full audit — every screen in BOTH themes at 1440x900 and 390x844.

Checks:
  * text contrast (WCAG AA: 4.5:1 normal, 3:1 large) on every visible text node,
  * invisible / low-contrast buttons (covered by the same scan; explicit report),
  * horizontal overflow (document + offending elements),
  * console / page errors.
Writes audit-results.json and optional per-screen screenshots.

Usage:
  python3 scripts/audit_modes.py [--url URL] [--shots DIR] [--only landing,worker,manager] [--themes light,dark]
"""
import argparse
import json
import os
import sys
import time
from playwright.sync_api import sync_playwright

SCAN_JS = r"""
() => {
  const parseColor = (s) => {
    if (!s) return null;
    const m = s.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number);
    if (p.length < 3 || p.some((n) => Number.isNaN(n))) return null;
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const ratio = (a, b) => {
    const l1 = lum(a), l2 = lum(b);
    const hi = Math.max(l1, l2), lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  };
  const blend = (fg, bg) => ({
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  });
  const gradColors = (img) => {
    if (!img || img === 'none' || !img.includes('gradient')) return [];
    const out = []; const re = /rgba?\([^)]*\)/g; let m;
    while ((m = re.exec(img))) { const c = parseColor(m[0]); if (c) out.push(c); }
    return out;
  };
  const hex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

  const bgCandidates = (el, includeSelf) => {
    const chain = [];
    let n = includeSelf ? el : el.parentElement;
    while (n && n.nodeType === 1) { chain.push(n); n = n.parentElement; }
    chain.reverse();
    let base = { r: 255, g: 255, b: 255, a: 1 };
    const bodyBg = parseColor(getComputedStyle(document.body).backgroundColor);
    if (bodyBg) base = blend(bodyBg, base);
    const htmlBg = parseColor(getComputedStyle(document.documentElement).backgroundColor);
    if (htmlBg && htmlBg.a > 0) base = blend(htmlBg, base);
    let cands = [base];
    for (const node of chain) {
      const cs = getComputedStyle(node);
      const bg = parseColor(cs.backgroundColor);
      if (bg && bg.a > 0) cands = cands.map((c) => blend(bg, c));
      const g = gradColors(cs.backgroundImage);
      if (g.length) {
        const st = g.filter((c) => c.a > 0.02);
        if (st.length) {
          const next = [];
          for (const c of cands) for (const s of st) next.push(blend(s, c));
          // keep unique-ish, cap growth
          cands = next.slice(0, 24);
        }
      }
    }
    return cands;
  };

  const effOpacity = (el) => {
    let o = 1; let n = el;
    while (n && n.nodeType === 1) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden') return 0;
      o *= parseFloat(cs.opacity || '1');
      n = n.parentElement;
    }
    return o;
  };

  const describe = (el) => {
    const bits = [];
    let n = el; let depth = 0;
    while (n && n.nodeType === 1 && depth < 4) {
      let s = n.tagName.toLowerCase();
      if (n.dataset && n.dataset.testid) s += `[${n.dataset.testid}]`;
      const cls = (n.getAttribute('class') || '').split(/\s+/).filter(Boolean).slice(0, 3).join('.');
      if (cls) s += '.' + cls;
      bits.unshift(s);
      n = n.parentElement; depth++;
    }
    return bits.join(' > ');
  };

  const issues = [];
  const all = document.querySelectorAll('body *');
  for (const el of all) {
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'CANVAS' || tag === 'svg' || el.closest('svg')) continue;
    // direct text only
    let txt = '';
    for (const nd of el.childNodes) if (nd.nodeType === 3 && nd.textContent.trim()) txt += ' ' + nd.textContent.trim();
    txt = txt.replace(/\s+/g, ' ').trim();
    const isField = tag === 'INPUT' || tag === 'TEXTAREA';
    if (!txt && !isField) continue;
    if (!el.getClientRects().length) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const op = effOpacity(el);
    if (op < 0.02) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) continue;

    let textColors = [];
    const clipText = (cs.webkitBackgroundClip === 'text' || cs.backgroundClip === 'text');
    if (!isField && clipText) {
      textColors = gradColors(cs.backgroundImage).filter((c) => c.a > 0.02);
      if (!textColors.length) continue;
    } else if (isField) {
      const ph = getComputedStyle(el, '::placeholder');
      const hasPlaceholder = (el.getAttribute('placeholder') || '').length > 0 && !el.value;
      if (!hasPlaceholder) continue;
      const c = parseColor(ph.color);
      if (!c) continue;
      textColors = [c];
      txt = '[placeholder] ' + (el.getAttribute('placeholder') || '');
    } else {
      const c = parseColor(cs.color);
      if (!c || c.a < 0.02) continue;
      textColors = [c];
    }
    const bg = bgCandidates(el, !clipText && !isField ? true : false);
    // input backgrounds need includeSelf since field has its own bg
    const bgField = isField ? bgCandidates(el, true) : bg;

    const size = parseFloat(cs.fontSize || '14');
    const weight = parseInt(cs.fontWeight || '400', 10) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const threshold = large ? 3.0 : 4.5;

    let worst = { ratio: 99 };
    for (const tc of textColors) {
      const eff = { r: tc.r, g: tc.g, b: tc.b, a: tc.a * op };
      for (const b of bgField) {
        const blendedText = eff.a < 1 ? blend(eff, b) : eff;
        const r = ratio(blendedText, b);
        if (r < worst.ratio) worst = { ratio: r, text: hex(blendedText), bg: hex(b), rawText: hex(tc), rawBg: hex(b) };
      }
    }
    if (worst.ratio < threshold) {
      issues.push({
        kind: isField ? 'placeholder' : clipText ? 'gradient-text' : 'text',
        ratio: Math.round(worst.ratio * 100) / 100,
        threshold,
        text: txt.slice(0, 70),
        color: worst.text,
        bg: worst.bg,
        size: Math.round(size * 10) / 10,
        weight,
        tag,
        sel: describe(el),
      });
    }
  }

  // horizontal overflow offenders
  const iw = window.innerWidth;
  const over = [];
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    if (r.right > iw + 1.5 && !el.closest('.scrollbar-none') && !el.closest('[style*="overflow-x"]')) {
      // ignore decorative glows (pointer-events none + aria-hidden)
      if (el.getAttribute('aria-hidden') === 'true' && cs.pointerEvents === 'none') continue;
      over.push({ sel: describe(el), right: Math.round(r.right), width: Math.round(r.width), cls: (el.getAttribute('class') || '').slice(0, 80) });
    }
  }

  return {
    theme: document.documentElement.dataset.theme,
    issues,
    overflow: { sw: document.documentElement.scrollWidth, iw, offenders: over.slice(0, 12) },
  };
}
"""


def scan(page, label, results, shots_dir=None, shot_prefix=None, errs=None):
    data = page.evaluate(SCAN_JS)
    issues = data['issues']
    issues.sort(key=lambda i: i['ratio'])
    entry = {
        'label': label,
        'theme': data['theme'],
        'fail_count': len(issues),
        'overflow': data['overflow'],
        'issues': issues[:40],
    }
    results['scans'].append(entry)
    ok_ov = data['overflow']['sw'] <= data['overflow']['iw'] + 1
    print(f"    [{label}] theme={data['theme']} contrast_failures={len(issues)} overflow={'OK' if ok_ov else 'OVERFLOW sw=' + str(data['overflow']['sw'])}")
    for it in issues[:8]:
        print(f"       - {it['ratio']}:1 (need {it['threshold']}) {it['size']}px/{it['weight']} {it['color']} on {it['bg']}  '{it['text'][:40]}'  <{it['sel'][:110]}>")
    if not ok_ov:
        print('       OVERFLOW:', data['overflow']['offenders'][:4])
    if shots_dir and shot_prefix:
        os.makedirs(shots_dir, exist_ok=True)
        path = os.path.join(shots_dir, shot_prefix + '.png')
        page.screenshot(path=path, full_page=False)
        results['screenshots'].append(path)
    return entry


def attach_errors(page, bucket, label):
    def on_console(m):
        if m.type == 'error':
            bucket.append({'ctx': label, 'text': m.text[:300]})
    def on_pageerror(e):
        bucket.append({'ctx': label, 'text': 'PAGEERROR ' + str(e)[:400]})
    page.on('console', on_console)
    page.on('pageerror', on_pageerror)


def set_theme(page, theme):
    page.evaluate("(t) => { try { localStorage.setItem('nightops.theme.v2', t); } catch(e) {} document.documentElement.dataset.theme = t; }", theme)
    page.wait_for_timeout(250)


def run_theme(browser, base, vp_name, vp, theme, only, shots_dir, results, errors):
    ctx = browser.new_context(viewport=vp, has_touch=(vp_name == '390'), is_mobile=(vp_name == '390'), device_scale_factor=1 if vp_name == '1440' else 2, reduced_motion='reduce')
    ctx.add_init_script(f"try {{ localStorage.setItem('nightops.theme.v2', '{theme}'); }} catch(e) {{}}")
    page = ctx.new_page()
    attach_errors(page, errors, f'{vp_name}/{theme}/landing')
    page.goto(base, wait_until='domcontentloaded')
    page.wait_for_selector('[data-testid=landing]', timeout=30000)
    page.wait_for_timeout(900)

    pref = f"{vp_name}-{theme}"
    if 'landing' in only:
        scan(page, f'{pref} landing-top', results, shots_dir, f'{pref}-landing-top')
        # scroll through the whole page to trigger reveals, then scan full DOM
        h = page.evaluate("() => document.documentElement.scrollHeight")
        y = 0
        while y < h:
            page.evaluate("(yy) => window.scrollTo(0, yy)", y)
            page.wait_for_timeout(120)
            y += int(vp['height'] * 0.8)
            h = page.evaluate("() => document.documentElement.scrollHeight")
        page.wait_for_timeout(350)
        scan(page, f'{pref} landing-full', results, shots_dir, f'{pref}-landing-scrolled')
        page.evaluate("() => window.scrollTo(0, 0)")
        page.wait_for_timeout(300)
        # header scrolled state
        page.evaluate("() => window.scrollTo(0, 600)")
        page.wait_for_timeout(350)
        scan(page, f'{pref} landing-scrolled-header', results)
        page.evaluate("() => window.scrollTo(0, 0)")
        page.wait_for_timeout(300)

    # Auth screen
    page.click('[data-testid=landing-signin]')
    page.wait_for_selector('[data-testid=auth-screen]', timeout=10000)
    page.wait_for_timeout(500)
    if 'landing' in only:
        scan(page, f'{pref} auth', results, shots_dir, f'{pref}-auth')
    page.click('[data-testid=auth-back]')
    page.wait_for_selector('[data-testid=landing]', timeout=8000)
    page.wait_for_timeout(300)

    if 'worker' in only:
        attach_errors(page, errors, f'{vp_name}/{theme}/worker')
        page.click('[data-testid=landing-demo]')
        page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=30000)
        page.wait_for_selector('[data-testid=today-hud]', timeout=15000)
        page.wait_for_timeout(900)
        scan(page, f'{pref} worker Today HUD', results, shots_dir, f'{pref}-worker-today')
        for tid, name in [('tab-route', 'worker 3D Route'), ('tab-cars', 'worker Cars'), ('tab-learn', 'worker Learn'), ('tab-me', 'worker Me')]:
            page.click(f'[data-testid={tid}]')
            page.wait_for_timeout(1100 if tid == 'tab-route' else 500)
            scan(page, f'{pref} {name}', results, shots_dir, f'{pref}-{name.replace(" ", "-").lower()}')
        # Pillar snap sheet + photo etc.
        page.click('[data-testid=tab-route]')
        page.wait_for_timeout(600)
        if page.locator('[data-testid=pillar-snap-open]').count():
            page.click('[data-testid=pillar-snap-open]')
            page.wait_for_timeout(450)
            scan(page, f'{pref} worker Pillar Snap sheet', results, shots_dir, f'{pref}-worker-snap')
            page.keyboard.press('Escape')
            page.wait_for_timeout(200)

    if 'manager' in only:
        # Separate browser context: worker demo session is persisted in this context's storage,
        # so a fresh context is needed to land on the landing page and start the manager demo.
        mctx = browser.new_context(viewport=vp, has_touch=(vp_name == '390'), is_mobile=(vp_name == '390'), device_scale_factor=1 if vp_name == '1440' else 2, reduced_motion='reduce')
        mctx.add_init_script(f"try {{ localStorage.setItem('nightops.theme.v2', '{theme}'); }} catch(e) {{}}")
        mpage = mctx.new_page()
        attach_errors(mpage, errors, f'{vp_name}/{theme}/manager')
        mpage.goto(base, wait_until='domcontentloaded')
        mpage.wait_for_selector('[data-testid=landing]', timeout=30000)
        mpage.wait_for_timeout(700)
        mpage.click('[data-testid=landing-signin]')
        mpage.wait_for_selector('[data-testid=auth-screen]', timeout=10000)
        mpage.wait_for_timeout(400)
        mpage.click('[data-testid=auth-demo-manager]')
        mpage.wait_for_selector('[data-testid=app-shell][data-role=manager]', timeout=30000)
        mpage.wait_for_timeout(1200)
        for tid, name in [('tab-dispatch', 'manager Dispatch'), ('tab-live', 'manager Live'), ('tab-buildings', 'manager Buildings'), ('tab-quality', 'manager Quality'), ('tab-team', 'manager Team')]:
            if mpage.locator(f'[data-testid={tid}]').count() == 0:
                print('     MISSING TAB', tid); continue
            mpage.click(f'[data-testid={tid}]')
            mpage.wait_for_timeout(1100)
            scan(mpage, f'{pref} {name}', results, shots_dir, f'{pref}-{name.replace(" ", "-").lower()}')
        mctx.close()

    ctx.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', default=os.environ.get('NIGHTOPS_URL', 'https://nightops.useclasspilot.com'))
    ap.add_argument('--shots', default='')
    ap.add_argument('--only', default='landing,worker,manager')
    ap.add_argument('--themes', default='light,dark')
    ap.add_argument('--viewports', default='1440,390')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'audit-results.json'))
    args = ap.parse_args()
    only = [s.strip() for s in args.only.split(',') if s.strip()]
    themes = [s.strip() for s in args.themes.split(',') if s.strip()]
    vps = {'1440': {'width': 1440, 'height': 900}, '390': {'width': 390, 'height': 844}}
    vp_names = [s.strip() for s in args.viewports.split(',') if s.strip()]

    results = {'scans': [], 'errors': [], 'screenshots': []}
    chrome_bin = os.environ.get('CHROME_BIN', '/workspace/tools/bin/chrome-headless-shell')
    launch_args = [
        '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage',
    ]
    for vpn in vp_names:
        for theme in themes:
            print(f'\n=== {vpn} · {theme} ===')
            # Fresh browser per pass keeps headless SwiftShader WebGL contexts well under its limit.
            with sync_playwright() as p:
                browser = p.chromium.launch(headless=True, executable_path=chrome_bin, args=launch_args)
                run_theme(browser, args.url, vpn, vps[vpn], theme, only, args.shots or None, results, results['errors'])
                browser.close()

    total_fail = sum(s['fail_count'] for s in results['scans'])
    ov = [s['label'] for s in results['scans'] if s['overflow']['sw'] > s['overflow']['iw'] + 1]
    results['summary'] = {'scans': len(results['scans']), 'contrast_failures': total_fail, 'overflow_screens': ov, 'errors': len(results['errors'])}
    with open(args.out, 'w') as f:
        json.dump(results, f, ensure_ascii=False, indent=1)
    print('\nSUMMARY', json.dumps(results['summary'], ensure_ascii=False))
    for e in results['errors'][:12]:
        print('  ERR', e)
    sys.exit(0 if total_fail == 0 and not ov and not results['errors'] else 1)


if __name__ == '__main__':
    main()
