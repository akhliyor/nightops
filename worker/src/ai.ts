// NightOps AI — floating assistant grounded 100% in the caller's strictly tenant-isolated D1 data
// (current shift, jobs, Car Memory, messages + 30-day weekly-rotation history).

export interface AiJob {
  id: string; floor_code: string; pillar_code: string; plate: string | null; model: string | null;
  tags: string[]; status: string; worker_name: string | null; route_order: number;
  started_at: number | null; done_at: number | null; duration_sec: number | null;
  route_section?: string | null;
}

export interface AiContext {
  role: 'worker' | 'manager';
  name: string;
  company: string;
  building: string;
  today: string;
  now: number;
  shift: { id: string; date: string; status: string; starts_at: number } | null;
  jobs: AiJob[];
  current_job: AiJob | null;
  vehicles: Array<{ plate_key: string; model: string; color: string; size_class?: string | null; notes: string; scratch_notes: string[]; last_floor_code?: string | null; last_pillar_code?: string | null; seen_count: number }>;
  messages: Array<{ from_role: string; from_name: string; text: string; uz?: string; created_at: number }>;
  team: Array<{ session_id: string; name: string; role: string; done: number; total: number; issues: number; cant_find: number; skipped: number; avg_sec: number | null; current: string | null; online: boolean }> | null;
  history30: {
    days: Array<{ date: string; total: number; done: number; avg_sec: number | null; workers: Record<string, { done: number; avg_sec: number | null; issues: number }> }>;
    worker_totals: Array<{ name: string; nights: number; cars: number; avg_sec: number | null; issues: number }>;
    rotation: Array<{ plate_key: string; model: string; dates_seen: string[]; last_floor: string; last_pillar: string; times_seen: number; weekly_repeat: boolean }>;
  };
  history_summary: string;
  holidays_note?: string | null;
}

export interface AiAction {
  type: 'reroute';
  floor: string;
  pillar: string;
}

export interface AiResult {
  reply: string;
  action: AiAction | null;
  model: string;
  fallback?: boolean;
}

const fmtMin = (sec: number | null | undefined): string => (sec && sec > 0 ? (sec / 60).toFixed(1) : '—');
const hhmm = (ts: number | null) => (ts ? new Date(ts + 9 * 3600_000).toISOString().slice(11, 16) : '—');

function detectRerouteRequest(message: string): { floor: string; pillar: string } | null {
  const m = message.trim();
  if (!m) return null;
  const intent = /reroute|re-?optimi[sz]e|re-?order|re-?sort|restart|from\s+(pillar|floor)|qayta\s+tartib|qayta\s+hisobla|dan\s+boshlab|boshlab\s+qayta|재정렬|다시\s*정렬|부터\s*(다시|재)|동선\s*(다시|변경)/i.test(m);
  if (!intent) return null;
  let floor = '';
  const fm = m.match(/\b(B[1-7])\b/i);
  if (fm) floor = fm[1].toUpperCase();
  else {
    const kor = m.match(/(?:지하\s*)?([1-7])\s*(?:층|f\b)/i) || m.match(/\b([1-7])\s*층/);
    if (kor) floor = `B${kor[1]}`;
  }
  const pm = m.match(/\b([A-Fa-f])\s?-?(\d{1,2})\b/);
  const pillar = pm ? `${pm[1].toUpperCase()}${String(pm[2]).padStart(2, '0')}` : '';
  if (floor && pillar) return { floor, pillar };
  return null;
}

function vehicleFor(ctx: AiContext, plateOrKey: string | null | undefined) {
  const key = String(plateOrKey || '').replace(/[^0-9]/g, '').slice(-4);
  if (!key) return null;
  return ctx.vehicles.find((v) => v.plate_key === key) || null;
}

function nextJob(ctx: AiContext): AiJob | null {
  return ctx.current_job
    || ctx.jobs.filter((j) => j.route_order && j.status === 'queued').sort((a, b) => a.route_order - b.route_order)[0]
    || null;
}

function rerouteReply(floor: string, pillar: string, lang: string): string {
  if (lang === 'ko') return `${floor} · ${pillar} 기둥부터 남은 동선을 다시 정렬했습니다. 완료한 차량은 그대로 두고, 대기 중인 차량만 새 순서로 안내합니다.`;
  return `${floor} · ${pillar} ustunidan qolgan marshrut qayta tartiblandi. Bajarilgan mashinalarga tegilmadi — faqat navbatdagi mashinalar yangi tartibda.`;
}

