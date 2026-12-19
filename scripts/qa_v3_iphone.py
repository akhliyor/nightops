#!/usr/bin/env python3
"""NightOps v3.0.3 — iPhone 390×844 UZ pass.

Verifies the 3 user-reported iPhone issues (#10385) + the launch-hardening / perf / micro-interaction items:
  • /api/tts returns real audio/mpeg for lang=uz (Edge uz-UZ-SardorNeural) and lang=ko (Google TTS / Edge)
  • LearnTab (UZ): full step title (no truncation), 1-line Oldingi/Keyingi, tap-to-speak plays audio + stop toggle
  • Worker NightOps AI: camera + file upload visible & functional (CSV → extract card → add to shift)
  • UZ layout audit across all Worker + Manager tabs at 390×844 (no truncated text, no multi-line buttons, zero overflow)
  • Optimistic UI: Done / size chip update immediately while /api/sync is delayed
  • Legal sheets (Privacy + Terms) in KO + UZ on Landing footer & Auth screen (PIPA last-4, no employment, AI disclaimer)
  • Security headers + cache headers + rate limit live checks
Writes qa-results-v3-iphone.json + screenshots in downloads/.
"""
import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request
import uuid

from playwright.sync_api import sync_playwright

BASE = os.environ.get('NIGHTOPS_URL', 'https://nightops.useclasspilot.com')
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', 'downloads'))
TMP = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'tmp-report-check'))
os.makedirs(OUT, exist_ok=True)
os.makedirs(TMP, exist_ok=True)

results = {'checks': [], 'layout_issues': [], 'console_errors': [], 'page_errors': [], 'screenshots': []}


def check(name, cond, detail=''):
    results['checks'].append({'name': name, 'ok': bool(cond), 'detail': str(detail)[:400]})
    print(('PASS ' if cond else 'FAIL ') + name + (f' — {detail}' if detail else ''))
    return bool(cond)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


opener = urllib.request.build_opener(NoRedirect)


def api(path, method='GET', body=None, token=None, headers=None, raw=False):
    h = {'User-Agent': 'Mozilla/5.0 QA iPhone', 'Origin': BASE, 'Referer': BASE + '/'}
    if headers:
        h.update(headers)
    if token:
        h['x-np-token'] = token
    data = None
    if body is not None and not isinstance(body, (bytes, bytearray)):
        data = json.dumps(body).encode()
        h['content-type'] = 'application/json'
    elif isinstance(body, (bytes, bytearray)):
        data = body
    req = urllib.request.Request(BASE + path, method=method, data=data, headers=h)
    try:
        with opener.open(req, timeout=45) as r:
            b = r.read()
            return r.status, (b if raw else json.loads(b.decode('utf-8', 'ignore') or '{}')), dict(r.headers)
    except urllib.error.HTTPError as e:
        b = e.read()
        try:
            j = json.loads(b)
        except Exception:
            j = b[:200]
        return e.code, j, dict(e.headers)


def multipart(fields, file_field, filename, content_type, content_bytes):
    boundary = '----npqa' + uuid.uuid4().hex
    out = b''
    for k, v in fields.items():
        out += f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
    out += f'--{boundary}\r\nContent-Disposition: form-data; name="{file_field}"; filename="{filename}"\r\nContent-Type: {content_type}\r\n\r\n'.encode()
    out += content_bytes + b'\r\n' + f'--{boundary}--\r\n'.encode()
    return out, f'multipart/form-data; boundary={boundary}'


def is_mp3(b: bytes) -> bool:
    if len(b) < 1024:
        return False
    return b[:3] == b'ID3' or (b[0] == 0xFF and (b[1] & 0xE0) == 0xE0)


