import json, sys, time
from playwright.sync_api import sync_playwright

BASE = 'https://nightops.useclasspilot.com'
DL = '/workspace/downloads/'
d = json.load(open('/workspace/.tmp/np/qa_ui_v3014.json'))
results = []

def check(name, ok, detail=''):
    results.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:300]})
    print(('PASS ' if ok else 'FAIL ') + name + ((' — ' + str(detail)) if detail else ''))

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/workspace/tools/bin/chrome-headless-shell', args=['--no-sandbox'])
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True,
                              user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1')
    page = ctx.new_page()
    errors = []
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.goto(d['url'], wait_until='domcontentloaded')
    page.wait_for_selector('[data-testid=app-shell]', timeout=30000)
    page.wait_for_timeout(1200)
    check('tg_open signs in', page.locator('[data-testid=app-shell]').get_attribute('data-role') == 'worker')

    # 1) Empty Today → paste first batch of 2 cars
    page.click('[data-testid=today-paste]')
    page.wait_for_selector('[data-testid=dispatch-textarea]', timeout=8000)
    page.fill('[data-testid=dispatch-textarea]', '5층\n9609 A12\n1429 A12')
    page.wait_for_timeout(700)
    check('parse preview: 2 cars', page.locator('[data-testid=parsed-job]').count() == 2, page.locator('[data-testid=parsed-job]').count())
    page.click('[data-testid=dispatch-save]')
    page.wait_for_selector('[data-testid=today-hud]', timeout=15000)
    page.wait_for_timeout(900)
    prog = page.inner_text('[data-testid=today-progress]')
    check('first batch saved → 0 / 2', '2' in prog, prog)
    page.screenshot(path=DL + 'nightops-v3014-today-2cars-390.png')

    # 2) Complete both cars → "Bugungi topshiriq tugadi" card must include add-cars button
    page.click('[data-testid=today-done]'); page.wait_for_timeout(700)
    page.click('[data-testid=today-done]'); page.wait_for_timeout(900)
    check('complete card shown at 2/2', page.locator('[data-testid=today-complete-card]').count() == 1)
    check('complete card has + Mashina qo\'shish button', page.locator('[data-testid=today-add-cars-complete]').count() == 1)
    txt = page.inner_text('[data-testid=today-complete-card]')
    check('UZ copy says Bugungi topshiriq tugadi', 'Bugungi topshiriq tugadi' in txt, txt[:120].replace('\n', ' | '))
    page.screenshot(path=DL + 'nightops-v3014-complete-with-add-390.png')

    # 3) Append batch 2 via the complete-card button → 2 / 4 with done preserved
    page.click('[data-testid=today-add-cars-complete]')
    page.wait_for_selector('[data-testid=add-cars-sheet]', timeout=6000)
    page.wait_for_timeout(500)
    check('append sheet shows append hint', page.locator('[data-testid=append-mode-hint]').count() == 1)
    page.fill('[data-testid=dispatch-textarea]', '5층\n4735 B14\n2097 B19 기스주의, Wax 세차, 전체유리신경, 하단 신경, 휠 신경!!!!!!!!!!!!!!!')
    page.wait_for_timeout(700)
    page.click('[data-testid=dispatch-append]')
    page.wait_for_selector('[data-testid=today-hud]', timeout=15000)
    page.wait_for_timeout(1200)
    prog = page.inner_text('[data-testid=today-progress]')
    check('after append: 2 / 4', '2' in prog and '4' in prog, prog)
    left = page.inner_text('body')
    check('remaining shows 2 left', '2 ta qoldi' in left or 'Qolgan 2' in left, '')
    page.screenshot(path=DL + 'nightops-v3014-after-append-390.png')
    # open the 2097 car (!!!! / 세차 신경) in the editor → extra_care tag must be active
    rows = page.locator('[data-testid^=today-car-row-]')
    row2097 = None
    for i in range(rows.count()):
        if '2097' in rows.nth(i).inner_text(): row2097 = rows.nth(i); break
    check('today list shows the appended 2097 car', row2097 is not None)
    if row2097 is not None:
        row2097.click(); page.wait_for_selector('[data-testid=job-editor]', timeout=6000)
        check('extra_care (!!!!) tag active on 2097', page.locator('[data-testid=job-tag-extra_care]').get_attribute('aria-pressed') == 'true')
        for k in ['scratch_caution', 'wax', 'all_glass', 'lower_body', 'wheel']:
            check(f'tag {k} active on 2097', page.locator(f'[data-testid=job-tag-{k}]').get_attribute('aria-pressed') == 'true')
        page.screenshot(path=DL + 'nightops-v3014-job-editor-tags-390.png')
        page.keyboard.press('Escape'); page.wait_for_timeout(500)

    # 4) Full car editor from Today HUD → edit pillar + note → saved
    page.click('[data-testid=today-edit-car]')
    page.wait_for_selector('[data-testid=job-editor]', timeout=6000)
    page.fill('[data-testid=job-pillar]', 'C22')
    page.fill('[data-testid=job-note]', 'Lift yonida')
    page.click('[data-testid=job-tag-wax]')
    page.click('[data-testid=job-save]')
    page.wait_for_timeout(1200)
    body = page.inner_text('body')
    check('editor saved pillar C22', 'C22' in body, '')
    page.screenshot(path=DL + 'nightops-v3014-after-edit-390.png')

    # 5) Route tab: add button + selected job sheet has edit
    page.click('[data-testid=tab-route]'); page.wait_for_timeout(700)
    check('Route has + Mashina qo\'shish', page.locator('[data-testid=route-add-cars]').count() == 1)
    check('Route next card has edit', page.locator('[data-testid=route-next-edit]').count() == 1)
    page.click('[data-testid=route-view-list]'); page.wait_for_timeout(500)
    page.locator('[data-testid=route-list-item]').first.click()
    page.wait_for_selector('[data-testid=route-edit-job]', timeout=5000)
    check('Route list item sheet has edit', page.locator('[data-testid=route-edit-job]').count() == 1)
    page.screenshot(path=DL + 'nightops-v3014-route-edit-390.png')
    page.keyboard.press('Escape'); page.wait_for_timeout(400)

    # 6) Cars tab: today's shift cars list editable + add
    page.click('[data-testid=tab-cars]'); page.wait_for_timeout(700)
    check('Cars has today shift section', page.locator('[data-testid=cars-today-shift]').count() == 1)
    check('Cars today section lists 4 shift cars', page.locator('[data-testid^=cars-job-]').count() == 4, page.locator('[data-testid^=cars-job-]').count())
    check('Cars has add-today button', page.locator('[data-testid=cars-add-today]').count() == 1)
    page.screenshot(path=DL + 'nightops-v3014-cars-today-390.png')

    # 7) NightOps AI in the browser: paste a third batch → appended live (2/6)
    page.click('[data-testid=ai-fab]')
    page.wait_for_selector('[data-testid=ai-input]', timeout=6000)
    page.fill('[data-testid=ai-input]', '4층\n8801 A05\n8802 B06 스티커, 세차신경')
    page.click('[data-testid=ai-send]')
    page.wait_for_selector('[data-testid=ai-msg-assistant]', timeout=30000)
    page.wait_for_timeout(1200)
    ai_txt = page.locator('[data-testid=ai-msg-assistant]').last.inner_text()
    check('AI replied with added count', '2 ta mashina qo\'shildi' in ai_txt or 'qo\'shildi' in ai_txt, ai_txt[:160].replace('\n', ' | '))
    page.screenshot(path=DL + 'nightops-v3014-ai-added-390.png')
    page.click('[data-testid=ai-close]'); page.wait_for_timeout(600)
    page.click('[data-testid=tab-today]'); page.wait_for_timeout(900)
    prog = page.inner_text('[data-testid=today-progress]')
    check('after AI batch: 2 / 6', '2' in prog and '6' in prog, prog)
    page.screenshot(path=DL + 'nightops-v3014-today-after-ai-390.png')

    real_errors = [e for e in errors if 'favicon' not in e.lower() and 'cloudflareinsights' not in e.lower()]
    check('no console errors', len(real_errors) == 0, real_errors[:3])
    browser.close()

failed = [r for r in results if not r['ok']]
print(f'\n{len(results) - len(failed)}/{len(results)} PASS')
json.dump({'results': results, 'failed': len(failed)}, open('/workspace/.tmp/np/qa_v3014_ui.json', 'w'))
sys.exit(1 if failed else 0)