/** Deterministic, context-grounded fallback when Workers AI is unavailable or returns garbage. */
export function localAiReply(ctx: AiContext, message: string, lang: string): AiResult {
  const q = message.trim();
  const lower = q.toLowerCase();
  const rr = detectRerouteRequest(q);
  if (rr && ctx.jobs.some((j) => j.status === 'queued' || j.status === 'in_progress')) {
    return { reply: rerouteReply(rr.floor, rr.pillar, lang), action: { type: 'reroute', floor: rr.floor, pillar: rr.pillar }, model: 'nightops-rules', fallback: true };
  }
  const done = ctx.jobs.filter((j) => j.status === 'done').length;
  const total = ctx.jobs.length;
  const remaining = ctx.jobs.filter((j) => ['queued', 'in_progress', 'cant_find'].includes(j.status)).length;
  const durs = ctx.jobs.filter((j) => j.status === 'done').map((j) => j.duration_sec || 0).filter((d) => d > 0);
  const avg = durs.length ? Math.round(durs.reduce((a, b) => a + b, 0) / durs.length) : null;
  const next = nextJob(ctx);
  const nextCar = next ? `${next.floor_code} · ${next.pillar_code} ${next.plate || ''}`.trim() : '';

  const ko = lang === 'ko';
  const wantsHistory = /last week|previous|history|30.?day|rotation|trend|지난주|지난달|최근|30일|기록|추세|o'?tgan|oldin|tarix|statistika/i.test(lower);
  const wantsSlow = /slow|stuck|late|problem|issue|delay|sekin|kechik|muammo|느린|지연|문제|막힌/i.test(lower);
  const wantsNotice = /notice|announcement|message|draft|공지|안내|문구|xabar|e'?lon|matn/i.test(lower);
  const wantsCar = /car|plate|memory|4483|차량|기억|mashina|xotira/i.test(lower) && /(\d{4})/.test(lower);
  const wantsSummary = /summary|status|progress|how|report|holat|hisobot|umumiy|현황|요약|진행|어때|알려|qanday/i.test(lower) || lower.length < 12;

  // Specific plate / car memory lookup
  if (wantsCar) {
    const digits = (lower.match(/(\d{4})/) || [])[1];
    const v = vehicleFor(ctx, digits);
    if (v) {
      return {
        reply: ko
          ? `${v.plate_key} 차량: ${[v.model, v.color].filter(Boolean).join(' · ') || '모델 정보 없음'} · ${v.notes || '메모 없음'}${v.scratch_notes?.length ? ` · 기스: ${v.scratch_notes.slice(-1)[0]}` : ''} · 마지막 위치 ${v.last_floor_code || '—'} ${v.last_pillar_code || ''} · ${v.seen_count || 0}회 세차`
          : `${v.plate_key} mashina: ${[v.model, v.color].filter(Boolean).join(' · ') || 'model noma\'lum'} · ${v.notes || 'eslatma yo\'q'}${v.scratch_notes?.length ? ` · tirnalish: ${v.scratch_notes.slice(-1)[0]}` : ''} · oxirgi joy ${v.last_floor_code || '—'} ${v.last_pillar_code || ''} · ${v.seen_count || 0} marta yuvilgan`,
        action: null, model: 'nightops-rules', fallback: true,
      };
    }
    if (digits) {
      return {
        reply: ko ? `${digits} 번호 차량은 차량 기억에 아직 없습니다. HUD에서 모델·메모를 저장해 두면 다음 방문에 자동으로 뜹니다.`
          : `${digits} mashina xotirada topilmadi. HUD'da model va eslatma saqlasangiz, keyingi safar avtomatik chiqadi.`,
        action: null, model: 'nightops-rules', fallback: true,
      };
    }
  }

  // 30-day history / weekly rotation
  if (wantsHistory) {
    const days = ctx.history30.days;
    const past = days.filter((d) => d.date !== ctx.today).slice(-7);
    const repeat = ctx.history30.rotation.filter((r) => r.weekly_repeat).slice(0, 5);
    const lastWeekSame = days.find((d) => {
      const diff = Math.round((new Date(`${ctx.today}T00:00:00Z`).getTime() - new Date(`${d.date}T00:00:00Z`).getTime()) / 86400000);
      return diff >= 5 && diff <= 9;
    });
    const lines: string[] = [];
    if (ko) {
      lines.push(`최근 30일 기록: ${days.length}일 · 총 ${days.reduce((a, d) => a + d.done, 0)}대 · 평균 ${fmtMin(ctx.history30.days.length ? Math.round(days.reduce((a, d) => a + (d.avg_sec || 0), 0) / Math.max(1, days.filter((d) => d.avg_sec).length)) : null)}분/대`);
      if (lastWeekSame) lines.push(`지난주 같은 요일(${lastWeekSame.date}): ${lastWeekSame.done}/${lastWeekSame.total}대 · 평균 ${fmtMin(lastWeekSame.avg_sec)}분/대 · 오늘은 ${done}/${total}대, 평균 ${fmtMin(avg)}분/대`);
      if (repeat.length) lines.push(`주간 반복 차량: ${repeat.map((r) => `${r.plate_key}(${r.model || '차종?'} · ${r.last_floor || ''} ${r.last_pillar || ''})`).join(', ')}`);
      if (past.length) lines.push(`최근 영업일: ${past.map((d) => `${d.date.slice(5)} ${d.done}대`).join(' · ')}`);
    } else {
      lines.push(`Oxirgi 30 kun: ${days.length} kun · jami ${days.reduce((a, d) => a + d.done, 0)} mashina · o'rtacha ${fmtMin(avg)} daq/mashina`);
      if (lastWeekSame) lines.push(`O'tgan hafta shu kuni (${lastWeekSame.date}): ${lastWeekSame.done}/${lastWeekSame.total} ta · o'rtacha ${fmtMin(lastWeekSame.avg_sec)} daq · bugun ${done}/${total}, o'rtacha ${fmtMin(avg)} daq`);
      if (repeat.length) lines.push(`Har hafta takrorlanadigan mashinalar: ${repeat.map((r) => `${r.plate_key}(${r.model || '?'} · ${r.last_floor || ''} ${r.last_pillar || ''})`).join(', ')}`);
      if (past.length) lines.push(`So'nggi kunlar: ${past.map((d) => `${d.date.slice(5)} ${d.done} ta`).join(' · ')}`);
    }
    return { reply: lines.join('\n'), action: null, model: 'nightops-rules', fallback: true };
  }

  // Manager: draft Korean HQ / resident notice
  if (ctx.role === 'manager' && wantsNotice) {
    const notice = `[NightOps 안내]\n${ctx.building} 지하주차장 세차 안내\n- 일시: ${ctx.shift?.date || ctx.today} 야간\n- 대상: ${total}대 (${done}대 완료)\n- 작업 시간: 21:00~03:00\n- 협조 사항: 차량 키는 대시보드 또는 기둥 보관함에 두어 주세요. 기스 주의 차량은 작업 전 사진 촬영 후 진행합니다.\n문의: 관리사무소`;
    return { reply: (ko ? '관리사무소 공지 초안입니다:\n\n' : 'Boshqaruv idorasiga xabar qoralamasi:\n\n') + notice, action: null, model: 'nightops-rules', fallback: true };
  }

  // Manager: slow / stuck cars
  if (ctx.role === 'manager' && wantsSlow) {
    const now = ctx.now;
    const stuck = ctx.jobs.filter((j) => j.status === 'in_progress' && j.started_at && now - j.started_at > 20 * 60_000);
    const alerts = ctx.jobs.filter((j) => j.status === 'issue' || j.status === 'cant_find');
    const lines: string[] = [];
    if (ko) {
      lines.push(`⚠ 지연/문제 차량: 진행 중 20분 초과 ${stuck.length}대 · 문제 ${ctx.jobs.filter((j) => j.status === 'issue').length}대 · 못찾음 ${ctx.jobs.filter((j) => j.status === 'cant_find').length}대`);
      stuck.slice(0, 5).forEach((j) => lines.push(`• 진행 지연: ${j.floor_code} ${j.pillar_code} ${j.plate || ''} (${j.worker_name || '미배정'}) — ${Math.round((now - (j.started_at || now)) / 60000)}분 경과`));
      alerts.slice(0, 5).forEach((j) => lines.push(`• ${j.status === 'issue' ? '문제' : '못찾음'}: ${j.floor_code} ${j.pillar_code} ${j.plate || ''} (${j.worker_name || '미배정'})`));
    } else {
      lines.push(`⚠ Sekin / muammoli mashinalar: 20 daqdan oshgan ${stuck.length} ta · muammo ${ctx.jobs.filter((j) => j.status === 'issue').length} ta · topilmadi ${ctx.jobs.filter((j) => j.status === 'cant_find').length} ta`);
      stuck.slice(0, 5).forEach((j) => lines.push(`• Sekin: ${j.floor_code} ${j.pillar_code} ${j.plate || ''} (${j.worker_name || 'tayinlanmagan'}) — ${Math.round((now - (j.started_at || now)) / 60000)} daq`));
      alerts.slice(0, 5).forEach((j) => lines.push(`• ${j.status === 'issue' ? 'Muammo' : 'Topilmadi'}: ${j.floor_code} ${j.pillar_code} ${j.plate || ''} (${j.worker_name || 'tayinlanmagan'})`));
    }
    return { reply: lines.join('\n'), action: null, model: 'nightops-rules', fallback: true };
  }

  // Worker: next car / route question
  if (ctx.role === 'worker' && (/next|keyingi|다음|qaysi|어디/i.test(lower) || wantsSummary) && nextCar) {
    const v = vehicleFor(ctx, next?.plate);
    const sizeNote = next?.tags?.length ? ` · ${next.tags.join(', ')}` : '';
    const koText = `지금 차량: ${nextCar}${v ? ` (${[v.model, v.color].filter(Boolean).join(' ')})` : ''}${sizeNote ? ` · 주의: ${sizeNote}` : ''}\n남은 차량 ${remaining}대 · 완료 ${done}/${total}대 · 평균 ${fmtMin(avg)}분/대`;
    const uzText = `Hozirgi mashina: ${nextCar}${v ? ` (${[v.model, v.color].filter(Boolean).join(' ')})` : ''}${sizeNote ? ` · e'tibor: ${sizeNote}` : ''}\nQolgan ${remaining} ta · bajarildi ${done}/${total} · o'rtacha ${fmtMin(avg)} daq`;
    return { reply: ko ? koText : uzText, action: null, model: 'nightops-rules', fallback: true };
  }

  // General role-aware summary
  if (ctx.role === 'manager') {
    const teamLines = (ctx.team || []).filter((w) => w.role === 'worker' || (ctx.team || []).length === 1).map((w) => `• ${w.name}: ${w.done}/${w.total}대 · 평균 ${fmtMin(w.avg_sec)}분 · 문제 ${w.issues} · 못찾음 ${w.cant_find}${w.current ? ` · 현재 ${w.current}` : ''}`);
    const days = ctx.history30.days;
    const total30 = days.reduce((a, d) => a + d.done, 0);
    const lines = ko
      ? [
          `📊 ${ctx.building} · ${ctx.shift?.date || ctx.today} 현황`,
          `완료 ${done}/${total}대 · 진행 중 ${ctx.jobs.filter((j) => j.status === 'in_progress').length}대 · 남음 ${remaining}대 · 평균 ${fmtMin(avg)}분/대`,
          ...(teamLines.length ? ['팀원:', ...teamLines] : []),
          `최근 30일: ${days.length}일 · ${total30}대 완료${ctx.holidays_note ? `\n📅 ${ctx.holidays_note}` : ''}`,
        ]
      : [
          `📊 ${ctx.building} · ${ctx.shift?.date || ctx.today} holati`,
          `Bajarildi ${done}/${total} · jarayonda ${ctx.jobs.filter((j) => j.status === 'in_progress').length} · qoldi ${remaining} · o'rtacha ${fmtMin(avg)} daq/mashina`,
          ...(teamLines.length ? ['Jamoa:', ...teamLines] : []),
          `Oxirgi 30 kun: ${days.length} kun · ${total30} mashina${ctx.holidays_note ? `\n📅 ${ctx.holidays_note}` : ''}`,
        ];
    return { reply: lines.join('\n'), action: null, model: 'nightops-rules', fallback: true };
  }

  const v = vehicleFor(ctx, next?.plate);
  const lines = ko
    ? [
        nextCar ? `지금은 ${nextCar}${v ? ` (${[v.model, v.color].filter(Boolean).join(' ')})` : ''} 입니다.` : '오늘 배정된 차량이 모두 끝났습니다. 수고했어요! 🎉',
        `완료 ${done}/${total}대 · 남음 ${remaining}대 · 평균 ${fmtMin(avg)}분/대${ctx.holidays_note ? `\n📅 ${ctx.holidays_note}` : ''}`,
      ]
    : [
        nextCar ? `Hozir ${nextCar}${v ? ` (${[v.model, v.color].filter(Boolean).join(' ')})` : ''} navbatda.` : 'Bugungi barcha mashinalar bajarildi! 🎉',
        `Bajarildi ${done}/${total} · qoldi ${remaining} · o'rtacha ${fmtMin(avg)} daq/mashina${ctx.holidays_note ? `\n📅 ${ctx.holidays_note}` : ''}`,
      ];
  return { reply: lines.join('\n'), action: null, model: 'nightops-rules', fallback: true };
}

