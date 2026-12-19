#!/usr/bin/env python3
"""NightOps — @nightops_uz_bot live QA (#10587).

Simulates Telegram webhook updates for a throwaway demo worker session whose chat id is linked via D1:
  • /start, /menu, /help, reply-keyboard labels (🚗 Keyingi mashina, 🗺 B1–B5 Marshrut, 📊 Bugungi hisob,
    🔍 Mashina xotirasi, 🌐 Ilovani ochish) and /cars 4483 → all return 200
  • inline callbacks: skip:<id> → skipped, problem:<id> → issue (+ manager issue message), done:<id> → done
  • reply-keyboard ✅ Bajarildi completes the next queued job
  • setMyCommands (UZ + KO) confirmed from the Worker log
Writes qa-results-telegram.json.
"""
import json
import os
import random
import subprocess
import sys
import time
import urllib.error
import urllib.request

BASE = os.environ.get('NIGHTOPS_URL', 'https://nightops.useclasspilot.com')
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
ENV = dict(os.environ, PATH='/workspace/.toolchain/node22/bin:' + os.environ.get('PATH', ''))
results = {'checks': [], 'log_hits': []}


def check(name, cond, detail=''):
    results['checks'].append({'name': name, 'ok': bool(cond), 'detail': str(detail)[:300]})
    print(('PASS ' if cond else 'FAIL ') + name + (f' — {detail}' if detail else ''))
    return bool(cond)


