#!/usr/bin/env python3
"""NightOps strict multi-tenant isolation + PIPA + drip-feed tail live test.

Creates independent Tenant A and Tenant B (distinct companies and buildings) against the
deployed Worker and asserts that B can never read or mutate A's team, shift, jobs, vehicles,
messages or photos through any API route.

    python3 scripts/test_tenant_isolation.py [--url https://nightops.useclasspilot.com]
"""
import argparse
import json
import os
import random
import string
import sys
import time
import urllib.error
import urllib.request
import uuid

RESULTS = []


def check(name, cond, detail=''):
    RESULTS.append({'name': name, 'ok': bool(cond), 'detail': str(detail)[:400]})
    print(('PASS ' if cond else 'FAIL ') + name + (f' — {detail}' if detail else ''))
    return bool(cond)


def req(base, path, token=None, method='GET', body=None, raw=None, content_type=None):
    data = None
    headers = {'User-Agent': 'NightOps-TenantIsolation-Test'}
    if token:
        headers['x-np-token'] = token
    if body is not None:
        data = json.dumps(body).encode()
        headers['content-type'] = 'application/json'
    elif raw is not None:
        data = raw
        if content_type:
            headers['content-type'] = content_type
    r = urllib.request.Request(base + path, method=method, data=data, headers=headers)
    try:
        with urllib.request.urlopen(r, timeout=25) as resp:
            text = resp.read().decode()
            try:
                return resp.status, json.loads(text) if text else {}
            except json.JSONDecodeError:
                return resp.status, text
    except urllib.error.HTTPError as e:
        text = e.read().decode()
        try:
            return e.code, json.loads(text) if text else {}
        except json.JSONDecodeError:
            return e.code, text


def rnd(n=6):
    return ''.join(random.choices(string.ascii_uppercase + string.digits, k=n))


def sync(base, token, ops):
    return req(base, '/api/sync', token, 'POST', {'ops': ops})