function extractJson(text: string): any | null {
  const s = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(s); } catch { /* try substring */ }
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(s.slice(start, end + 1)); } catch { return null; }
  }
  return null;
}

export async function runAiChat(env: { AI?: { run: (m: string, i: unknown) => Promise<any> }; AI_MODEL?: string }, ctx: AiContext, message: string, lang: string): Promise<AiResult> {
  const rrIntent = detectRerouteRequest(message);
  if (env.AI) {
    try {
      const model = env.AI_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
      const langRule = lang === 'ko' ? 'Reply in natural Korean (한국어).' : "Reply in natural Uzbek (Latin script, o'zbekcha).";
      const roleRule = ctx.role === 'manager'
        ? 'You are the MANAGER assistant: summarize live worker progress/KPIs, flag slow or stuck cars (in_progress started >20 min, issue, cant_find), draft Korean HQ/resident notices when asked (draft in Korean inside the reply), and compare against the 30-day history.'
        : 'You are the WORKER assistant: answer route/car/tag/SOP questions, compare tonight to last week\'s rotation, guide the next car, and if the worker asks to re-optimize the remaining route from a named pillar, return action {"type":"reroute","floor":"B5","pillar":"A12"}.';
      const sys = [
        'You are NightOps AI, embedded in an underground car-wash operations app.',
        roleRule,
        langRule,
        'Ground EVERY claim 100% in the CONTEXT below. If the data is not in context, say so briefly. Never invent plates, names or numbers. Plates are privacy-truncated to last 4 digits — never expand them.',
        'Respond with STRICT JSON only, no markdown: {"reply": "<string>", "action": null | {"type":"reroute","floor":"B<n>","pillar":"<A-F><nn>"}}',
        'Only include an action when the user explicitly asks to reroute/re-order remaining cars. For reroute the floor must be like B1..B5 and pillar like A04 or C12 (a letter A-F + 1-2 digits).',
        ctx.holidays_note ? `Holiday note: ${ctx.holidays_note}` : '',
        `CONTEXT:\n${JSON.stringify({
          role: ctx.role, name: ctx.name, company: ctx.company, building: ctx.building, today: ctx.today,
          shift: ctx.shift, jobs: ctx.jobs, current_job: ctx.current_job, vehicles: ctx.vehicles,
          messages: ctx.messages.slice(-12), team: ctx.team,
          history_summary: ctx.history_summary,
          history30_days: ctx.history30.days,
          worker_totals_30d: ctx.history30.worker_totals,
          rotation_memory: ctx.history30.rotation,
        })}`,
      ].filter(Boolean).join('\n\n');

      const out = await env.AI.run(model, {
        messages: [{ role: 'system', content: sys }, { role: 'user', content: message }],
        max_tokens: 800,
        temperature: 0.2,
      });
      let raw = '';
      if (typeof out?.response === 'string') raw = out.response;
      else if (typeof out?.response?.content === 'string') raw = out.response.content;
      else if (typeof out?.choices?.[0]?.message?.content === 'string') raw = out.choices[0].message.content;
      if (raw && raw.trim().length > 1) {
        const parsed = extractJson(raw);
        let reply = parsed && typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply.trim() : raw.trim();
        let action: AiAction | null = null;
        const act = parsed?.action;
        if (act && act.type === 'reroute') {
          let floor = String(act.floor || '').toUpperCase().trim();
          let pillar = String(act.pillar || '').toUpperCase().replace(/\s+/g, '');
          if (/^[1-7]$/.test(floor)) floor = `B${floor}`;
          const pm = pillar.match(/^([A-F])-?(\d{1,2})$/);
          if (pm && /^B[1-7]$/.test(floor)) {
            pillar = `${pm[1]}${String(Number(pm[2])).padStart(2, '0')}`;
            action = { type: 'reroute', floor, pillar };
          }
        }
        // Safety net: if the user explicitly asked to reroute and the model gave no action, use the parsed target.
        if (!action && rrIntent) action = { type: 'reroute', ...rrIntent };
        if (!action || ctx.jobs.some((j) => j.status === 'queued' || j.status === 'in_progress')) {
          return { reply, action, model: 'workers-ai', fallback: false };
        }
        return { reply, action: null, model: 'workers-ai', fallback: false };
      }
    } catch { /* fall back below */ }
  }
  return localAiReply(ctx, message, lang);
}