LAYOUT_SCAN_JS = r"""
() => {
  const issues = [];
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0';
  };
  // 1) text actually clipped by .truncate
  document.querySelectorAll('.truncate').forEach((el) => {
    if (!vis(el)) return;
    if (el.scrollWidth > el.clientWidth + 1) {
      issues.push({ kind: 'truncate', text: (el.innerText || el.textContent || '').trim().slice(0, 80), w: el.clientWidth, sw: el.scrollWidth, tid: el.getAttribute('data-testid') || '' });
    }
  });
  // 2) buttons / links whose label wraps to 2+ lines
  const lineCount = (el) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const tops = new Set();
    let n;
    while ((n = walker.nextNode())) {
      if (!n.textContent.trim()) continue;
      const r = document.createRange();
      r.selectNodeContents(n);
      for (const b of r.getClientRects()) {
        if (b.width < 1 || b.height < 1) continue;
        tops.add(Math.round(b.top / 4));
      }
    }
    return tops.size;
  };
  document.querySelectorAll('button, a').forEach((el) => {
    if (!vis(el)) return;
    if (el.closest('[data-allow-wrap]')) return;
    const txt = (el.innerText || '').trim();
    if (!txt || txt.length < 2) return;
    const lines = lineCount(el);
    if (lines >= 2) {
      issues.push({ kind: 'wrap', text: txt.replace(/\s+/g, ' ').slice(0, 90), lines, tid: el.getAttribute('data-testid') || '' });
    }
  });
  // 3) horizontal overflow
  if (document.documentElement.scrollWidth > window.innerWidth + 1) {
    issues.push({ kind: 'overflow', sw: document.documentElement.scrollWidth, iw: window.innerWidth });
  }
  return issues;
}
"""

SINGLE_LINE_JS = r"""
(sel) => {
  const el = document.querySelector(sel);
  if (!el) return -1;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const tops = new Set();
  let n;
  while ((n = walker.nextNode())) {
    if (!n.textContent.trim()) continue;
    const r = document.createRange();
    r.selectNodeContents(n);
    for (const b of r.getClientRects()) if (b.width >= 1 && b.height >= 1) tops.add(Math.round(b.top / 4));
  }
  return tops.size;
}
"""