def parse_dispatch_like(base, token, company_id, building_slug, shift_id, raw_text, building):
    """Let the server parse a pasted message through /api/shifts/:id/merge (manager path)."""
    return req(base, f'/api/shifts/{shift_id}/merge', token, 'POST', {'text': raw_text})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', default=os.environ.get('NIGHTOPS_URL', 'https://nightops.useclasspilot.com'))
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'tenant-isolation-results.json'))
    args = ap.parse_args()
    base = args.url.rstrip('/')
    tag = rnd(6)
    now = int(time.time() * 1000)

    print(f'\n=== NightOps tenant isolation test against {base} (run {tag}) ===')

    # ── Create Tenant A (preset listed company → unverified trust badge) ─────────
    stA, A = req(base, '/api/onboard', method='POST', body={
        'role': 'manager', 'name': f'QA Manager A {tag}', 'lang': 'ko',
        'company': {'presetKey': 'yujin'},
        'building': {'name': f'QA Tower A {tag}', 'levels': 2},
    })
    check('Tenant A onboard created', stA == 200 and 'session' in A, f'HTTP {stA}')
    tokenA = A['session']['token']; sessionA = A['session']['id']
    companyA = A['company']['id']; slugA = A['session']['building_slug']; bldgA = A['building']['name']

    stB, B = req(base, '/api/onboard', method='POST', body={
        'role': 'manager', 'name': f'QA Manager B {tag}', 'lang': 'uz',
        'company': {'name': f'QA Crew B {tag}'},
        'building': {'name': f'QA Tower B {tag}', 'levels': 2},
    })
    check('Tenant B onboard created', stB == 200 and 'session' in B, f'HTTP {stB}')
    tokenB = B['session']['token']; sessionB = B['session']['id']
    companyB = B['company']['id']; slugB = B['session']['building_slug']; bldgB = B['building']['name']
    check('Tenant A and Tenant B have distinct companies and buildings', companyA != companyB and slugA != slugB, f'{slugA} vs {slugB}')

    # ── Trust badge data (§5) ────────────────────────────────────────────────────
    check('Preset listed company is flagged unverified (미인증 · Tasdiqlanmagan)', A['company'].get('is_preset') is True and A['company'].get('trust') == 'unverified' and A['session'].get('company_unverified') is True, A.get('company'))
    check('Own custom company is not flagged unverified', B['company'].get('is_preset') is False and B['company'].get('trust') == 'own' and not B['session'].get('company_unverified'), B.get('company'))

    # ── Tenant A writes: shift + job (full plate → last-4, PIPA), vehicle (full plate), message ──
    shiftA = f'sh_qaA_{tag}'; jobA = f'jb_qaA_{tag}'; vehA = f'vh_qaA_{tag}'
    st, r = sync(base, tokenA, [{
        'client_uuid': str(uuid.uuid4()), 'entity': 'shift_save', 'op': 'insert',
        'payload': {
            'shift': {
                'id': shiftA, 'company_id': companyA, 'building_id': slugA, 'date': '2026-12-20',
                'starts_at': now, 'ends_at': now + 6 * 3600 * 1000, 'status': 'dispatched',
                'raw_dispatch_text': '2층 B19 58로 7000 Wax 세차 · A-private-note-' + tag,
                'floor_order': ['B2', 'B1'],
            },
            'jobs': [{
                'id': jobA, 'shift_id': shiftA, 'company_id': companyA, 'building_id': slugA,
                'floor_code': 'B2', 'pillar_code': 'A04', 'plate': '58로 7000', 'plate_key': '587000',
                'model_text': 'QM5', 'tags': ['wax'], 'note_original': None, 'route_order': 1,
                'status': 'queued', 'source': 'manual', 'raw_line': '2층 B19 58로 7000 Wax 세차',
            }],
        },
    }])
    check('Tenant A shift + job saved via /api/sync', st == 200 and r.get('processed') == 1, f'HTTP {st} {r}')

    st, _ = sync(base, tokenA, [{
        'client_uuid': str(uuid.uuid4()), 'entity': 'vehicle_save', 'op': 'insert',
        'payload': {'vehicle': {'id': vehA, 'plate_key': '587000', 'plate_display': '58로 7000', 'model': 'QA A Car', 'color': '검은색', 'notes': 'A-private-vehicle-note-' + tag, 'scratch_notes': []}},
    }])
    check('Tenant A vehicle saved (full plate sent)', st == 200)

    msgA_text = f'A-private-message-{tag} 2층 A04'
    st, msgA = req(base, '/api/messages', tokenA, 'POST', {'text': msgA_text, 'shift_id': shiftA})
    check('Tenant A manager message posted', st == 200 and bool(msgA.get('message')), f'HTTP {st}')

    # ── Tenant B writes its own shift + job + vehicle + message ──────────────────
    shiftB = f'sh_qaB_{tag}'; jobB = f'jb_qaB_{tag}'; vehB = f'vh_qaB_{tag}'
    st, _ = sync(base, tokenB, [{
        'client_uuid': str(uuid.uuid4()), 'entity': 'shift_save', 'op': 'insert',
        'payload': {
            'shift': {'id': shiftB, 'company_id': companyB, 'building_id': slugB, 'date': '2026-12-20', 'starts_at': now, 'ends_at': now + 6 * 3600 * 1000, 'status': 'dispatched', 'raw_dispatch_text': '2층 A01 1111', 'floor_order': ['B2', 'B1']},
            'jobs': [{'id': jobB, 'shift_id': shiftB, 'company_id': companyB, 'building_id': slugB, 'floor_code': 'B2', 'pillar_code': 'A01', 'plate': '1111', 'plate_key': '1111', 'tags': [], 'route_order': 1, 'status': 'queued', 'source': 'manual'}],
        },
    }])
    check('Tenant B shift + job saved via /api/sync', st == 200)
    st, _ = sync(base, tokenB, [{
        'client_uuid': str(uuid.uuid4()), 'entity': 'vehicle_save', 'op': 'insert',
        'payload': {'vehicle': {'id': vehB, 'plate_key': '1111', 'plate_display': '1111', 'model': 'QA B Car', 'color': '흰색', 'notes': 'B-private-vehicle-note-' + tag}},
    }])
    msgB_text = f'B-private-message-{tag}'
    st, _ = req(base, '/api/messages', tokenB, 'POST', {'text': msgB_text, 'shift_id': shiftB})
    check('Tenant B own message posted', st == 200)

    # ── PIPA checks on Tenant A's stored data ────────────────────────────────────
    st, stateA = req(base, '/api/state', tokenA)
    jobA_state = next((j for j in stateA.get('jobs', []) if j['id'] == jobA), None)
    check('PIPA: full plate in job truncated to last-4 on storage', bool(jobA_state) and jobA_state.get('plate') == '7000' and jobA_state.get('plate_key') == '7000', jobA_state and (jobA_state.get('plate'), jobA_state.get('plate_key')))
    check('PIPA: job raw_line keeps no full plate', bool(jobA_state) and '58로' not in (jobA_state.get('raw_line') or ''), jobA_state and jobA_state.get('raw_line'))
    shiftA_state = stateA.get('shift') or {}
    check('PIPA: shift raw_dispatch_text redacts full plate to last-4', '58로 7000' not in (shiftA_state.get('raw_dispatch_text') or '') and '7000' in (shiftA_state.get('raw_dispatch_text') or ''), (shiftA_state.get('raw_dispatch_text') or '')[:80])
    vehA_state = next((v for v in stateA.get('vehicles', []) if v['id'] == vehA), None)
    check('PIPA: vehicle stored as last-4 only', bool(vehA_state) and vehA_state.get('plate_key') == '7000' and vehA_state.get('plate_display') == '7000', vehA_state and (vehA_state.get('plate_key'), vehA_state.get('plate_display')))

    # ── Cross-tenant READ probes as Tenant B ─────────────────────────────────────
    st, stateB = req(base, '/api/state', tokenB)
    b_jobs = stateB.get('jobs', []); b_veh = stateB.get('vehicles', []); b_msgs = stateB.get('messages', []); b_members = stateB.get('sessions', [])
    blobB = json.dumps(stateB, ensure_ascii=False)
    check('B /api/state contains only Tenant B company/building', stateB['company']['id'] == companyB and stateB['building']['slug'] == slugB and stateB['session']['company_id'] == companyB, f"{stateB['building']['slug']}")
    check('B /api/state leaks no Tenant A jobs', not any(j['id'] == jobA for j in b_jobs) and jobA not in blobB and 'A-private-note' not in blobB, f'B jobs={len(b_jobs)}')
    check('B /api/state leaks no Tenant A vehicles', not any(v['id'] == vehA for v in b_veh) and 'A-private-vehicle-note' not in blobB, f'B vehicles={len(b_veh)}')
    check('B /api/state leaks no Tenant A messages', not any(m['id'] == msgA.get('message', {}).get('id') for m in b_msgs) and msgA_text not in blobB, f'B msgs={len(b_msgs)}')
    check('B /api/state leaks no Tenant A building or company name', bldgA not in blobB and slugA not in blobB and companyA not in blobB, '')

    st, liveB = req(base, '/api/live', tokenB)
    liveBlob = json.dumps(liveB, ensure_ascii=False)
    check('B /api/live leaks no Tenant A jobs/messages/workers', st == 200 and jobA not in liveBlob and msgA_text not in liveBlob and 'QA Manager A' not in liveBlob and 'A-private' not in liveBlob, f'HTTP {st}')
    check('B /api/live shows no Tenant A team members (only B)', all(w.get('name') != f'QA Manager A {tag}' for w in liveB.get('workers', [])), [w.get('name') for w in liveB.get('workers', [])])

    st, teamB = req(base, '/api/team', tokenB)
    teamBlob = json.dumps(teamB, ensure_ascii=False)
    check('B /api/team lists only Tenant B members', st == 200 and len(teamB.get('members', [])) == 1 and f'QA Manager A {tag}' not in teamBlob and 'QA Manager B' in teamBlob, [m.get('name') for m in teamB.get('members', [])])

    st, mB = req(base, f'/api/messages?shift_id={shiftA}', tokenB)
    check('B GET /api/messages?shift_id=<Tenant A shift> → 404', st == 404, f'HTTP {st} {str(mB)[:80]}')
    st, mB_default = req(base, '/api/messages', tokenB)
    check('B GET /api/messages default returns only B messages', st == 200 and all(msgA_text not in json.dumps(mm, ensure_ascii=False) for mm in mB_default.get('messages', [])), f'{len(mB_default.get("messages", []))} msgs')

    # ── Cross-tenant WRITE probes as Tenant B ────────────────────────────────────
    st, r1 = req(base, '/api/messages', tokenB, 'POST', {'text': 'B probe into A shift', 'shift_id': shiftA})
    check('B POST /api/messages into Tenant A shift → 404', st == 404, f'HTTP {st}')
    st, r2 = req(base, '/api/messages', tokenB, 'POST', {'text': 'B probe to A session', 'to_session_id': sessionA})
    check('B POST /api/messages to Tenant A session → 404', st == 404, f'HTTP {st}')
    st, r3 = req(base, '/api/messages', tokenB, 'POST', {'text': 'B probe on A job', 'job_id': jobA})
    check('B POST /api/messages on Tenant A job → 404', st == 404, f'HTTP {st}')
    st, r4 = req(base, f'/api/shifts/{shiftA}/merge', tokenB, 'POST', {'text': '2층 A02 1234'})
    check('B POST /api/shifts/<A shift>/merge → 404', st == 404, f'HTTP {st}')
    st, r5 = req(base, f'/api/jobs/{jobA}/reply', tokenB, 'POST', {'reply': 'hacked reply'})
    check('B POST /api/jobs/<A job>/reply → 404', st == 404, f'HTTP {st}')
    st, r6 = req(base, '/api/session/building', tokenB, 'POST', {'building_id': slugA})
    check('B POST /api/session/building into Tenant A building → 404', st == 404, f'HTTP {st}')

    # shift close: 200 no-op must not flip A's shift
    st, r7 = req(base, '/api/shift/close', tokenB, 'POST', {'shift_id': shiftA})
    check('B POST /api/shift/close on A shift is a no-op', st in (200, 404), f'HTTP {st}')

    # sync attacks: job_event / shift_save / vehicle_note / message targeted at Tenant A ids
    sync(base, tokenB, [
        {'client_uuid': str(uuid.uuid4()), 'entity': 'job_event', 'op': 'update', 'payload': {'job_id': jobA, 'patch': {'status': 'done', 'manager_reply': 'hacked'}}},
        {'client_uuid': str(uuid.uuid4()), 'entity': 'shift_save', 'op': 'update', 'payload': {'shift': {'id': shiftA, 'status': 'closed', 'raw_dispatch_text': 'hacked'}, 'jobs': []}},
        {'client_uuid': str(uuid.uuid4()), 'entity': 'vehicle_note', 'op': 'insert', 'payload': {'vehicle_id': vehA, 'kind': 'note', 'text': 'hacked vehicle note'}},
        {'client_uuid': str(uuid.uuid4()), 'entity': 'message', 'op': 'insert', 'payload': {'shift_id': shiftA, 'job_id': jobA, 'original_text': 'hacked sync message', 'to_session_id': sessionA}},
    ])

    # photo upload against Tenant A job as Tenant B
    boundary = '----nightopsqa' + rnd(8)
    body = (
        f'--{boundary}\r\nContent-Disposition: form-data; name="job_id"\r\n\r\n{jobA}\r\n'
        f'--{boundary}\r\nContent-Disposition: form-data; name="kind"\r\n\r\nbefore\r\n'
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="x.jpg"\r\nContent-Type: image/jpeg\r\n\r\n'
    ).encode() + b'\xff\xd8\xff\xe0test' + f'\r\n--{boundary}--\r\n'.encode()
    st, r8 = req(base, '/api/photos', tokenB, 'POST', raw=body, content_type=f'multipart/form-data; boundary={boundary}')
    check('B POST /api/photos on Tenant A job → 404', st == 404, f'HTTP {st}')

    # onboarding into Tenant A's custom building slug must be refused
    stC, C = req(base, '/api/onboard', method='POST', body={
        'role': 'worker', 'name': 'QA Intruder C', 'lang': 'uz',
        'company': {'name': f'QA Crew C {tag}'}, 'building': {'slug': slugA},
    })
    check('Onboarding into another tenant\'s custom building slug is refused', stC == 404 or (C.get('session', {}).get('building_slug') != slugA), f'HTTP {stC}')

    # ── Verify Tenant A data is intact after every attack ────────────────────────
    st, stateA2 = req(base, '/api/state', tokenA)
    jA2 = next((j for j in stateA2.get('jobs', []) if j['id'] == jobA), None)
    check('Tenant A job untouched by B sync/job_event attempts', bool(jA2) and jA2.get('status') == 'queued' and jA2.get('manager_reply') is None, jA2 and (jA2.get('status'), jA2.get('manager_reply')))
    check('Tenant A shift untouched by B close/sync attempts', (stateA2.get('shift') or {}).get('status') == 'dispatched' and 'hacked' not in ((stateA2.get('shift') or {}).get('raw_dispatch_text') or ''), (stateA2.get('shift') or {}).get('status'))
    vA2 = next((v for v in stateA2.get('vehicles', []) if v['id'] == vehA), None)
    check('Tenant A vehicle untouched by B vehicle_note', bool(vA2) and vA2.get('notes') == 'A-private-vehicle-note-' + tag, vA2 and vA2.get('notes'))
    a_msgs = stateA2.get('messages', [])
    check('Tenant A messages contain only A\'s own message', [m.get('original_text') for m in a_msgs] == [msgA_text], [m.get('original_text') for m in a_msgs])
    check('Tenant A state still has exactly its own job/vehicle/building', stateA2['building']['slug'] == slugA and len(stateA2.get('vehicles', [])) == 1 and len(stateA2.get('jobs', [])) == 1, f"vehicles={len(stateA2.get('vehicles', []))} jobs={len(stateA2.get('jobs', []))}")

    # ── Drip-feed 복귀 / Qaytish tail (§7.1) on Tenant B's own shift ─────────────
    # Mark B's only B2 car done, then merge a new car dropped on the finished B2 floor.
    sync(base, tokenB, [{'client_uuid': str(uuid.uuid4()), 'entity': 'job_event', 'op': 'update', 'payload': {'job_id': jobB, 'patch': {'status': 'done', 'done_at': now}}}])
    st, merged = req(base, f'/api/shifts/{shiftB}/merge', tokenB, 'POST', {'text': '2층 A02 9876 기스주의'})
    tail_job = next((j for j in merged.get('jobs', []) if j.get('plate') == '9876'), None)
    check('Drip-feed merge adds the new car on finished floor B2', st == 200 and merged.get('added_count') == 1 and bool(tail_job), f"HTTP {st} added={merged.get('added_count')} tail={merged.get('tail_count')}")
    check('Drip-feed merge flags it as 복귀 · Qaytish tail (tail_count=1, route_section set)', merged.get('tail_count') == 1 and tail_job is not None and tail_job.get('route_section') == '복귀 · Qaytish', tail_job and tail_job.get('route_section'))
    done_job = next((j for j in merged.get('jobs', []) if j['id'] == jobB), None)
    check('Completed car keeps its route_order (untouched)', bool(done_job) and done_job.get('status') == 'done' and done_job.get('route_order') == 1, done_job and (done_job.get('status'), done_job.get('route_order')))

    # ── Per-worker isolation inside one team (invite join → Worker A / Worker B) ──
    stC, C = req(base, '/api/onboard', method='POST', body={
        'role': 'manager', 'name': f'QA Manager C {tag}', 'lang': 'ko',
        'company': {'name': f'QA Crew C {tag}'}, 'building': {'name': f'QA Tower C {tag}', 'levels': 2},
    })
    check('Tenant C (team) onboard created', stC == 200 and 'session' in C, f'HTTP {stC}')
    tokenC = C['session']['token']; companyC = C['company']['id']; slugC = C['session']['building_slug']
    invite = C['session'].get('invite_code')
    check('Manager team invite code (XXX-XXX) is present in state', bool(invite) and len(invite) == 7 and invite[3] == '-', invite)

    shiftC = f'sh_qaC_{tag}'
    st, _ = sync(base, tokenC, [{
        'client_uuid': str(uuid.uuid4()), 'entity': 'shift_save', 'op': 'insert',
        'payload': {'shift': {'id': shiftC, 'company_id': companyC, 'building_id': slugC, 'date': '2026-12-20', 'starts_at': now, 'ends_at': now + 6 * 3600 * 1000, 'status': 'dispatched', 'raw_dispatch_text': '', 'floor_order': ['B2', 'B1']}, 'jobs': []},
    }])
    check('Tenant C shift created empty', st == 200)

    stWA, WA = req(base, '/api/join', method='POST', body={'code': invite, 'name': f'QA Worker A {tag}', 'lang': 'uz'})
    check('Invite code joins Worker A to the exact (company, building) workspace', stWA == 200 and WA['session']['company_id'] == companyC and WA['session']['building_slug'] == slugC and WA['session']['role'] == 'worker', f"HTTP {stWA} {WA.get('session', {}).get('building_slug')}")
    stWB, WB = req(base, '/api/join', method='POST', body={'code': invite, 'name': f'QA Worker B {tag}', 'lang': 'uz'})
    check('Invite code joins Worker B to the same workspace (distinct session)', stWB == 200 and WB['session']['company_id'] == companyC and WB['session']['building_slug'] == slugC and WB['session']['id'] != WA['session']['id'], f"HTTP {stWB}")
    tokenWA = WA['session']['token']; sidWA = WA['session']['id']
    tokenWB = WB['session']['token']; sidWB = WB['session']['id']

    # Broadcast (team) message + direct message to Worker A
    broadcast_text = f'BROADCAST-all-{tag}'
    direct_text = f'DIRECT-WA-only-{tag}'
    st, _ = req(base, '/api/messages', tokenC, 'POST', {'text': broadcast_text, 'shift_id': shiftC})
    check('Manager broadcast message posted', st == 200)
    st, _ = req(base, '/api/messages', tokenC, 'POST', {'text': direct_text, 'shift_id': shiftC, 'to_session_id': sidWA})
    check('Manager direct message to Worker A posted', st == 200)

    # Direct orders: one job assigned to Worker A, one to Worker B, one unassigned (team pool)
    st, mA = req(base, f'/api/shifts/{shiftC}/merge', tokenC, 'POST', {'text': '2층 A03 5555', 'worker_session_id': sidWA})
    check('Manager merge assigns a car to Worker A (assigned_session_id)', st == 200 and mA.get('added_count') == 1 and mA['added'][0].get('assigned_worker_id') == sidWA and mA['added'][0].get('assigned_session_id') == sidWA, mA.get('added', [{}])[0].get('assigned_worker_id'))
    st, mB2 = req(base, f'/api/shifts/{shiftC}/merge', tokenC, 'POST', {'text': '1층 B04 6666', 'worker_session_id': sidWB})
    check('Manager merge assigns a car to Worker B', st == 200 and mB2.get('added_count') == 1 and mB2['added'][0].get('assigned_worker_id') == sidWB, mB2.get('added', [{}])[0].get('assigned_worker_id'))
    st, mU = req(base, f'/api/shifts/{shiftC}/merge', tokenC, 'POST', {'text': '1층 C05 7777'})
    check('Manager merge without worker leaves a car unassigned (team pool)', st == 200 and mU.get('added_count') == 1 and mU['added'][0].get('assigned_worker_id') in (None, ''), mU.get('added', [{}])[0].get('assigned_worker_id'))

    jobWA = mA['added'][0]['id']; jobWB = mB2['added'][0]['id']; jobU = mU['added'][0]['id']
    st, stateWA = req(base, '/api/state', tokenWA)
    st, stateWB = req(base, '/api/state', tokenWB)
    st, stateC = req(base, '/api/state', tokenC)
    wa_job_ids = {j['id'] for j in stateWA.get('jobs', [])}
    wb_job_ids = {j['id'] for j in stateWB.get('jobs', [])}
    mgr_job_ids = {j['id'] for j in stateC.get('jobs', [])}
    check('Worker A /api/state sees own job + unassigned pool, not Worker B\'s job', jobWA in wa_job_ids and jobU in wa_job_ids and jobWB not in wa_job_ids, f'A jobs={len(wa_job_ids)}')
    check('Worker B /api/state sees own job + unassigned pool, not Worker A\'s job', jobWB in wb_job_ids and jobU in wb_job_ids and jobWA not in wb_job_ids, f'B jobs={len(wb_job_ids)}')
    check('Manager /api/state sees all jobs (both workers + pool)', {jobWA, jobWB, jobU}.issubset(mgr_job_ids), f'manager jobs={len(mgr_job_ids)}')

    # Messages: broadcast visible to both; direct to Worker A never appears for Worker B
    wa_texts = [m.get('original_text') for m in stateWA.get('messages', [])]
    wb_texts = [m.get('original_text') for m in stateWB.get('messages', [])]
    check('Broadcast message reaches both Worker A and Worker B HUD inbox', broadcast_text in wa_texts and broadcast_text in wb_texts, f'A={len(wa_texts)} B={len(wb_texts)}')
    check('Direct message to Worker A appears in Worker A /api/state messages', direct_text in wa_texts, wa_texts)
    check('Direct message to Worker A is NOT mixed into Worker B /api/state messages', direct_text not in wb_texts and direct_text not in json.dumps(stateWB, ensure_ascii=False), wb_texts)
    st, msgsWB = req(base, '/api/messages', tokenWB)
    check('Direct message to Worker A is NOT in Worker B /api/messages', st == 200 and all(direct_text not in json.dumps(mm, ensure_ascii=False) for mm in msgsWB.get('messages', [])), f"{len(msgsWB.get('messages', []))} msgs")
    st, msgsWA = req(base, '/api/messages', tokenWA)
    check('Worker A /api/messages includes direct + broadcast', st == 200 and direct_text in json.dumps(msgsWA, ensure_ascii=False) and broadcast_text in json.dumps(msgsWA, ensure_ascii=False), '')

    # Worker reply is visible to itself + manager, not to the other worker
    wa_reply = f'WA-own-reply-{tag}'
    st, _ = req(base, '/api/messages', tokenWA, 'POST', {'text': wa_reply, 'shift_id': shiftC})
    st, stateWA2 = req(base, '/api/state', tokenWA)
    st, stateWB2 = req(base, '/api/state', tokenWB)
    st, stateC2 = req(base, '/api/state', tokenC)
    check('Worker A own reply visible to Worker A', wa_reply in [m.get('original_text') for m in stateWA2.get('messages', [])], '')
    check('Worker A own reply NOT visible to Worker B', wa_reply not in json.dumps(stateWB2, ensure_ascii=False), '')
    check('Worker A own reply visible to manager', wa_reply in [m.get('original_text') for m in stateC2.get('messages', [])], '')

    # Worker B cannot mutate Worker A's assigned job; /api/live for a worker only lists self
    sync(base, tokenWB, [{'client_uuid': str(uuid.uuid4()), 'entity': 'job_event', 'op': 'update', 'payload': {'job_id': jobWA, 'patch': {'status': 'done', 'manager_reply': 'B was here'}}}])
    st, stateC3 = req(base, '/api/state', tokenC)
    jWA_mgr = next((j for j in stateC3.get('jobs', []) if j['id'] == jobWA), None)
    check('Worker B cannot mark Worker A\'s job done via sync', bool(jWA_mgr) and jWA_mgr.get('status') == 'queued' and jWA_mgr.get('manager_reply') is None, jWA_mgr and (jWA_mgr.get('status'), jWA_mgr.get('manager_reply')))
    st, liveWA = req(base, '/api/live', tokenWA)
    st, liveWB = req(base, '/api/live', tokenWB)
    check('Worker /api/live jobs are own + unassigned only', jobWB not in {j['id'] for j in liveWA.get('jobs', [])} and jobWA not in {j['id'] for j in liveWB.get('jobs', [])}, f"liveA={len(liveWA.get('jobs', []))} liveB={len(liveWB.get('jobs', []))}")
    check('Worker /api/live workers list shows only self', [w.get('session_id') for w in liveWA.get('workers', [])] == [sidWA] and [w.get('session_id') for w in liveWB.get('workers', [])] == [sidWB], f"A={[w.get('name') for w in liveWA.get('workers', [])]} B={[w.get('name') for w in liveWB.get('workers', [])]}")
    check('Worker A state contains no Tenant A/B private data', 'A-private' not in json.dumps(stateWA2, ensure_ascii=False) and msgB_text not in json.dumps(stateWA2, ensure_ascii=False), '')

    # ── Final ────────────────────────────────────────────────────────────────────
    passed = sum(1 for r in RESULTS if r['ok'])
    out = {'url': base, 'run': tag, 'passed': passed, 'total': len(RESULTS), 'results': RESULTS}
    with open(args.out, 'w') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(f'\nSUMMARY {passed}/{len(RESULTS)} checks passed')
    sys.exit(0 if passed == len(RESULTS) else 1)


if __name__ == '__main__':
    main()