def api(path, method='GET', body=None, token=None):
    h = {'User-Agent': UA, 'Origin': BASE, 'Referer': BASE + '/'}
    if token:
        h['x-np-token'] = token
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        h['content-type'] = 'application/json'
    req = urllib.request.Request(BASE + path, method=method, data=data, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            b = r.read()
            return r.status, json.loads(b.decode() or '{}')
    except urllib.error.HTTPError as e:
        b = e.read()
        try:
            return e.code, json.loads(b)
        except Exception:
            return e.code, b[:200]


def d1(sql):
    r = subprocess.run(['./node_modules/.bin/wrangler', 'd1', 'execute', 'nightops-db', '--remote', '--command', sql, '--json'],
                       cwd=ROOT, env=ENV, capture_output=True, text=True, timeout=90)
    if r.returncode != 0:
        print('D1 ERR rc=', r.returncode, (r.stderr or r.stdout)[-300:].replace('\n', ' '))
    return r.returncode


def main():
    st, A = api('/api/onboard', 'POST', {'role': 'worker', 'name': 'TG QA Worker', 'lang': 'uz', 'demo': True, 'company': {}, 'building': {}})
    sess = A['session']
    tok, sid = sess['token'], sess['id']
    jobs = sorted(A.get('jobs', []), key=lambda j: j.get('route_order') or 0)
    check('telegram: demo worker session + shift seeded', st == 200 and bool(A.get('shift')) and len(jobs) >= 4, f'{st} jobs={len(jobs)}')
    chat = 7000000000 + random.randint(1, 10 ** 7)
    check('telegram: link fake chat id to session (D1)', d1(f"UPDATE sessions SET telegram_chat_id = '{chat}' WHERE id = '{sid}'") == 0, chat)

    def webhook(update):
        req = urllib.request.Request(BASE + '/api/telegram/webhook', method='POST', data=json.dumps(update).encode(),
                                     headers={'content-type': 'application/json', 'User-Agent': UA})
        with urllib.request.urlopen(req, timeout=30) as r:
            body = json.loads(r.read().decode() or '{}')
            return r.status, body

    uid = [0]

    def msg(text, lang='uz'):
        uid[0] += 1
        return webhook({'update_id': uid[0], 'message': {'chat': {'id': chat}, 'from': {'id': chat, 'first_name': 'TGQA', 'language_code': lang}, 'text': text}})

    def cq(data):
        uid[0] += 1
        return webhook({'update_id': uid[0], 'callback_query': {'id': f'cb{uid[0]}', 'data': data, 'from': {'id': chat, 'language_code': 'uz'}, 'message': {'chat': {'id': chat}}}})

    tail_log = os.path.join(ROOT, 'tmp-report-check', 'tg-tail.log')
    os.makedirs(os.path.dirname(tail_log), exist_ok=True)
    tail = subprocess.Popen(['bash', '-c', f'export PATH=/workspace/.toolchain/node22/bin:$PATH; timeout 50 ./node_modules/.bin/wrangler tail --format pretty > {tail_log} 2>&1'], cwd=ROOT)
    time.sleep(4)

    for label, txt in [('/start', '/start'), ('/menu', '/menu'), ('🚗 Keyingi mashina', '🚗 Keyingi mashina'),
                       ('🗺 B1–B5 Marshrut', '🗺 B1–B5 Marshrut'), ('📊 Bugungi hisob', '📊 Bugungi hisob'),
                       ('🔍 Mashina xotirasi', '🔍 Mashina xotirasi'), ('/cars 4483', '/cars 4483'),
                       ('/help', '/help'), ('🌐 Ilovani ochish', '🌐 Ilovani ochish')]:
        st, body = msg(txt)
        check(f'telegram: {label} handled (200 ok)', st == 200 and body.get('ok') is True, st)
    # Korean reply keyboard button
    st, body = msg('🚗 다음 차량', lang='ko')
    check('telegram: Korean reply button (🚗 다음 차량) handled', st == 200, st)

    def job_status(jid):
        _, stt = api('/api/state', token=tok)
        for j in stt.get('jobs', []):
            if j['id'] == jid:
                return j['status']
        return None

    j1, j2, j3 = [j['id'] for j in jobs[:3]]
    st, _ = cq(f'skip:{j1}')
    time.sleep(0.4)
    check('telegram: inline Skip → job skipped', st == 200 and job_status(j1) == 'skipped', job_status(j1))
    st, _ = cq(f'problem:{j2}')
    time.sleep(0.4)
    check('telegram: inline Problem → job issue', st == 200 and job_status(j2) == 'issue', job_status(j2))
    stt = api('/api/state', token=tok)[1]
    issue_msgs = [m for m in stt.get('messages', []) if m.get('kind') == 'issue']
    check('telegram: Problem posts a manager-visible issue message', len(issue_msgs) >= 1 and 'Muammo (Telegram)' in issue_msgs[-1]['original_text'], issue_msgs[-1]['original_text'] if issue_msgs else '')
    st, _ = cq(f'done:{j3}')
    time.sleep(0.4)
    check('telegram: inline Done → job done', st == 200 and job_status(j3) == 'done', job_status(j3))
    for cb in ('route', 'stats', 'today'):
        st, _ = cq(cb)
        check(f'telegram: callback {cb} handled', st == 200, st)
    pre = api('/api/state', token=tok)[1]
    cur = next((j for j in pre.get('jobs', []) if j.get('status') in ('queued', 'in_progress')), None)
    st, _ = msg('✅ Bajarildi')
    time.sleep(0.6)
    post = api('/api/state', token=tok)[1]
    done_ids = [j['id'] for j in post.get('jobs', []) if j.get('status') == 'done']
    check('telegram: ReplyKeyboard ✅ Bajarildi completes the next queued job', st == 200 and cur is not None and cur['id'] in done_ids, f'done={len(done_ids)}')

    time.sleep(1.5)
    tail.terminate()
    time.sleep(0.4)
    log = open(tail_log).read() if os.path.exists(tail_log) else ''
    hits = [ln for ln in log.splitlines() if 'tg_setMyCommands' in ln]
    results['log_hits'] = hits[:4]
    # Authoritative check: ask the Worker to (re)register setMyCommands for UZ + KO and report Telegram's answer.
    st, sc = api('/api/telegram/sync-commands', 'POST', {}, token=tok)
    check('telegram: setMyCommands has all 8 commands (UZ + KO accepted by Telegram)', st == 200 and sc.get('ok') is True and sc.get('commands') == ['start', 'menu', 'next', 'route', 'stats', 'cars', 'done', 'help'], f'{st} {sc}')

    d1(f"UPDATE sessions SET telegram_chat_id = NULL WHERE id = '{sid}'")
    passed = sum(1 for c in results['checks'] if c['ok'])
    results['summary'] = {'passed': passed, 'total': len(results['checks'])}
    print(f'\nSUMMARY {passed}/{len(results["checks"])} checks passed')
    out = os.path.join(ROOT, 'qa-results-telegram.json')
    with open(out, 'w', encoding='utf-8') as f:
        json.dump(results, f, ensure_ascii=False, indent=2)
    sys.exit(0 if passed == len(results['checks']) else 1)


if __name__ == '__main__':
    main()
