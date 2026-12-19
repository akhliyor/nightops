#!/usr/bin/env python3
"""Live QA — Iqra-style footer v2 (2×2 mobile → 4-col desktop, tight rhythm, no duplicate legal links)
plus the v3.0.8 heartfelt Hero hook (UZ/KO, 390 + 1440, Day + Night).

Writes qa-footer-v2-results.json and screenshots:
  downloads/nightops-footer-v2-{390,1440}.png (+ -day / -ko / -ko-day variants)
  downloads/nightops-hero-v2-{390,1440}.png   (+ -day / -ko / -ko-day variants)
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

EXPECT = {
    'uz': {
        'h1': 'Tungi mehnatga — kunduzgi tartib.',
        'sub': 'Menejer buyrug‘idan to‘lovgacha: har bir smena tartibli, har bir mashina xotirada.',
        'privacy': 'Maxfiylik siyosati',
        'terms': 'Foydalanish shartlari',
        'pipa': 'PIPA · Oxirgi 4 xona',
        'kop': '© 2026 NightOps · Koreyscha · O‘zbekcha',
        'cols': ['NightOps', 'Boshlash', 'Huquqiy', 'Ma’lumot'],
        'notes': ['Rasmlar yopiq saqlanadi', 'Demo qayta boshlanadi', 'Busan · Korea'],
        'about': 'Biz haqimizda',
        'supportTitle': 'Savol yoki taklifingiz bormi?',
        'supportSub': 'Koreyscha yoki o‘zbekcha yozing · @nightops_uz_bot · 48 soat ichida javob',
        'cta': 'Aloqa',
        'aboutSheet': ['Biz haqimizda', 'Nima qilamiz', 'Busan', 'PIPA', '@nightops_uz_bot'],
    },
    'ko': {
        'h1': '어두운 지하에서도, 일은 가볍게.',
        'sub': '팀장의 배정부터 정산까지 — 밤샘 작업이 한결 편해집니다.',
        'privacy': '개인정보처리방침',
        'terms': '이용약관',
        'pipa': 'PIPA · 마지막 4자리',
        'kop': '© 2026 NightOps · 한국어 · O‘zbekcha',
        'cols': ['NightOps', '시작하기', '법적 고지', '안내'],
        'notes': ['사진은 비공개 저장', '데모는 다시 시작', '부산 · 한국'],
        'about': '회사 소개',
        'supportTitle': '문의나 제안이 있으신가요?',
        'supportSub': '한국어 또는 우즈베크어로 작성 · @nightops_uz_bot · 48시간 이내 답장',
        'cta': '문의하기',
        'aboutSheet': ['회사 소개', '무엇을 하는가', '부산', '개인정보 보호법', '@nightops_uz_bot'],
    },
}

MEASURE = r"""
() => {
  const r1 = (v) => Math.round(v * 10) / 10;
  const lineCount = (el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = [...range.getClientRects()].filter((z) => z.width > 0.5 && z.height > 0.5);
    return new Set(rects.map((z) => Math.round(z.top))).size;
  };
  const footer = document.querySelector('footer');
  if (!footer) return null;
  const groups = footer.querySelector('[data-testid=footer-groups]');
  const cols = [...groups.children].map((el) => {
    const r = el.getBoundingClientRect();
    const p = el.querySelector('p');
    const list = el.querySelector(':scope > div');
    const rows = [...list.children].map((x) => {
      const q = x.getBoundingClientRect();
      return {
        text: x.textContent.trim(), tag: x.tagName, testid: x.getAttribute('data-testid') || '',
        left: r1(q.left), top: r1(q.top), w: r1(q.width), h: r1(q.height),
        centerY: r1(q.top + q.height / 2), lines: lineCount(x),
        interactive: x.tagName === 'A' || x.tagName === 'BUTTON',
      };
    });
    const pr = p ? p.getBoundingClientRect() : null;
    return {
      key: el.getAttribute('data-testid') || '', header: p ? p.textContent.trim() : '',
      left: r1(r.left), top: r1(r.top), w: r1(r.width),
      headerLeft: pr ? r1(pr.left) : 0, headerCenterY: pr ? r1(pr.top + pr.height / 2) : 0,
      rows,
    };
  });
  const links = [...footer.querySelectorAll('a, button')].map((el) => {
    const q = el.getBoundingClientRect();
    return { text: (el.textContent || '').trim(), w: r1(q.width), h: r1(q.height), left: r1(q.left), top: r1(q.top) };
  });
  const brand = footer.querySelector('.max-w-\\[380px\\]');
  const bar = footer.querySelector('[data-testid=footer-bottom]');
  const barSpan = bar ? bar.querySelector('span') : null;
  const barR = bar ? bar.getBoundingClientRect() : null;
  const spanR = barSpan ? barSpan.getBoundingClientRect() : null;
  const sc = footer.querySelector('[data-testid=footer-support-card]');
  const scR = sc ? sc.getBoundingClientRect() : null;
  const cta = footer.querySelector('[data-testid=footer-contact-cta]');
  const ctaR = cta ? cta.getBoundingClientRect() : null;
  const support = sc ? {
    text: sc.innerText.replace(/\n+/g, ' | '), title: (sc.querySelector('p') || {}).textContent || '',
    sub: (sc.querySelectorAll('p')[1] || {}).textContent || '',
    left: r1(scR.left), right: r1(scR.right), top: r1(scR.top), bottom: r1(scR.bottom), w: r1(scR.width), scrollW: sc.scrollWidth, clientW: sc.clientWidth,
    cta: cta ? { text: cta.textContent.trim(), tag: cta.tagName, href: cta.getAttribute('href'), target: cta.getAttribute('target'), rel: cta.getAttribute('rel'),
                 w: r1(ctaR.width), h: r1(ctaR.height), left: r1(ctaR.left), right: r1(ctaR.right), top: r1(ctaR.top), bottom: r1(ctaR.bottom) } : null,
    aboveBottom: barR ? Math.round(scR.bottom) <= Math.round(barR.top) + 1 : false,
  } : null;
  const aboutBtn = footer.querySelector('[data-testid=footer-about]');
  const about = aboutBtn ? { text: aboutBtn.textContent.trim(), inCol0: !!aboutBtn.closest('[data-testid=footer-col-nightops]'),
    count: footer.querySelectorAll('[data-testid=footer-about]').length } : null;
  const footerText = footer.innerText || '';
  const count = (s) => footerText.split(s).length - 1;
  const hero = document.querySelector('[data-testid=landing-hero]');
  const h1 = hero ? hero.querySelector('h1') : null;
  const ps = hero ? [...hero.querySelectorAll('p')] : [];
  const sub = hero ? ps[1] : null;
  const h1CS = h1 ? getComputedStyle(h1) : null;
  const subCS = sub ? getComputedStyle(sub) : null;
  const h1R = h1 ? h1.getBoundingClientRect() : null;
  const subR = sub ? sub.getBoundingClientRect() : null;
  const h1Nodes = h1 ? [...h1.childNodes].filter((n) => n.textContent && n.textContent.trim().length).map((n) => ({
    text: n.textContent.replace(/\u00a0/g, ' '),
    lines: lineCount(n),
  })) : [];
  return {
    sw: document.documentElement.scrollWidth, iw: window.innerWidth,
    brandLeft: brand ? r1(brand.getBoundingClientRect().left) : 0,
    cols, links,
    counts: {
      privacyTestid: footer.querySelectorAll('[data-testid=legal-link-privacy]').length,
      termsTestid: footer.querySelectorAll('[data-testid=legal-link-terms]').length,
      privacyText: count('Maxfiylik siyosati') + count('개인정보처리방침'),
      termsText: count('Foydalanish shartlari') + count('이용약관'),
    },
    bar: bar ? {
      text: (bar.innerText || '').trim(), textAlign: getComputedStyle(bar).textAlign,
      controlCount: bar.querySelectorAll('a, button').length,
      spanH: spanR ? r1(spanR.height) : 0, lines: lineCount(bar),
      left: barSpan && spanR ? r1(spanR.left) : (barR ? r1(barR.left) : 0),
    } : null,
    support, about,
    personal: /[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(footer.innerText || '') || /(\+?82|010)[-\s]?\d{3,4}[-\s]?\d{4}/.test(footer.innerText || ''),
    hero: h1 ? {
      h1: h1.innerText.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim(),
      h1Lines: Math.round(h1R.height / parseFloat(h1CS.lineHeight)),
      h1H: r1(h1R.height), lh: r1(parseFloat(h1CS.lineHeight)),
      h1Left: r1(h1R.left), h1Right: r1(h1R.right), h1Nodes,
      sub: sub ? sub.innerText.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim() : '',
      subLines: sub ? Math.round(subR.height / parseFloat(subCS.lineHeight)) : 0,
      subH: sub ? r1(subR.height) : 0,
    } : null,
  };
}
"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', default=DEFAULT_URL)
    args = ap.parse_args()
    base = args.url
    R = {'url': base, 'timestamp': time.strftime('%Y-%m-%d %H:%M:%S'), 'checks': [], 'shots': [], 'errors': []}

    def check(name, ok, detail=''):
        R['checks'].append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:400]})
        print(('PASS ' if ok else 'FAIL ') + name + (f' — {str(detail)[:220]}' if detail != '' else ''))
        return bool(ok)

    combos = [
        (390, 844, True, 'dark', 'uz', ''),
        (390, 844, True, 'light', 'uz', '-day'),
        (390, 844, True, 'dark', 'ko', '-ko'),
        (390, 844, True, 'light', 'ko', '-ko-day'),
        (1440, 900, False, 'dark', 'uz', ''),
        (1440, 900, False, 'light', 'uz', '-day'),
        (1440, 900, False, 'dark', 'ko', '-ko'),
        (1440, 900, False, 'light', 'ko', '-ko-day'),
    ]
    with sync_playwright() as pw:
        b = pw.chromium.launch(headless=True, executable_path=CHROME, args=ARGS)
        for width, height, mobile, theme, lang, suffix in combos:
            label = f'{width}-{theme}-{lang}'
            ctx = b.new_context(viewport={'width': width, 'height': height}, device_scale_factor=2 if mobile else 1,
                                is_mobile=mobile, has_touch=mobile)
            ctx.add_init_script(
                f"try {{ localStorage.setItem('nightops.theme.v2', '{theme}'); localStorage.setItem('np.lang', '{lang}'); }} catch(e) {{}}")
            page = ctx.new_page()
            errs = []
            page.on('pageerror', lambda e: errs.append(str(e)[:200]))
            page.on('console', lambda m: errs.append(m.text[:200]) if m.type == 'error' else None)
            page.goto(base, wait_until='domcontentloaded')
            page.wait_for_selector('footer', timeout=30000)
            page.wait_for_timeout(900)

            # ── hero viewport shot at the top ──
            page.evaluate("() => window.scrollTo(0, 0)")
            page.wait_for_timeout(250)
            hero_shot = os.path.join(DL, f'nightops-hero-v2-{width}{suffix}.png')
            page.screenshot(path=hero_shot)
            R['shots'].append(hero_shot)

            # ── footer element shot ──
            page.locator('footer').scroll_into_view_if_needed()
            page.wait_for_timeout(300)
            foot_shot = os.path.join(DL, f'nightops-footer-v2-{width}{suffix}.png')
            page.locator('footer').screenshot(path=foot_shot)
            R['shots'].append(foot_shot)

            m = page.evaluate(MEASURE)
            exp = EXPECT[lang]
            check(f'{label}: no horizontal overflow (sw == iw)', m['sw'] == m['iw'], f"{m['sw']} / {m['iw']}")
            cols = m['cols']

            # 2×2 on mobile, 4 columns in one row on desktop
            if width == 390:
                lefts = sorted({round(c['left']) for c in cols})
                tops = sorted({round(c['top']) for c in cols})
                check(f'{label}: footer grid is 2×2', len(lefts) == 2 and len(tops) == 2, f'lefts={lefts} tops={tops}')
                # reading order: NightOps | Boshlash on row 1, Huquqiy | Ma’lumot on row 2
                c0, c1, c2, c3 = cols
                check(f'{label}: 2×2 order NightOps/Boshlash → Huquqiy/Ma’lumot',
                      round(c0['top']) == round(c1['top']) < round(c2['top']) == round(c3['top']) and round(c0['left']) == round(c2['left']) < round(c1['left']) == round(c3['left']),
                      [(c['key'], round(c['left']), round(c['top'])) for c in cols])
                widths = [round(c['w']) for c in cols]
                check(f'{label}: balanced column widths', max(widths) - min(widths) <= 2, widths)
            else:
                lefts = sorted({round(c['left']) for c in cols})
                tops = {round(c['top']) for c in cols}
                check(f'{label}: footer grid is 4 columns in one row', len(lefts) == 4 and len(tops) == 1, f'lefts={lefts} tops={tops}')
                widths = [round(c['w']) for c in cols]
                check(f'{label}: balanced 4-col widths', max(widths) - min(widths) <= 2, widths)

            check(f'{label}: column headers match', [c['header'] for c in cols] == exp['cols'], [c['header'] for c in cols])
            check(f'{label}: column order data-testids',
                  [c['key'] for c in cols] == ['footer-col-nightops', 'footer-col-boshlash', 'footer-col-huquqiy', 'footer-col-malumot'],
                  [c['key'] for c in cols])

            # tight Iqra-style rhythm: ~28px row pitch, header→first-row center ~27px
            pitches = []
            for c in cols:
                ys = [r['centerY'] for r in c['rows']]
                pitches += [round(ys[i + 1] - ys[i], 1) for i in range(len(ys) - 1)]
                first_gap = round(c['rows'][0]['centerY'] - c['headerCenterY'], 1)
                check(f'{label}: {c["header"]} header→first row tight (~27px)', 22 <= first_gap <= 31, first_gap)
            check(f'{label}: footer row pitch tight (~28px, Iqra rhythm)', pitches and max(pitches) <= 33 and min(pitches) >= 24, pitches)

            # every footer row stays on one line (no awkward wrap)
            wrapped = [r['text'] for c in cols for r in c['rows'] if r['lines'] != 1]
            check(f'{label}: every footer row is single-line', not wrapped, wrapped[:4])

            # tap targets >= 44×44, flush left on their column edge
            bad_sz = [l for l in m['links'] if l['w'] < 44 or l['h'] < 44]
            check(f'{label}: all footer controls ≥ 44×44', len(bad_sz) == 0, bad_sz[:3])
            col_lefts = [round(c['left']) for c in cols]
            misaligned = []
            for c in cols:
                for r in c['rows']:
                    if r['interactive'] and round(r['left']) not in col_lefts and abs(round(r['left']) - round(c['left'])) > 1:
                        misaligned.append((c['header'], r['text'], r['left'], c['left']))
            check(f'{label}: controls flush-left on column edge', not misaligned, misaligned[:3])

            # content: legal links appear exactly once, PIPA + Ma’lumot notes present
            check(f'{label}: privacy link appears exactly once',
                  m['counts']['privacyTestid'] == 1 and m['counts']['privacyText'] == 1, m['counts'])
            check(f'{label}: terms link appears exactly once',
                  m['counts']['termsTestid'] == 1 and m['counts']['termsText'] == 1, m['counts'])
            text_ok = (exp['pipa'] in [r['text'] for r in cols[2]['rows']]
                       and [r['text'] for r in cols[3]['rows']] == exp['notes'])
            check(f'{label}: Huquqiy PIPA row + Ma’lumot 3 notes', text_ok,
                  ([r['text'] for r in cols[2]['rows']], [r['text'] for r in cols[3]['rows']]))

            check(f'{label}: About link in NightOps column, opens modal (label localised)',
                  m['about'] and m['about']['text'] == exp['about'] and m['about']['inCol0'] and m['about']['count'] == 1
                  and cols[0]['rows'][-1]['testid'] == 'footer-about', m['about'])
            scard = m['support']
            check(f'{label}: Iqra-style support card copy + Telegram CTA (no personal contact)',
                  scard and scard['title'].strip() == exp['supportTitle'] and scard['sub'].strip() == exp['supportSub']
                  and scard['cta'] and scard['cta']['text'] == exp['cta'] and scard['cta']['tag'] == 'A'
                  and scard['cta']['href'] == 'https://t.me/nightops_uz_bot' and scard['cta']['target'] == '_blank'
                  and 'noopener' in (scard['cta']['rel'] or '') and not m['personal'],
                  {'title': scard['title'] if scard else None, 'sub': scard['sub'] if scard else None, 'cta': scard['cta'] if scard else None, 'personal': m['personal']})
            check(f'{label}: support card sits above footer bottom, fits width, CTA ≥ 44px and inside card',
                  scard and scard['aboveBottom'] and scard['scrollW'] <= scard['clientW'] + 1 and scard['left'] >= 0 and scard['right'] <= width
                  and scard['cta']['w'] >= 44 and scard['cta']['h'] >= 44 and scard['cta']['right'] <= scard['right'] + 0.5,
                  {'aboveBottom': scard['aboveBottom'], 'scrollW': scard['scrollW'], 'clientW': scard['clientW'], 'cta': scard['cta']})

            # bottom bar: left-aligned single line, no orphan links
            bar = m['bar']
            check(f'{label}: bottom copyright single-line left-aligned, no controls',
                  bar and bar['text'] == exp['kop'] and bar['textAlign'] in ('left', 'start') and bar['lines'] == 1
                  and bar['controlCount'] == 0 and bar['spanH'] <= 20,
                  bar)
            check(f'{label}: bottom bar aligns with footer content left edge',
                  bar and abs(bar['left'] - m['brandLeft']) <= 1, f"{bar['left'] if bar else None} vs {m['brandLeft']}")

            # hero hook (v3.0.8)
            h = m['hero']
            check(f'{label}: hero headline exact', h and h['h1'] == exp['h1'], (h or {}).get('h1'))
            check(f'{label}: hero subtitle exact', h and h['sub'] == exp['sub'], (h or {}).get('sub'))
            if width == 390:
                check(f'{label}: hero headline fits 2–3 lines on 390', h and 2 <= h['h1Lines'] <= 3, (h or {}).get('h1Lines'))
                check(f'{label}: hero headline text nodes stay on one line each (no orphan dash/word)',
                      h and all(n['lines'] == 1 for n in h['h1Nodes']), (h or {}).get('h1Nodes'))
                check(f'{label}: hero subtitle wraps cleanly ≤3 lines', h and 1 <= h['subLines'] <= 3, (h or {}).get('subLines'))
            else:
                check(f'{label}: hero headline balanced 1–3 lines', h and 1 <= h['h1Lines'] <= 3, (h or {}).get('h1Lines'))
            check(f'{label}: hero headline inside viewport gutters',
                  h and h['h1Left'] >= 12 and h['h1Right'] <= width - 12, f"{(h or {}).get('h1Left')}..{(h or {}).get('h1Right')} / {width}")

            # About modal opens a clean info sheet (mission, no personal data)
            page.locator('[data-testid=landing-footer] [data-testid=footer-about]').scroll_into_view_if_needed()
            page.wait_for_timeout(200)
            page.click('[data-testid=landing-footer] [data-testid=footer-about]')
            page.wait_for_selector('[data-testid=legal-about]', timeout=8000)
            page.wait_for_timeout(350)
            ab = page.evaluate("""() => {
              const dlg = document.querySelector('[role=dialog]');
              const body = document.querySelector('[data-testid=legal-about]');
              const panel = document.querySelector('.sheetpanel');
              const title = document.querySelector('[data-testid=legal-sheet-title]');
              const r = panel ? panel.getBoundingClientRect() : null;
              const txt = body ? body.innerText : '';
              return { title: title ? title.textContent.trim() : '', text: txt, len: txt.length,
                panelW: r ? Math.round(r.width) : 0, panelL: r ? Math.round(r.left) : 0, panelR: r ? Math.round(r.right) : 0,
                sw: document.documentElement.scrollWidth, iw: innerWidth, hasDialog: !!dlg,
                personal: /[\\w.+-]+@[\\w-]+\\.[a-z]{2,}/i.test(txt) || /(\\+?82|010)[-\\s]?\\d{3,4}[-\\s]?\\d{4}/.test(txt) };
            }""")
            R.setdefault('aboutSheets', {})[label] = {'title': ab['title'], 'len': ab['len'], 'panelW': ab['panelW']}
            missing = [s for s in exp['aboutSheet'] if s not in (ab['title'] + ' ' + ab['text'])]
            check(f'{label}: footer About opens clean info sheet with mission (no personal data)',
                  ab['hasDialog'] and not missing and not ab['personal']
                  and ab['panelL'] >= 0 and ab['panelR'] <= width and ab['sw'] == ab['iw'],
                  {'title': ab['title'], 'missing': missing, 'panelW': ab['panelW'], 'len': ab['len']})
            if width == 390 or theme == 'dark':
                shot_ab = os.path.join(DL, f'nightops-footer-about-{width}{suffix}.png')
                page.screenshot(path=shot_ab)
                R['shots'].append(shot_ab)
            page.keyboard.press('Escape')
            page.wait_for_selector('[data-testid=legal-about]', state='detached', timeout=5000)
            page.wait_for_timeout(150)

            R['errors'] += [{'ctx': label, 'text': e} for e in errs]
            check(f'{label}: console/page errors 0', len(errs) == 0, errs[:3])
            ctx.close()
        b.close()

    fails = [c for c in R['checks'] if not c['ok']]
    R['verdict'] = 'PASS' if not fails and not R['errors'] else 'FAIL'
    R['passed'] = len(R['checks']) - len(fails)
    R['total'] = len(R['checks'])
    json.dump(R, open('/workspace/work/nightops/qa-footer-v2-results.json', 'w'), ensure_ascii=False, indent=1)
    print(f"\nVERDICT {R['verdict']} — {R['passed']}/{R['total']} checks, {len(R['errors'])} errors")
    print('SHOTS', len(R['shots']), '→', DL)
    raise SystemExit(0 if R['verdict'] == 'PASS' else 1)


if __name__ == '__main__':
    main()