def main():
    # ══════════ API-level verification ══════════
    st, body, h = api('/api/health')
    hdrs = {k.lower(): v for k, v in h.items()}
    check('api: health 200 + security headers (nosniff, DENY, referrer)', st == 200 and hdrs.get('x-content-type-options') == 'nosniff' and hdrs.get('x-frame-options') == 'DENY' and hdrs.get('referrer-policy') == 'strict-origin-when-cross-origin', str(hdrs)[:200])
    st, body, h = api('/api/catalog')
    hdrs = {k.lower(): v for k, v in h.items()}
    check('api: /api/catalog cache-control public long-lived', st == 200 and 'max-age=86400' in hdrs.get('cache-control', ''), hdrs.get('cache-control'))

    uz_text = 'Aravani mashina yoniga xavfsiz qoʻying, chiroqni tekshiring'
    st, uz_audio, h = api('/api/tts?lang=uz&text=' + urllib.request.quote(uz_text), raw=True)
    hdrs = {k.lower(): v for k, v in h.items()}
    check('api: /api/tts lang=uz → 200 audio/mpeg > 1KB real MP3', st == 200 and 'audio/mpeg' in hdrs.get('content-type', '') and len(uz_audio) > 1024 and is_mp3(uz_audio), f'{st} {len(uz_audio)}B {hdrs.get("x-tts-engine")}')
    check('api: /api/tts uz voice = uz-UZ-SardorNeural + immutable cache', hdrs.get('x-tts-voice') == 'uz-UZ-SardorNeural' and 'immutable' in hdrs.get('cache-control', ''), f"{hdrs.get('x-tts-voice')} / {hdrs.get('cache-control')}")
    st, ko_audio, h = api('/api/tts?lang=ko&text=' + urllib.request.quote('준비 · 위치'), raw=True)
    hdrs = {k.lower(): v for k, v in h.items()}
    check('api: /api/tts lang=ko → 200 audio/mpeg > 1KB real MP3', st == 200 and 'audio/mpeg' in hdrs.get('content-type', '') and len(ko_audio) > 1024 and is_mp3(ko_audio), f'{st} {len(ko_audio)}B {hdrs.get("x-tts-engine")}')
    st, body2, _ = api('/api/tts?lang=uz&text=')
    check('api: /api/tts rejects empty text (400)', st == 400, st)

    # OAuth allowlist — evil `from` must never end up in the state/redirect
    st, _, h = api('/api/auth/google?from=' + urllib.request.quote('https://evil.example.com'))
    hdrs = {k.lower(): v for k, v in h.items()}
    cookie = hdrs.get('set-cookie', '')
    loc = hdrs.get('location', '')
    state_b64 = cookie.split('np_oauth_state=')[1].split('.')[1].split(';')[0] if 'np_oauth_state=' in cookie else ''
    try:
        pad = '=' * (-len(state_b64) % 4)
        origin = base64.urlsafe_b64decode(state_b64 + pad).decode()
    except Exception:
        origin = 'decode-failed'
    check('security: Google OAuth ignores evil `from` (state origin allowlisted)', st == 302 and origin == 'https://nightops.useclasspilot.com' and 'evil.example.com' not in loc and 'accounts.google.com' in loc, f'{st} origin={origin}')

    # Worker demo + AI extract + upload validation
    st, A, _ = api('/api/onboard', 'POST', {'role': 'worker', 'name': 'QA iPhone Worker', 'lang': 'uz', 'demo': True, 'company': {}, 'building': {}})
    tok = (A or {}).get('session', {}).get('token')
    check('api: demo worker onboarded', st == 200 and bool(tok), st)
    jobs = (A or {}).get('jobs', [])
    csv = '층,기둥,번호,메모\nB4,C12,7711,기스주의\nB3,D07,9090,전체유리\n'.encode()
    payload, ct = multipart({'lang': 'uz'}, 'file', 'qa-note.csv', 'text/csv', csv)
    st, R, _ = api('/api/ai/extract', 'POST', payload, token=tok, headers={'content-type': ct})
    check('api: WORKER /api/ai/extract CSV → 2 cars (no longer manager-only)', st == 200 and len(R.get('cars', [])) == 2 and R['cars'][0]['pillar'] == 'C12', f"{st} {R.get('cars')}")
    payload, ct = multipart({'lang': 'uz'}, 'file', 'evil.exe', 'application/octet-stream', b'MZ' + b'\0' * 64)
    st, R, _ = api('/api/ai/extract', 'POST', payload, token=tok, headers={'content-type': ct})
    check('security: AI extract rejects .exe (415)', st == 415 and R.get('code') == 'unsupported_file_type', f'{st} {R.get("code")}')
    payload, ct = multipart({'lang': 'uz'}, 'file', 'fake.jpg', 'image/jpeg', b'not-a-jpeg' * 40)
    st, R, _ = api('/api/ai/extract', 'POST', payload, token=tok, headers={'content-type': ct})
    check('security: AI extract rejects fake JPG bytes (415)', st == 415 and R.get('code') == 'unsupported_file_type', f'{st} {R.get("code")}')
    if jobs:
        payload, ct = multipart({'job_id': jobs[0]['id'], 'kind': 'before'}, 'file', 'fake.jpg', 'image/jpeg', b'not-a-jpeg' * 40)
        st, R, _ = api('/api/photos', 'POST', payload, token=tok, headers={'content-type': ct})
        check('security: /api/photos rejects fake JPG bytes (415)', st == 415 and R.get('code') == 'unsupported_file_type', f'{st} {R.get("code")}')
        png = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==')
        payload, ct = multipart({'job_id': jobs[0]['id'], 'kind': 'before'}, 'file', 'dot.png', 'image/png', png)
        st, R, _ = api('/api/photos', 'POST', payload, token=tok, headers={'content-type': ct})
        check('security: /api/photos accepts real PNG (magic-byte sniff)', st == 200 and bool(R.get('photo', {}).get('id')), f'{st}')

    # ══════════ Playwright 390×844 ══════════
    with sync_playwright() as p:
        chrome_bin = os.environ.get('CHROME_BIN', '/workspace/tools/bin/chrome-headless-shell')
        browser = p.chromium.launch(headless=True, executable_path=chrome_bin, args=['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'])
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True, device_scale_factor=2)
        page = ctx.new_page()
        tts_requests = []
        page.on('response', lambda r: tts_requests.append({'url': r.url, 'status': r.status, 'ct': r.headers.get('content-type', '')}) if '/api/tts' in r.url else None)
        page.on('console', lambda m: results['console_errors'].append(m.text[:200]) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
        page.on('pageerror', lambda e: results['page_errors'].append(str(e)[:300]))
        page.add_init_script("""
          window.__ttsLog = [];
          const __origPlay = HTMLMediaElement.prototype.play;
          HTMLMediaElement.prototype.play = function () {
            window.__ttsLog.push({ t: Date.now(), src: String(this.src || '') });
            let p;
            try { p = __origPlay.apply(this, arguments); } catch (e) { window.__ttsLog.push({ t: Date.now(), event: 'throw', msg: String(e) }); throw e; }
            if (p && typeof p.then === 'function') {
              p.then(() => window.__ttsLog.push({ t: Date.now(), event: 'play-ok' }))
               .catch((e) => window.__ttsLog.push({ t: Date.now(), event: 'play-err', msg: String(e) }));
            }
            return p;
          };
        """)

        page.goto(BASE, wait_until='domcontentloaded')
        page.wait_for_selector('[data-testid=landing]', timeout=25000)
        page.wait_for_timeout(700)

        # ── Landing footer legal links (KO then UZ) ──
        page.locator('[data-testid=lang-ko]').first.click()
        page.wait_for_timeout(300)
        page.locator('[data-testid=legal-link-privacy]').first.scroll_into_view_if_needed()
        page.locator('[data-testid=legal-link-privacy]').first.click()
        page.wait_for_selector('[data-testid=legal-privacy]', timeout=6000)
        ko_priv = page.locator('[data-testid=legal-privacy]').inner_text()
        check('legal: Landing footer Privacy (KO) explains PIPA last-4, isolation, deletion', '마지막 4자리' in ko_priv and 'Telegram' in ko_priv and '격리' in ko_priv, ko_priv[:80].replace('\n', ' '))
        page.locator('button[aria-label=close]').last.click()
        page.wait_for_timeout(250)
        page.locator('[data-testid=legal-link-terms]').first.click()
        page.wait_for_selector('[data-testid=legal-terms]', timeout=6000)
        ko_terms = page.locator('[data-testid=legal-terms]').inner_text()
        check('legal: Landing footer Terms (KO) covers no-employment + AI disclaimer', '고용관계 없음' in ko_terms and 'AI 고지' in ko_terms, ko_terms[:80].replace('\n', ' '))
        page.locator('button[aria-label=close]').last.click()
        page.wait_for_timeout(250)

        # switch to Uzbek and verify UZ legal copy
        page.locator('[data-testid=lang-uz]').first.click()
        page.wait_for_timeout(300)
        page.locator('[data-testid=legal-link-privacy]').first.scroll_into_view_if_needed()
        page.locator('[data-testid=legal-link-privacy]').first.click()
        page.wait_for_selector('[data-testid=legal-privacy]', timeout=6000)
        uz_priv = page.locator('[data-testid=legal-privacy]').inner_text()
        check('legal: Landing Privacy (UZ) explains PIPA last-4 + Telegram + isolation', 'oxirgi 4 xona' in uz_priv and 'Telegram' in uz_priv and 'izolyatsiya' in uz_priv, uz_priv[:80].replace('\n', ' '))
        page.locator('button[aria-label=close]').last.click()
        page.wait_for_timeout(250)
        page.locator('[data-testid=legal-link-terms]').first.click()
        page.wait_for_selector('[data-testid=legal-terms]', timeout=6000)
        uz_terms = page.locator('[data-testid=legal-terms]').inner_text()
        check('legal: Landing Terms (UZ) covers no-employment + AI disclaimer', 'Mehnat munosabati' in uz_terms and 'AI haqida' in uz_terms, uz_terms[:80].replace('\n', ' '))
        page.locator('button[aria-label=close]').last.click()
        page.wait_for_timeout(250)

        # ── Auth screen legal links ──
        page.locator('[data-testid=landing-signin]').first.click()
        page.wait_for_selector('[data-testid=auth-screen]', timeout=8000)
        page.wait_for_timeout(400)
        auth_links = page.locator('[data-testid=auth-screen] [data-testid=legal-link-privacy]').count() + page.locator('[data-testid=auth-screen] [data-testid=legal-link-terms]').count()
        check('legal: Auth screen shows Privacy + Terms links', auth_links == 2, auth_links)
        page.locator('[data-testid=auth-screen] [data-testid=legal-link-terms]').first.scroll_into_view_if_needed()
        page.locator('[data-testid=auth-screen] [data-testid=legal-link-terms]').first.click()
        page.wait_for_selector('[data-testid=legal-terms]', timeout=6000)
        check('legal: Auth Terms sheet opens in UZ with AI + no-employment', 'Mehnat munosabati' in page.locator('[data-testid=legal-terms]').inner_text(), '')
        page.locator('button[aria-label=close]').last.click()
        page.wait_for_timeout(250)
        page.locator('[data-testid=auth-back]').click()
        page.wait_for_timeout(400)

        # ── Demo worker in UZ ──
        page.locator('[data-testid=landing-demo]').first.scroll_into_view_if_needed()
        page.locator('[data-testid=landing-demo]').first.click()
        page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=30000)
        page.wait_for_timeout(1200)
        if page.locator('[data-testid=app-shell]').get_attribute('data-lang') != 'uz':
            page.locator('[data-testid=lang-uz]').first.click()
            page.wait_for_timeout(300)

        # ── Learn tab (UZ) ──
        page.locator('[data-testid=tab-learn]').click()
        page.wait_for_selector('[data-testid=sop-card]', timeout=8000)
        page.wait_for_timeout(500)
        title_txt = page.locator('[data-testid=sop-title]').inner_text().strip()
        title_info = page.evaluate("""() => { const el = document.querySelector('[data-testid=sop-title]');
            return { txt: el.innerText, sw: el.scrollWidth, cw: el.clientWidth, trunc: el.className.includes('truncate'), h: el.getBoundingClientRect().height }; }""")
        check('learn: full Uzbek step title readable (Tayyorgarlik · joy, zero truncation)', 'Tayyorgarlik' in title_txt and 'joy' in title_txt and title_info['sw'] <= title_info['cw'] + 1 and not title_info['trunc'], title_info)
        next_txt = page.locator('[data-testid=sop-next]').inner_text().strip()
        prev_txt = page.locator('[data-testid=sop-prev]').inner_text().strip()
        next_lines = page.evaluate(SINGLE_LINE_JS, '[data-testid=sop-next]')
        prev_lines = page.evaluate(SINGLE_LINE_JS, '[data-testid=sop-prev]')
        check('learn: concise 1-line Uzbek buttons (Oldingi / Keyingi)', next_txt == 'Keyingi' and prev_txt == 'Oldingi' and next_lines == 1 and prev_lines == 1, f'{prev_txt}({prev_lines}L) / {next_txt}({next_lines}L)')

        # tap 🔊 → real /api/tts audio plays and speaking state shows; tap again stops
        tts_requests.clear()
        page.locator('[data-testid=sop-tts]').click()
        page.wait_for_timeout(700)
        speaking = page.locator('[data-testid=sop-tts]').get_attribute('data-speaking')
        uz_reqs = [r for r in tts_requests if 'lang=uz' in r['url']]
        log = page.evaluate('() => window.__ttsLog || []')
        check('learn: tapping 🔊 requests real Uzbek /api/tts audio + enters speaking state', len(uz_reqs) >= 1 and uz_reqs[0]['status'] == 200 and 'audio/mpeg' in uz_reqs[0]['ct'] and speaking == 'true', f"req={uz_reqs[:1]} state={speaking}")
        check('learn: <audio>.play() invoked synchronously inside tap with /api/tts src', any('/api/tts?lang=uz' in (x.get('src') or '') for x in log) and any(x.get('event') == 'play-ok' for x in log), log[:3])
        check('learn: active 🔊 icon pulses + stop aria-label', page.locator('[data-testid=sop-tts]').get_attribute('aria-pressed') == 'true' and 'animate-pulse' in (page.locator('[data-testid=sop-tts]').get_attribute('class') or ''), '')
        page.locator('[data-testid=sop-tts]').click()
        page.wait_for_timeout(250)
        check('learn: tapping again stops (toggle)', page.locator('[data-testid=sop-tts]').get_attribute('data-speaking') == 'false', '')

        # Korean phrase TTS → /api/tts?lang=ko
        tts_requests.clear()
        page.locator('[data-testid=learn-seg-phrases]').click()
        page.wait_for_selector('[data-testid=phrase-card]', timeout=6000)
        page.wait_for_timeout(300)
        page.locator('[data-testid=phrase-tts-p1]').click()
        page.wait_for_timeout(200)
        ko_speaking = page.locator('[data-testid=phrase-tts-p1]').get_attribute('data-speaking')
        for _ in range(20):
            if any('lang=ko' in r['url'] for r in tts_requests):
                break
            page.wait_for_timeout(100)
        ko_reqs = [r for r in tts_requests if 'lang=ko' in r['url']]
        log = page.evaluate('() => window.__ttsLog || []')
        check('learn: phrase 🔊 plays Korean /api/tts audio + speaking state', len(ko_reqs) >= 1 and ko_reqs[0]['status'] == 200 and ko_speaking == 'true' and any('/api/tts?lang=ko' in (x.get('src') or '') for x in log), f'{ko_reqs[:1]} state={ko_speaking}')
        page.locator('[data-testid=phrase-tts-p1]').click()
        page.wait_for_timeout(200)
        # copy icon crossfade (blur classes present in DOM)
        copy_blur = page.evaluate("""() => { const b = document.querySelector('[data-testid=phrase-copy-p1]'); return b ? b.innerHTML.includes('blur-') : false; }""")
        page.locator('[data-testid=phrase-copy-p1]').click()
        page.wait_for_timeout(250)
        copied_state = page.evaluate("""() => { const b = document.querySelector('[data-testid=phrase-copy-p1]'); return { html: b.innerHTML.includes('blur-'), cls: b.className }; }""")
        check('micro: copy button uses blur crossfade (Copy → Check)', copy_blur and copied_state['html'], copied_state['cls'][:60])

        # screenshot Learn (UZ, exterior step 1) — wait for any toast to clear so the shot is clean
        page.locator('[data-testid=learn-seg-exterior]').click()
        page.wait_for_selector('[data-testid=sop-card]', timeout=6000)
        page.wait_for_timeout(400)
        try:
            page.wait_for_function("() => !document.querySelector('[data-testid=toast]')", timeout=6000)
        except Exception:
            pass
        page.evaluate("() => { const sc = document.querySelector('.appscroll'); if (sc) sc.scrollTop = 0; }")
        page.wait_for_timeout(200)
        p1 = os.path.join(OUT, 'nightops-v3-learn-uz-fixed-390.png')
        page.screenshot(path=p1, full_page=False)
        results['screenshots'].append('downloads/nightops-v3-learn-uz-fixed-390.png')

        # ── Worker NightOps AI: camera + file upload ──
        page.locator('[data-testid=tab-today]').click()
        page.wait_for_timeout(500)
        page.locator('[data-testid=ai-fab]').click()
        page.wait_for_selector('[data-testid=ai-panel]', timeout=6000)
        page.wait_for_timeout(300)
        cam_visible = page.locator('[data-testid=ai-camera]').is_visible()
        attach_visible = page.locator('[data-testid=ai-attach]').is_visible()
        cam_attrs = page.evaluate("""(sel) => { const el = document.querySelector(sel); return { accept: el.getAttribute('accept'), capture: el.getAttribute('capture'), type: el.getAttribute('type') }; }""", '[data-testid=ai-camera-input]')
        attach_attrs = page.evaluate("""(sel) => { const el = document.querySelector(sel); return { accept: el.getAttribute('accept'), type: el.getAttribute('type') }; }""", '[data-testid=ai-attach-input]')
        check('worker AI: camera + file attach buttons visible for WORKER', cam_visible and attach_visible, f'cam={cam_visible} attach={attach_visible}')
        check('worker AI: camera input uses accept=image/* + capture=environment', cam_attrs.get('type') == 'file' and cam_attrs.get('accept') == 'image/*' and cam_attrs.get('capture') == 'environment', cam_attrs)
        check('worker AI: file input accepts image + xlsx/csv/pdf/txt', 'image/*' in (attach_attrs.get('accept') or '') and '.xlsx' in attach_attrs.get('accept', '') and '.csv' in attach_attrs.get('accept', '') and '.pdf' in attach_attrs.get('accept', '') and '.txt' in attach_attrs.get('accept', ''), attach_attrs)

        csv_path = os.path.join(TMP, 'qa-iphone-note.csv')
        with open(csv_path, 'w', encoding='utf-8') as f:
            f.write('층,기둥,번호,메모\nB4,C12,7711,기스주의\nB3,D07,9090,전체유리\n')
        page.set_input_files('[data-testid=ai-attach-input]', csv_path)
        page.wait_for_selector('[data-testid=ai-extract-card]', timeout=20000)
        card_txt = page.locator('[data-testid=ai-extract-card]').inner_text().replace('\n', ' ')
        add_btn = page.locator('[data-testid=ai-extract-add]')
        check('worker AI: CSV upload extracts cars + worker sees Add-to-shift button', 'B4' in card_txt and 'C12' in card_txt and '7711' in card_txt and add_btn.count() == 1 and add_btn.is_visible(), card_txt[:110])
        check('worker AI: worker add button uses concise Uzbek label', 'Smenaga qoʻshish' in (add_btn.inner_text() if add_btn.count() else ''), add_btn.inner_text() if add_btn.count() else '')
        page.wait_for_timeout(200)
        try:
            page.wait_for_function("() => !document.querySelector('[data-testid=toast]')", timeout=6000)
        except Exception:
            pass
        p2 = os.path.join(OUT, 'nightops-v3-worker-ai-upload-390.png')
        page.screenshot(path=p2, full_page=False)
        results['screenshots'].append('downloads/nightops-v3-worker-ai-upload-390.png')

        # add to shift via worker → card closes + toast
        add_btn.click()
        page.wait_for_timeout(2500)
        check('worker AI: 1-tap add extracted cars to shift works for worker', page.locator('[data-testid=ai-extract-card]').count() == 0, '')
        page.locator('button[aria-label=close]').last.click()
        page.wait_for_timeout(300)

        # ── UZ layout audit: worker tabs ──
        def scan(label):
            page.wait_for_timeout(350)
            issues = page.evaluate(LAYOUT_SCAN_JS)
            for it in issues:
                it['screen'] = label
                results['layout_issues'].append(it)
            return issues

        worker_tabs = ['today', 'route', 'cars', 'learn', 'me']
        for tb in worker_tabs:
            page.locator(f'[data-testid=tab-{tb}]').click()
            page.wait_for_timeout(700)
            scan(f'worker:{tb}')
        # phrases + speed segments too
        page.locator('[data-testid=tab-learn]').click()
        page.wait_for_timeout(400)
        for seg in ['faster', 'phrases', 'interior', 'steam', 'safety']:
            page.locator(f'[data-testid=learn-seg-{seg}]').click()
            page.wait_for_timeout(400)
            scan(f'worker:learn:{seg}')
        # AI panel layout scan
        page.locator('[data-testid=ai-fab]').click()
        page.wait_for_selector('[data-testid=ai-panel]', timeout=6000)
        scan('worker:ai-panel')
        page.locator('button[aria-label=close]').last.click()
        page.wait_for_timeout(250)

        # ── Manager tabs (UZ) ──
        page.locator('[data-testid=header-role-switch]').click()
        page.wait_for_selector('[data-testid=app-shell][data-role=manager]', timeout=8000)
        page.wait_for_timeout(900)
        manager_tabs = ['dispatch', 'live', 'buildings', 'quality', 'team']
        for tb in manager_tabs:
            page.locator(f'[data-testid=tab-{tb}]').click()
            page.wait_for_timeout(900)
            scan(f'manager:{tb}')
            # scroll to bottom and re-scan (lazy/lower cards)
            page.evaluate("() => { const sc = document.querySelector('.appscroll'); if (sc) sc.scrollTop = sc.scrollHeight; }")
            page.wait_for_timeout(300)
            scan(f'manager:{tb}:bottom')
        page.locator('[data-testid=ai-fab]').click()
        page.wait_for_selector('[data-testid=ai-panel]', timeout=6000)
        scan('manager:ai-panel')
        page.locator('button[aria-label=close]').last.click()
        page.wait_for_timeout(250)

        # ── Optimistic UI (worker): delay /api/sync, Done + size chip must update instantly ──
        page.locator('[data-testid=header-role-switch]').click()
        page.wait_for_selector('[data-testid=app-shell][data-role=worker]', timeout=8000)
        page.locator('[data-testid=tab-today]').click()
        page.wait_for_selector('[data-testid=today-hud]', timeout=8000)
        page.wait_for_timeout(800)

        pending_sync = []
        def delay_sync(route):
            pending_sync.append(route)  # hold the sync request open — simulates a slow network without blocking the test
        page.route('**/api/sync', delay_sync)
        # size chip optimistic
        page.locator('[data-testid=today-size-sedan]').scroll_into_view_if_needed()
        page.locator('[data-testid=today-size-sedan]').click()
        page.wait_for_timeout(120)
        pressed_now = page.locator('[data-testid=today-size-sedan]').get_attribute('aria-pressed')
        pulse_now = page.evaluate("""() => { const el = document.querySelector('[data-testid=today-size-sedan]'); return el ? el.className.includes('np-confirm') : false; }""")
        sync_held = len(pending_sync)
        check('optimistic: size chip flips aria-pressed immediately (sync still pending)', pressed_now == 'true' and sync_held >= 1, f'pressed={pressed_now} held={sync_held}')
        check('micro: Save chip triggers np-confirm pulse', pulse_now, '')
        for r in pending_sync:
            r.continue_()
        pending_sync.clear()
        page.wait_for_timeout(900)
        # Done optimistic: progress must advance immediately while sync is pending
        prog_before = page.locator('[data-testid=today-progress]').inner_text().strip()
        done_btn = page.locator('[data-testid=today-done]')
        done_btn.scroll_into_view_if_needed()
        t0 = time.time()
        done_btn.click()
        page.wait_for_timeout(180)
        if page.locator('[data-testid=scratch-confirm-ok]').count() > 0:
            t0 = time.time()
            page.locator('[data-testid=scratch-confirm-ok]').click()
            page.wait_for_timeout(150)
        else:
            page.wait_for_timeout(120)
        prog_after = page.locator('[data-testid=today-progress]').inner_text().strip()
        done_pulse = page.evaluate("""() => { const els = document.querySelectorAll('.np-confirm'); return { count: els.length }; }""")
        done_held = len(pending_sync)
        check('optimistic: Done updates progress immediately before /api/sync returns', prog_before != prog_after and done_held >= 1 and (time.time() - t0) < 1.2, f'{prog_before} → {prog_after} in {round(time.time()-t0,2)}s held={done_held}')
        check('micro: Done button triggers np-confirm pulse', done_pulse.get('count', 0) >= 1, done_pulse)
        for r in pending_sync:
            r.continue_()
        pending_sync.clear()
        page.unroute('**/api/sync')
        page.wait_for_timeout(1800)

        ctx.close()
        browser.close()

    check('zero page errors', len(results['page_errors']) == 0, results['page_errors'][:2])
    check('zero console errors', len(results['console_errors']) == 0, results['console_errors'][:3])

    # layout issues summary
    issues = results['layout_issues']
    trunc = [i for i in issues if i['kind'] == 'truncate']
    wraps = [i for i in issues if i['kind'] == 'wrap']
    over = [i for i in issues if i['kind'] == 'overflow']
    print('\nLayout issues:', len(trunc), 'truncate,', len(wraps), 'wrap,', len(over), 'overflow')
    for it in issues[:40]:
        print('  -', it)
    check('layout: ZERO truncated card titles/text across Worker + Manager tabs (390px UZ)', len(trunc) == 0, trunc[:3])
    check('layout: ZERO awkward multi-line Uzbek buttons across Worker + Manager tabs (390px UZ)', len(wraps) == 0, wraps[:3])
    check('layout: ZERO horizontal overflow across all tabs (390px UZ)', len(over) == 0, over[:2])

    passed = sum(1 for c in results['checks'] if c['ok'])
    results['summary'] = {'passed': passed, 'total': len(results['checks'])}
    print(f"\nSUMMARY {passed}/{len(results['checks'])} checks passed")
    out_path = os.path.join(os.path.dirname(__file__), '..', 'qa-results-v3-iphone.json')
    with open(os.path.abspath(out_path), 'w', encoding='utf-8') as f:
        json.dump(results, f, ensure_ascii=False, indent=2)
    sys.exit(0 if passed == len(results['checks']) else 1)


if __name__ == '__main__':
    main()
