#!/usr/bin/env python3
"""NightOps Company Trust Badge (§5) UI verification — both themes, 1440 & 390.

Creates a real onboarding tenant that picked a listed preset company (유진세차) without HQ
verification, injects its session into the browser (IndexedDB snapshot + localStorage), and
verifies the workspace header shows the subtle `미인증 · Tasdiqlanmagan` badge with AA contrast
and no overflow. Also verifies a custom-company tenant shows no badge.
"""
import json
import os
import sys
import urllib.request
import uuid
from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(__file__))
from audit_modes import SCAN_JS  # noqa: E402

BASE = os.environ.get('NIGHTOPS_URL', 'https://nightops.useclasspilot.com')
OUT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', 'downloads'))


def onboard(body):
    req = urllib.request.Request(BASE + '/api/onboard', data=json.dumps(body).encode(), method='POST', headers={'content-type': 'application/json', 'User-Agent': 'NightOps-TrustBadgeQA'})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode())


def inject_state(page, state):
    snap = {
        'session': state['session'], 'company': state.get('company'), 'building': state.get('building'),
        'buildings': state.get('buildings') or [state.get('building')], 'shift': state.get('shift'),
        'jobs': state.get('jobs', []), 'vehicles': state.get('vehicles', []), 'photos': state.get('photos', []),
        'messages': state.get('messages', []), 'workerPos': None, 'viewRole': state['session']['role'], 'lastSync': 1,
    }
    page.evaluate("""async (snap) => {
      localStorage.setItem('np.currentSession', snap.session.id);
      localStorage.setItem('np.lang', snap.session.lang || 'ko');
      const open = () => new Promise((res, rej) => { const r = indexedDB.open('nightops-db', 1); r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv'); if (!d.objectStoreNames.contains('ops')) d.createObjectStore('ops', { keyPath: 'client_uuid' }); if (!d.objectStoreNames.contains('photos')) d.createObjectStore('photos', { keyPath: 'client_uuid' }); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const db = await open();
      await new Promise((res, rej) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(snap, 'np.snap.' + snap.session.id); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
    }""", snap)


def main():
    results = {'checks': [], 'scans': [], 'errors': []}

    def check(name, cond, detail=''):
        results['checks'].append({'name': name, 'ok': bool(cond), 'detail': str(detail)[:300]})
        print(('PASS ' if cond else 'FAIL ') + name + (f' — {detail}' if detail else ''))

    tag = uuid.uuid4().hex[:6]
    preset_state = onboard({'role': 'manager', 'name': f'QA Timjang {tag}', 'lang': 'ko', 'company': {'presetKey': 'yujin'}, 'building': {'slug': 'haeundae-zenith'}})
    own_state = onboard({'role': 'manager', 'name': f'QA Solo {tag}', 'lang': 'ko', 'company': {'name': f'QA Solo Crew {tag}'}, 'building': {'name': f'QA Solo Bldg {tag}', 'levels': 2}})

    chrome_bin = os.environ.get('CHROME_BIN', '/workspace/tools/bin/chrome-headless-shell')
    args = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-dev-shm-usage']
    for vpn, vp in (('1440', {'width': 1440, 'height': 900}), ('390', {'width': 390, 'height': 844})):
        for theme in ('light', 'dark'):
            pref = f'{vpn}-{theme}'
            with sync_playwright() as p:
                b = p.chromium.launch(headless=True, executable_path=chrome_bin, args=args)
                ctx = b.new_context(viewport=vp, has_touch=(vpn == '390'), is_mobile=(vpn == '390'), reduced_motion='reduce')
                ctx.add_init_script(f"try {{ localStorage.setItem('nightops.theme.v2', '{theme}'); }} catch(e) {{}}")
                pg = ctx.new_page()
                pg.on('console', lambda m: results['errors'].append({'ctx': pref, 'text': m.text[:200]}) if m.type == 'error' else None)
                pg.on('pageerror', lambda e: results['errors'].append({'ctx': pref, 'text': str(e)[:200]}))
                pg.goto(BASE, wait_until='domcontentloaded')
                pg.wait_for_selector('[data-testid=landing]', timeout=30000)
                inject_state(pg, preset_state)
                pg.reload(wait_until='domcontentloaded')
                pg.wait_for_selector('[data-testid=app-shell]', timeout=25000)
                pg.wait_for_timeout(900)
                badge = pg.locator('[data-testid=trust-badge]:visible')
                btxt = badge.first.inner_text().strip() if badge.count() else ''
                check(f'{pref}: preset listed company shows 미인증 · Tasdiqlanmagan badge in workspace header', badge.count() == 1 and '미인증' in btxt and 'Tasdiqlanmagan' in btxt, btxt)
                data = pg.evaluate(SCAN_JS)
                fails = sorted(data['issues'], key=lambda i: i['ratio'])
                ov = data['overflow']
                results['scans'].append({'label': f'{pref} trust-badge', 'fail_count': len(fails), 'issues': fails[:8], 'overflow': ov})
                check(f'{pref}: trust-badge screen AA contrast + zero overflow', len(fails) == 0 and ov['sw'] <= ov['iw'] + 1, f'contrast={len(fails)} sw={ov["sw"]}')
                if vpn == '390' and theme == 'light':
                    pg.screenshot(path=os.path.join(OUT, 'nightops-v2-trust-badge-390.png'), full_page=False)
                ctx.close()
                # Own custom company → no badge
                ctx2 = b.new_context(viewport=vp, has_touch=(vpn == '390'), is_mobile=(vpn == '390'), reduced_motion='reduce')
                ctx2.add_init_script(f"try {{ localStorage.setItem('nightops.theme.v2', '{theme}'); }} catch(e) {{}}")
                pg2 = ctx2.new_page()
                pg2.goto(BASE, wait_until='domcontentloaded')
                pg2.wait_for_selector('[data-testid=landing]', timeout=30000)
                inject_state(pg2, own_state)
                pg2.reload(wait_until='domcontentloaded')
                pg2.wait_for_selector('[data-testid=app-shell]', timeout=25000)
                pg2.wait_for_timeout(700)
                check(f'{pref}: own custom company shows no trust badge', pg2.locator('[data-testid=trust-badge]:visible').count() == 0, pg2.locator('[data-testid=trust-badge]:visible').count())
                ctx2.close()
                b.close()

    passed = sum(1 for c in results['checks'] if c['ok'])
    results['summary'] = {'passed': passed, 'total': len(results['checks']), 'errors': len(results['errors'])}
    with open(os.path.join(os.path.dirname(__file__), '..', 'trust-badge-results.json'), 'w') as f:
        json.dump(results, f, ensure_ascii=False, indent=1)
    print('\nSUMMARY', json.dumps(results['summary']))
    sys.exit(0 if passed == len(results['checks']) and not results['errors'] else 1)


if __name__ == '__main__':
    main()
