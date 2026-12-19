import React, { useEffect, useRef, useState } from 'react';
import { motion, useInView, useReducedMotion } from 'motion/react';
import {
  ArrowRight, Car, Check, CheckCircle2, CircleDot, CloudOff, Command, Gauge, Layers, Mail, Merge, Navigation,
  Send, ShieldCheck, TriangleAlert, WifiOff, Zap,
} from 'lucide-react';
import { BrandMark, LangPill, ThemeToggle } from '../components/ui';
import { LegalSheet, type LegalKind } from '../components/LegalSheet';
import { useApp } from '../lib/store';
import { useTheme } from '../lib/theme';
import { cls } from '../lib/utils';

const T = (lang: 'ko' | 'uz', ko: string, uz: string) => (lang === 'ko' ? ko : uz);

// footer rows keep the 44px tap target while the label sits flush on the column edge;
// the negative block margin tightens the visual rhythm to Iqra's footer list (~28px pitch)
const footerRow = 'inline-flex min-h-[44px] w-full items-center justify-start text-left leading-snug -my-2';
const footerLink = `tap ${footerRow} transition-colors hover:text-accent`;

/* ── landing copy (KO / UZ inline, zero personal data) ───────────────────── */
export function Landing({ onStart, onDemo }: { onStart: (mode: 'signin' | 'signup') => void; onDemo: (role: 'worker' | 'manager') => void }) {
  const { lang } = useApp();
  const { theme } = useTheme();
  const light = theme === 'light';
  const [scrolled, setScrolled] = useState(false);
  const [legal, setLegal] = useState<LegalKind | null>(null);
  const reduce = useReducedMotion();

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('landing-page');
    return () => root.classList.remove('landing-page');
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled((window.scrollY || document.documentElement.scrollTop || 0) >= 36);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div id="landing-scroll" data-testid="landing" className="relative w-full overflow-x-clip bg-canvas">
      {/* ── scroll-aware frosted glass header ── */}
      <header
        data-testid="landing-header"
        data-scrolled={scrolled ? 'true' : 'false'}
        className={cls(
          'sticky top-0 z-40 w-full max-w-full overflow-hidden',
          scrolled
            ? 'glassbar border-b text-ink'
            : 'landing-nav-top',
        )}
        style={{ paddingTop: 'env(safe-area-inset-top)' }}
      >
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-2 px-3 sm:px-6">
          <div className="flex min-w-0 flex-1 items-center">
            <BrandMark size={32} tone={scrolled ? 'auto' : 'dark'} sub={T(lang, '지하 세차 현장 OS', 'Yer osti avtoyuvish OS')} />
          </div>
          <nav className="hidden items-center gap-6 text-[13px] font-semibold lg:flex" aria-label={T(lang, '섹션', 'Bo‘limlar')}>
            <a href="#features" className="nav-link inline-flex min-h-[44px] min-w-[24px] items-center justify-center transition">{T(lang, '기능', 'Imkoniyatlar')}</a>
            <a href="#bots" className="nav-link inline-flex min-h-[44px] min-w-[24px] items-center justify-center transition">Telegram</a>
            <a href="#teams" className="nav-link inline-flex min-h-[44px] min-w-[24px] items-center justify-center transition">{T(lang, '팀·건물', 'Jamoalar')}</a>
            <a href="#preview" className="nav-link inline-flex min-h-[44px] min-w-[24px] items-center justify-center transition">Demo</a>
          </nav>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <LangPill tone={scrolled ? 'auto' : 'light'} />
            <ThemeToggle tone={scrolled ? 'auto' : 'light'} />
            <button
              type="button"
              data-testid="landing-signin"
              onClick={() => onStart('signin')}
              className="nav-cta tap inline-flex min-h-[44px] shrink-0 items-center rounded-full px-3.5 text-[12.5px] font-bold shadow-pill sm:px-4 sm:text-[13px]"
            >
              {T(lang, '로그인', 'Kirish')}
            </button>
          </div>
        </div>
      </header>

      <main>
      {/* ── 1 · hero — Midnight Garage by night, Cool Alabaster by day ── */}
      <section
        data-testid="landing-hero"
        className={cls('relative overflow-hidden', light ? 'bg-[#EEF5F9] text-[#0F172A]' : 'bg-[#070C14] text-white')}
        style={{ marginTop: 'calc(-56px - env(safe-area-inset-top))', paddingTop: 'calc(56px + env(safe-area-inset-top))' }}
      >
        <div className="pointer-events-none absolute inset-0" aria-hidden style={{ background: light
          ? 'linear-gradient(180deg, #F4F7FA 0%, #EEF3F8 100%)'
          : 'linear-gradient(180deg, #070C14 0%, #0B1220 100%)' }} />

        <div className="relative mx-auto grid w-full max-w-6xl items-center gap-9 px-5 pb-12 pt-9 sm:px-6 md:grid-cols-[1.04fr_0.96fr] md:gap-10 md:pb-16 md:pt-14">
          <motion.div initial={reduce ? false : { opacity: 0, y: 22 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 240, damping: 26, mass: 0.9 }} className="text-center md:text-left">
            <p className={cls('text-[12.5px] font-semibold tracking-[0.01em]', light ? 'text-accent' : 'text-[#10E5A3]')}>
              {T(lang, '지하 세차 현장 전용 OS', 'Yer osti avtoyuvish OS')}
            </p>
            <h1 className={cls('balance mt-4 text-[34px] font-bold leading-[40px] tracking-[-0.035em] sm:text-[46px] sm:leading-[52px] md:text-[52px] md:leading-[57px]', light ? 'text-[#0F172A]' : 'text-white')}>
              {T(lang, '어두운 지하에서도,', 'Tungi mehnatga\u00A0—')}{' '}
              <span className={light ? 'text-accent' : 'text-[#10E5A3]'}>
                {T(lang, '일은 가볍게.', 'kunduzgi tartib.')}
              </span>
            </h1>
            <p className={cls('t-body pretty mx-auto mt-4 max-w-[520px] md:mx-0 md:text-[17px] md:leading-[26px]', light ? 'text-[#475569]' : 'text-white/80')}>
              {T(
                lang,
                '팀장의 배정부터 정산까지 — 밤샘 작업이 한결 편해집니다.',
                'Menejer buyrug‘idan to‘lovgacha: har bir smena tartibli, har bir mashina xotirada.',
              )}
            </p>

            <div className="mt-6 flex flex-col items-stretch gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-center md:justify-start">
              <SpringButton
                type="button"
                data-testid="landing-demo"
                onClick={() => onDemo('worker')}
                reduce={reduce}
                className={cls('inline-flex min-h-[54px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full px-6 text-[15px] font-bold sm:px-6 sm:text-[16px]', light
                  ? 'bg-[#0F172A] text-white shadow-[0_20px_44px_-18px_rgba(15,23,42,.55)] hover:bg-[#1E293B]'
                  : 'bg-white text-[#08121C] shadow-[0_20px_44px_-18px_rgba(0,0,0,.8)]')}
              >
                <Zap size={16} className={light ? 'text-[#34D399]' : ''} /> {T(lang, '1탭 데모 시작', 'Bir bosishda demo')} <ArrowRight size={18} />
              </SpringButton>
              <SpringButton
                type="button"
                data-testid="landing-start"
                onClick={() => onStart('signup')}
                reduce={reduce}
                lift={false}
                className={cls('inline-flex min-h-[54px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full border px-5 text-[13.5px] font-semibold transition', light
                  ? 'border-[#0F172A]/15 bg-white/85 text-[#0F172A] hover:bg-white'
                  : 'border-white/25 bg-white/10 text-white hover:bg-white/15')}
              >
                {T(lang, '무료로 시작하기', 'Bepul boshlash')}
              </SpringButton>
            </div>

            {/* social quick sign-in row */}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2 md:justify-start" data-testid="hero-social">
              <span className={cls('t-caption hidden sm:inline', light ? 'text-[#475569]' : 'text-white/60')}>{T(lang, '빠른 로그인:', 'Tez kirish:')}</span>
              {[
                { key: 'google', label: 'Google', glyph: <GoogleGlyph /> },
                { key: 'kakao', label: 'KakaoTalk', glyph: <KakaoGlyph /> },
                { key: 'telegram', label: 'Telegram', glyph: <TelegramGlyph /> },
              ].map((s) => (
                <SpringButton
                  key={s.key}
                  type="button"
                  data-testid={`hero-${s.key}`}
                  onClick={() => onStart('signin')}
                  reduce={reduce}
                  lift={false}
                  className={cls('inline-flex min-h-[44px] items-center gap-2 rounded-full border px-3.5 text-[12.5px] font-semibold transition', light
                    ? 'border-[#0F172A]/12 bg-white/85 text-[#0F172A] shadow-[0_4px_14px_-8px_rgba(15,23,42,.35)] hover:bg-white'
                    : 'border-white/20 bg-white/10 text-white hover:bg-white/15')}
                >
                  {s.glyph} {s.label}
                </SpringButton>
              ))}
            </div>

            <div className="mt-6 grid grid-cols-3 gap-2" data-testid="landing-pillars">
              {[
                [T(lang, '층별 동선 지도', 'Qavat xaritasi'), T(lang, 'B5 · A04 · 12m', 'B5 · A04 · 12m'), Layers],
                [T(lang, '차량 기억', 'Mashina xotirasi'), '4483 = BMW 5', Car],
                [T(lang, 'B5 오프라인', 'B5 oflayn'), T(lang, '끊김 없음', 'Uzilmaydi'), WifiOff],
              ].map(([title, sub, Icon]: any) => (
                <div key={title} className={cls('flex flex-col items-start gap-1.5 rounded-[15px] border px-2.5 py-2.5 text-left sm:flex-row sm:items-center sm:gap-2.5 sm:px-3', light ? 'border-hairline bg-white/80' : 'border-white/15 bg-white/10')}>
                  <span className={cls('grid h-7 w-7 shrink-0 place-items-center rounded-[9px] sm:h-8 sm:w-8 sm:rounded-[10px]', light ? 'bg-accentSoft text-accent' : 'bg-white/15 text-[#10E5A3]')}><Icon size={14} /></span>
                  <span className="min-w-0">
                    <span className={cls('block text-[11.5px] font-bold leading-[14px] sm:text-[12.5px] sm:leading-[16px]', light ? 'text-[#0F172A]' : 'text-white')}>{title}</span>
                    <span className={cls('block text-[10px] leading-[13px] sm:text-[11px] sm:leading-[15px]', light ? 'text-[#475569]' : 'text-white/60')}>{sub}</span>
                  </span>
                </div>
              ))}
            </div>
          </motion.div>

          <motion.div initial={reduce ? false : { opacity: 0, y: 28, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 240, damping: 26, mass: 0.9, delay: 0.1 }}>
            <HeroHudPreview />
          </motion.div>
        </div>
      </section>

      {/* ── horizontal marquee strip ── */}
      <MarqueeStrip />

      {/* ── 2 · bento features ── */}
      <section id="features" className="mx-auto w-full max-w-6xl scroll-mt-24 px-5 pt-12 sm:px-6 md:pt-16">
        <Reveal className="text-center">
          <h2 className="text-[26px] font-bold tracking-[-0.03em] sm:text-[32px]">
            {T(lang, '지하에서 바로 쓰는 다섯 가지', 'Garajda darhol kerak — beshta narsa')}
          </h2>
          <p className="t-secondary pretty mx-auto mt-2 max-w-[520px] text-ink2">
            {T(lang, '신호도 조명도 종이 목록도 없는 지하. NightOps는 그곳에 맞춰 설계했습니다.', 'Signal ham, yorug‘lik ham, qog‘oz ro‘yxat ham yo‘q. NightOps shu muhit uchun.')}
          </p>
        </Reveal>

        <div className="mt-6 grid grid-cols-1 gap-3.5 md:grid-cols-6 md:gap-4">
          <Reveal delay={0.04} className="md:col-span-4">
            <FeatureShell badge={T(lang, '층별 동선 지도', 'Qavatma-qavat xarita')} icon={<Layers size={18} />}
              title={T(lang, '한 층만, 선명하게', 'Faqat bitta qavat — tiniq')}
              desc={T(lang, '층 칩을 누르면 그 층만 지도로 열립니다. 구역 A–F, 기둥, 추천 동선, 내 위치까지.', 'Qavat chipini bosing — faqat shu qavat ochiladi: A–F zonalar, ustunlar, marshrut va sizning joyingiz.')}
              testId="feature-map">
              <BentoMapDemo />
            </FeatureShell>
          </Reveal>

          <Reveal delay={0.08} className="md:col-span-2">
            <FeatureShell badge="Car Memory" icon={<Car size={18} />}
              title="4483 = BMW 5"
              desc={T(lang, '뒤 4자리만 치면 모델·색상·기스 메모가 바로 나옵니다.', 'Oxirgi 4 xonani yozsangiz, model, rang va tirnalish izohi darhol chiqadi.')}
              testId="feature-memory">
              <CarMemoryDemo />
            </FeatureShell>
          </Reveal>

          <Reveal delay={0.1} className="md:col-span-2">
            <FeatureShell badge={T(lang, '배차 합치기', 'Marshrutga qo‘shish')} icon={<Merge size={18} />}
              title={T(lang, '새 카톡이 와도, 남은 동선만', 'Yangi xabar — qolgan marshrut qayta tartibda')}
              desc={T(lang, '“5층 이거하고 1층 go”를 붙여넣으면 끝낸 차는 그대로, 남은 동선만 다시 정렬.', '“5층 이거하고 1층 go” kabi xabarni qo‘ysangiz — bajarilganlar joyida, qolgan marshrut qayta tartibda.')}
              testId="feature-merge">
              <MergeDemo />
            </FeatureShell>
          </Reveal>

          <Reveal delay={0.14} className="md:col-span-2">
            <FeatureShell badge={T(lang, 'B5 오프라인', 'B5 oflayn')} icon={<CloudOff size={18} />}
              title={T(lang, '신호 없는 곳에서도', 'Signal yo‘q joyda ham')}
              desc={T(lang, '완료·사진·메모는 기기에 먼저 저장. 신호가 잡히면 자동으로 한 번만 전송.', 'Bajarildi, rasm va izoh avval qurilmada. Internet qaytgach — avtomatik yuboriladi.')}
              testId="feature-offline">
              <OfflineDemo />
            </FeatureShell>
          </Reveal>

          <Reveal delay={0.18} className="md:col-span-2">
            <FeatureShell badge="Telegram Bot" icon={<Send size={18} />}
              title={T(lang, '주머니 속에서 /today', 'Cho‘ntakda ham /today')}
              desc={T(lang, '/today · /done · /cars 4483 — 새 차량과 팀장님 메시지가 텔레그램으로 바로.', '/today · /done · /cars 4483 — yangi mashina va menejer xabari Telegramga darhol keladi.')}
              testId="feature-telegram">
              <TelegramMini />
            </FeatureShell>
          </Reveal>
        </div>
      </section>

      {/* ── 3 · telegram bot preview ── */}
      <section id="bots" className="mx-auto w-full max-w-6xl scroll-mt-24 px-5 pt-12 sm:px-6 md:pt-16">
        <Reveal>
          <div className="hero overflow-hidden p-5 sm:p-8 md:grid md:grid-cols-[1fr_360px] md:items-center md:gap-8">
            <div>
              <h2 className="text-[25px] font-bold tracking-[-0.03em] sm:text-[30px]">
                {T(lang, '앱 없이, 텔레그램 한 줄로', 'Ilovasiz — Telegramda bitta satr kifoya')}
              </h2>
              <p className="t-body pretty mt-2 max-w-[480px] text-ink2">
                {T(lang, '새 차량과 팀장님 메시지가 번역과 함께 도착. 완료는 버튼 한 번.', 'Yangi mashina va menejer xabari tarjima bilan keladi. Bajarish — bitta tugma.')}
              </p>
              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {[
                  ['/today', T(lang, '다음 차 + 남은 대수', 'Keyingi mashina va qolgani')],
                  ['/done', T(lang, '버튼으로 완료', 'Tugma bilan bajarish')],
                  ['/cars 4483', T(lang, '차량 기억 조회', 'Mashina xotirasi')],
                ].map(([cmd, desc]) => (
                  <div key={cmd} className="card-inset p-3">
                    <div className="font-mono text-[13px] font-bold text-accent">{cmd}</div>
                    <div className="t-caption mt-0.5 text-ink2">{desc}</div>
                  </div>
                ))}
              </div>
            </div>
            <TelegramChatMock />
          </div>
        </Reveal>
      </section>

      {/* ── 4 · multi-building / multi-company ── */}
      <section id="teams" className="mx-auto w-full max-w-6xl scroll-mt-24 px-5 pt-12 sm:px-6 md:pt-16">
        <Reveal className="text-center">
          <p className="t-secondary text-ink2">{T(lang, '1인 팀부터 대형 업체까지', '1 kishidan yirik kompaniyagacha')}</p>
          <h2 className="mt-1 text-[26px] font-bold tracking-[-0.03em] sm:text-[32px]">
            {T(lang, '하나의 계정, 여러 건물·여러 팀', 'Bitta hisob, bir nechta bino va jamoa')}
          </h2>
        </Reveal>
        <Reveal delay={0.06}>
          <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            {[
              ['유진세차', 'Yujin Auto'], ['갓차', 'Gotcha'], ['인스타워시', 'Instawash'], ['카앤피플', 'Car & People'], ['스팀닥터', 'Steam Doctor'],
            ].map(([ko, en]) => (
              <div key={ko} className="card flex flex-col items-center justify-center gap-0.5 px-3 py-4 text-center">
                <span className="text-[15px] font-bold" lang="ko">{ko}</span>
                <span className="t-caption text-ink3">{en}</span>
              </div>
            ))}
          </div>
        </Reveal>
        <Reveal delay={0.1}>
          <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              [T(lang, '대표 건물', 'Asosiy bino'), T(lang, '해운대 두산위브더제니스', 'Haeundae Doosan We’ve Zenith'), T(lang, 'B1–B5 · 4,469면 · 구역 A–F', 'B1–B5 · 4 469 joy · A–F zonalar')],
              [T(lang, '건물 카탈로그', 'Binolar katalogi'), '12', T(lang, '프리셋 + 직접 추가', 'Tayyor + o‘zingiz qo‘shasiz')],
              [T(lang, '작업자 초대', 'Ishchi taklif qilish'), 'K7M2QX', T(lang, '6자리 초대 코드 예시', '6 belgili taklif kodi namunasi')],
              [T(lang, '언어', 'Tillar'), 'KO · UZ', T(lang, '한국어 · O‘zbekcha', '한국어 · O‘zbekcha')],
            ].map(([k, v, s]) => (
              <div key={k} className="card p-4">
                <div className="t-micro text-ink3">{k}</div>
                <div className="mt-1 text-[19px] font-bold leading-tight tracking-[-0.02em]">{v}</div>
                <div className="t-caption mt-1 text-ink2">{s}</div>
              </div>
            ))}
          </div>
        </Reveal>
      </section>

      {/* ── 5 · final CTA ── */}
      <section id="preview" className="mx-auto w-full max-w-6xl scroll-mt-24 px-5 pt-12 sm:px-6 md:pt-16">
        <Reveal>
          <div className={cls('hero relative overflow-hidden px-6 py-10 text-center sm:px-10', light ? 'text-[#0F172A]' : 'text-white')}>
            <h2 className="relative text-[27px] font-bold tracking-[-0.03em] sm:text-[34px]">
              {T(lang, '오늘 밤 첫 차, NightOps와 함께', 'Bugungi birinchi mashina — NightOps bilan')}
            </h2>
            <p className={cls('relative mx-auto mt-2 max-w-[480px] text-[15px]', light ? 'text-[#475569]' : 'text-white/90')}>
              {T(lang, '로그인 없이 1탭 데모. 팀장님·작업자 화면을 바로 오갑니다.', 'Ro‘yxatdan o‘tmasdan bir bosishda demo — menejer va ishchi ekranlari darhol almashinadi.')}
            </p>
            <div className="relative mt-6 flex flex-col items-stretch justify-center gap-2.5 sm:flex-row">
              <SpringButton type="button" data-testid="cta-demo-worker" onClick={() => onDemo('worker')} reduce={reduce} className={cls('inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full px-7 text-[15px] font-bold', light ? 'bg-[#0F172A] text-white hover:bg-[#1E293B]' : 'bg-white text-[#08121C]')}>
                <Zap size={16} className={light ? 'text-[#34D399]' : ''} /> {T(lang, '작업자 데모', 'Ishchi demo')}
              </SpringButton>
              <SpringButton type="button" data-testid="cta-demo-manager" onClick={() => onDemo('manager')} reduce={reduce} lift={false} className={cls('inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full border px-6 text-[15px] font-semibold', light ? 'border-[#0F172A]/15 bg-white/85 text-[#0F172A] hover:bg-white' : 'border-white/25 bg-white/10 text-white')}>
                <Command size={16} /> {T(lang, '팀장님 데모', 'Menejer demo')}
              </SpringButton>
            </div>
            <button type="button" onClick={() => onStart('signin')} className={cls('tap-text relative mt-4 text-[13px] font-semibold underline underline-offset-4', light ? 'text-accent' : 'text-[#E0F2FE]')}>
              {T(lang, 'Google · KakaoTalk · Telegram으로 로그인', 'Google · KakaoTalk · Telegram bilan kirish')}
            </button>
          </div>
        </Reveal>
      </section>

      </main>

      {/* ── footer — Iqra-style 2×2 → 4-column link map, tight row rhythm ── */}
      <footer className="mt-12 border-t border-hairline bg-card" data-testid="landing-footer">
        <div className="mx-auto max-w-6xl px-5 py-9 sm:px-6">
          <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[1fr_2fr]">
            <div className="max-w-[380px]">
              <BrandMark size={34} sub={T(lang, '지하 세차 현장 OS', 'Yer osti avtoyuvish OS')} />
              <p className="t-secondary pretty mt-3 max-w-[360px] text-ink2">
                {T(lang, '지하 출장 세차팀을 위한 동선·배차·차량 기억 앱. 한국어 · O‘zbekcha.', 'Yer osti yuvish jamoalari uchun marshrut, topshiriq va mashina xotirasi. Koreyscha · O‘zbekcha.')}
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <span className="chip chip-grey"><ShieldCheck size={12} /> HTTPS · TLS</span>
              </div>
            </div>
            <div className="grid grid-cols-2 items-start gap-x-4 gap-y-6 text-left text-[12.5px] sm:gap-x-6 md:grid-cols-4" data-testid="footer-groups">
              <div className="min-w-0" data-testid="footer-col-nightops">
                <p className="t-micro text-ink3">NightOps</p>
                <div className="mt-1.5 flex flex-col items-start text-ink2">
                  <a href="#features" className={footerLink}>{T(lang, '기능', 'Imkoniyatlar')}</a>
                  <a href="#bots" className={footerLink}>Telegram Bot</a>
                  <a href="#teams" className={footerLink}>{T(lang, '건물·팀', 'Binolar va jamoalar')}</a>
                  <button type="button" data-testid="footer-about" onClick={() => setLegal('about')} className={footerLink}>{T(lang, '회사 소개', 'Biz haqimizda')}</button>
                </div>
              </div>
              <div className="min-w-0" data-testid="footer-col-boshlash">
                <p className="t-micro text-ink3">{T(lang, '시작하기', 'Boshlash')}</p>
                <div className="mt-1.5 flex flex-col items-start text-ink2">
                  <button type="button" onClick={() => onStart('signup')} className={footerLink}>{T(lang, '무료 시작', 'Bepul boshlash')}</button>
                  <button type="button" onClick={() => onStart('signin')} className={footerLink}>{T(lang, '로그인', 'Kirish')}</button>
                  <button type="button" onClick={() => onDemo('manager')} className={footerLink}>{T(lang, '팀장님 데모', 'Menejer demo')}</button>
                </div>
              </div>
              <div className="min-w-0" data-testid="footer-col-huquqiy">
                <p className="t-micro text-ink3">{T(lang, '법적 고지', 'Huquqiy')}</p>
                <div className="mt-1.5 flex flex-col items-start text-ink2">
                  <button type="button" data-testid="legal-link-privacy" onClick={() => setLegal('privacy')} className={`${footerLink} font-semibold text-accent underline decoration-accent/30 underline-offset-2`}>{T(lang, '개인정보처리방침', 'Maxfiylik siyosati')}</button>
                  <button type="button" data-testid="legal-link-terms" onClick={() => setLegal('terms')} className={`${footerLink} font-semibold text-accent underline decoration-accent/30 underline-offset-2`}>{T(lang, '이용약관', 'Foydalanish shartlari')}</button>
                  <span className={footerRow}>{T(lang, 'PIPA · 마지막 4자리', 'PIPA · Oxirgi 4 xona')}</span>
                </div>
              </div>
              <div className="min-w-0" data-testid="footer-col-malumot">
                <p className="t-micro text-ink3">{T(lang, '안내', 'Ma’lumot')}</p>
                <div className="mt-1.5 flex flex-col items-start text-ink2">
                  <span className={footerRow}>{T(lang, '사진은 비공개 저장', 'Rasmlar yopiq saqlanadi')}</span>
                  <span className={footerRow}>{T(lang, '데모는 다시 시작', 'Demo qayta boshlanadi')}</span>
                  <span className={footerRow}>{T(lang, '부산 · 한국', 'Busan · Korea')}</span>
                </div>
              </div>
            </div>
          </div>
          {/* Iqra-style support card — Telegram only, no personal contact exposed */}
          <div className="mt-8 flex flex-col items-start gap-3 rounded-[16px] border border-hairline bg-inset/60 px-4 py-3.5 text-left sm:flex-row sm:items-center sm:justify-between" data-testid="footer-support-card">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accentSoft text-accent"><Mail size={16} /></span>
              <div className="min-w-0">
                <p className="text-[13px] font-bold leading-[18px] text-ink">{T(lang, '문의나 제안이 있으신가요?', 'Savol yoki taklifingiz bormi?')}</p>
                <p className="mt-0.5 text-[11.5px] leading-[16px] text-ink2">{T(lang, '한국어 또는 우즈베크어로 작성 · @nightops_uz_bot · 48시간 이내 답장', 'Koreyscha yoki o‘zbekcha yozing · @nightops_uz_bot · 48 soat ichida javob')}</p>
              </div>
            </div>
            <a
              href="https://t.me/nightops_uz_bot"
              target="_blank"
              rel="noopener noreferrer"
              data-testid="footer-contact-cta"
              className="tap inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-[12.5px] font-bold text-accent-fg"
            >
              {T(lang, '문의하기', 'Aloqa')} <ArrowRight size={13} />
            </a>
          </div>

          <div className="mt-6 border-t border-hairline pt-4 text-left text-[11.5px] leading-[17px] text-ink3" data-testid="footer-bottom">
            <span>© 2026 NightOps · {T(lang, '한국어 · O‘zbekcha', 'Koreyscha · O‘zbekcha')}</span>
          </div>
        </div>
      </footer>
      <LegalSheet kind={legal} onClose={() => setLegal(null)} />
    </div>
  );
}

/* ── reveal wrapper — spring entrance on scroll ── */
function Reveal({ children, delay = 0, className }: { children: React.ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-60px' });
  const reduce = useReducedMotion();
  return (
    <motion.div
      ref={ref}
      className={className}
      initial={reduce ? false : { opacity: 0, y: 24 }}
      animate={inView ? { opacity: 1, y: 0 } : {}}
      transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 260, damping: 28, mass: 0.9, delay }}
    >
      {children}
    </motion.div>
  );
}

/* ── tactile spring button — crisp 0.97 press + subtle lift on hover-capable pointers ── */
type SpringButtonProps = React.ComponentPropsWithoutRef<typeof motion.button> & { reduce?: boolean | null; lift?: boolean };
function SpringButton({ reduce, lift = true, ...rest }: SpringButtonProps) {
  return (
    <motion.button
      whileTap={reduce ? undefined : { scale: 0.97 }}
      whileHover={reduce || !lift ? undefined : { y: -2 }}
      transition={{ type: 'spring', stiffness: 520, damping: 32, mass: 0.6 }}
      {...rest}
    />
  );
}

/* ── feature tag marquee — horizontal ticker on phone + desktop.
     Hover pauses the track; offscreen pauses via IntersectionObserver; the
     prefers-reduced-motion path in styles.css stops the loop and keeps the
     strip horizontally scrollable. ── */
function MarqueeStrip() {
  const { lang } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(true);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      const entry = entries[0];
      if (entry) setInView(entry.isIntersecting);
    }, { threshold: 0.01 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const tags = [
    T(lang, '층별 동선 지도', 'Qavatma-qavat marshrut'),
    T(lang, '기스주의', 'Tirnalishdan ehtiyot'),
    T(lang, 'Wax 세차', 'Mum (Wax) yuvish'),
    T(lang, '전체유리', 'Barcha oynalar'),
    T(lang, '하단 신경', "Pastki qismga e'tibor"),
    T(lang, '휠 집중', "Diskalarga alohida e'tibor"),
    T(lang, '스티커', 'Stiker / ruxsatnoma'),
    T(lang, '배차 합치기', "Marshrutga qo'shish"),
    T(lang, 'Telegram Bot', 'Telegram bot'),
  ];

  // four identical copies; the track slides exactly one copy (-25%) per loop so it repeats seamlessly
  const copy = (key: string, dup: boolean) => (
    <ul key={key} className={cls('flex shrink-0 items-center whitespace-nowrap', dup && 'np-marquee-dup')} aria-hidden={dup || undefined}>
      {tags.map((x) => (
        <li key={x} className="flex shrink-0 items-center py-3">
          <span className="inline-flex items-center gap-1.5 px-4 text-[12.5px] font-semibold leading-[18px] text-ink2 sm:px-6">
            <CheckCircle2 size={12} className="shrink-0 text-accent" aria-hidden /> {x}
          </span>
          <span className="h-3.5 w-px shrink-0 bg-hairline" aria-hidden />
        </li>
      ))}
    </ul>
  );

  return (
    <div className="border-y border-hairline bg-card" data-testid="landing-marquee-strip">
      <div ref={ref} className="np-marquee relative overflow-hidden">
        <div
          data-testid="landing-marquee-track"
          className={cls(
            'np-marquee-track flex w-max items-center whitespace-nowrap hover:[animation-play-state:paused]',
            !inView && 'np-marquee-paused',
          )}
        >
          {copy('m1', false)}
          {copy('m2', true)}
          {copy('m3', true)}
          {copy('m4', true)}
        </div>
      </div>
    </div>
  );
}

function FeatureShell({ badge, icon, title, desc, children, testId }: { badge: string; icon: React.ReactNode; title: string; desc: string; children: React.ReactNode; testId?: string }) {
  return (
    <div className="card card-lift flex h-full flex-col gap-3 p-4 sm:p-5" data-testid={testId}>
      <div className="flex items-center gap-2">
        <span className="grid h-9 w-9 place-items-center rounded-[12px] bg-accentSoft text-accent">{icon}</span>
        <span className="text-[12px] font-semibold text-accent">{badge}</span>
      </div>
      <div>
        <h3 className="t-headline">{title}</h3>
        <p className="t-secondary pretty mt-1 text-ink2">{desc}</p>
      </div>
      <div className="mt-auto">{children}</div>
    </div>
  );
}

/* ── interactive hero HUD preview (tap Done → next car) ── */
const PREVIEW_CARS = [
  { floor: 'B5', pillar: 'A04', plate: '4483', model: 'BMW 5 · Black', tagKo: '기스주의', tagUz: 'Tirnalish xavfi', tone: 'bad', eta: '12m' },
  { floor: 'B5', pillar: 'B19', plate: '7000', model: 'Grandeur · White', tagKo: 'Wax 세차', tagUz: 'Mum (Wax) yuvish', tone: 'warn', eta: '18m' },
  { floor: 'B4', pillar: 'F69', plate: '4483', model: 'BMW 5 · Black', tagKo: '전체유리', tagUz: 'Barcha oynalar', tone: 'blue', eta: '14m' },
  { floor: 'B4', pillar: 'C23', plate: '5721', model: 'Sonata · Grey', tagKo: '휠 집중', tagUz: "Disklarga alohida e'tibor", tone: 'blue', eta: '16m' },
  { floor: 'B3', pillar: 'D15', plate: '9027', model: 'K5 · Blue', tagKo: '스티커', tagUz: 'Stiker / Ruxsatnoma', tone: 'grey', eta: '13m' },
];

function HeroHudPreview() {
  const { lang } = useApp();
  const { theme } = useTheme();
  const light = theme === 'light';
  const reduce = useReducedMotion();
  const [idx, setIdx] = useState(0);
  const [done, setDone] = useState(0);
  const car = PREVIEW_CARS[idx % PREVIEW_CARS.length];
  const total = PREVIEW_CARS.length;
  const next = () => { setIdx((v) => (v + 1) % total); setDone((d) => Math.min(total, d + 1)); };

  const toneCls = light
    ? (car.tone === 'bad' ? 'bg-[#BE123C]/10 text-[#BE123C]' : car.tone === 'warn' ? 'bg-[#92400E]/10 text-[#92400E]' : car.tone === 'blue' ? 'bg-accentSoft text-accent' : 'bg-inset text-ink2')
    : (car.tone === 'bad' ? 'bg-[#F43F5E]/15 text-[#FB7185]' : car.tone === 'warn' ? 'bg-[#F59E0B]/15 text-[#F59E0B]' : car.tone === 'blue' ? 'bg-[#10E5A3]/15 text-[#10E5A3]' : 'bg-white/10 text-white/75');

  return (
    <div className="relative mx-auto w-full max-w-[420px]" data-testid="hero-hud-preview">
      <div className={cls('relative overflow-hidden rounded-[28px] border p-4 sm:p-5', light
        ? 'border-hairline bg-white text-[#0F172A] shadow-[0_30px_70px_-30px_rgba(15,23,42,.28)]'
        : 'border-white/20 bg-[#0E151E] text-white shadow-[0_30px_70px_-24px_rgba(0,0,0,.8)]')}>
        <div className="flex items-center justify-between">
          <span className={cls('inline-flex items-center gap-1.5 text-[11.5px] font-semibold', light ? 'text-accent' : 'text-[#10E5A3]')}>
            <span className={cls('inline-block h-1.5 w-1.5 rounded-full', light ? 'bg-accent' : 'bg-[#10E5A3]')} /> {T(lang, '다음 차량', 'Keyingi mashina')}
          </span>
          <span className={cls('num rounded-full px-2.5 py-1 text-[11px] font-bold', light ? 'bg-inset text-ink2' : 'bg-white/10 text-white/80')}>{done}/{total}</span>
        </div>

        <motion.div
          key={idx}
          initial={reduce ? false : { opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 420, damping: 30, mass: 0.7 }}
        >
          <div className="mt-3 flex items-end gap-2.5">
            <span className={cls('num text-[40px] font-bold leading-none tracking-[-0.04em] sm:text-[44px]', light ? 'text-accent' : 'text-[#10E5A3]')}>{car.floor} · {car.pillar}</span>
          </div>
          <div className="num mt-1 text-[56px] font-bold leading-[0.95] tracking-[-0.05em] sm:text-[64px]">{car.plate}</div>
        </motion.div>

        <div className={cls('mt-3 flex items-center gap-2 rounded-2xl border px-3 py-2.5', light ? 'border-hairline bg-inset' : 'border-white/10 bg-white/5')}>
          <Car size={14} className={cls('shrink-0', light ? 'text-accent' : 'text-[#10E5A3]')} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-bold">{car.model}</div>
            <div className={cls('text-[11px]', light ? 'text-ink2' : 'text-white/60')}>{T(lang, '차량 기억에서 자동 표시', 'Mashina xotirasidan avtomatik')}</div>
          </div>
          <Check size={14} className={cls(light ? 'text-accent' : 'text-[#10E5A3]')} />
        </div>

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          <span className={cls('chip', toneCls)}>
            <span lang="ko">{car.tagKo}</span>
            {lang === 'uz' && <span>· {car.tagUz}</span>}
          </span>
          <span className={cls('chip', light ? 'bg-inset text-ink2' : 'bg-white/10 text-white/70')}><Gauge size={12} /> ≈ {car.eta}</span>
        </div>

        {/* mini floor strip */}
        <div className="mt-3 grid grid-cols-5 gap-1.5">
          {['B5', 'B4', 'B3', 'B2', 'B1'].map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => {
                const i = PREVIEW_CARS.findIndex((c) => c.floor === f);
                if (i >= 0) setIdx(i);
              }}
              className={cls('tap min-h-[44px] rounded-xl border px-1 py-1.5 text-center', f === car.floor
                ? (light ? 'border-accent bg-accentSoft text-accent' : 'border-[#10E5A3] bg-[#10E5A3]/20 text-[#7DD3FC]')
                : (light ? 'border-hairline bg-white text-ink2' : 'border-white/10 bg-white/5 text-white/55'))}
            >
              <span className="num block text-[12px] font-bold leading-none">{f}</span>
              <span className="mt-1 block text-[9px] leading-none">{PREVIEW_CARS.filter((c) => c.floor === f).length} {T(lang, '대', 'ta')}</span>
            </button>
          ))}
        </div>

        <SpringButton
          type="button"
          data-testid="preview-done"
          onClick={next}
          reduce={reduce}
          className={cls('mt-3 flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl text-[16px] font-bold', light
            ? 'bg-accent text-white shadow-[0_10px_24px_-12px_rgba(4,120,87,.8)]'
            : 'bg-[#10E5A3] text-[#06201F] shadow-[0_10px_24px_-12px_rgba(16,229,163,.85)]')}
        >
          <CheckCircle2 size={18} /> {T(lang, '완료 → 다음 차', 'Bajarildi → Keyingi')}
        </SpringButton>
        <p className={cls('mt-2 text-center text-[11px]', light ? 'text-ink2' : 'text-white/60')}>{T(lang, '눌러서 체험해 보세요 — 실제 앱과 같은 흐름.', 'Bosing va sinang — ilovadagidek ishlaydi.')}</p>
      </div>
    </div>
  );
}

/* ── bento demos ── */
function BentoMapDemo() {
  const { lang } = useApp();
  const { theme } = useTheme();
  const light = theme === 'light';
  const [floor, setFloor] = useState('B5');
  const floors: Record<string, Array<{ code: string; plate: string; status: 'next' | 'queued' | 'done' }>> = {
    B5: [{ code: 'A04', plate: '4483', status: 'next' }, { code: 'B19', plate: '7000', status: 'queued' }, { code: 'A22', plate: '3824', status: 'done' }],
    B4: [{ code: 'F69', plate: '4483', status: 'next' }, { code: 'C23', plate: '5721', status: 'queued' }, { code: 'F60', plate: '1120', status: 'queued' }],
    B3: [{ code: 'C08', plate: '9027', status: 'queued' }],
    B2: [{ code: 'E03', plate: '6634', status: 'queued' }],
    B1: [{ code: 'A11', plate: '7719', status: 'queued' }],
  };
  const zones = ['A', 'B', 'C', 'D', 'E', 'F'];
  return (
    <div className="card-inset p-3" data-testid="bento-map">
      <div className="mb-2 flex gap-1.5 overflow-x-auto scrollbar-none">
        {Object.keys(floors).map((f) => (
          <button
            key={f}
            type="button"
            data-testid={`bento-floor-${f}`}
            onClick={() => setFloor(f)}
            className={cls('tap min-h-[44px] min-w-[52px] shrink-0 rounded-[13px] border px-2.5 py-1.5 text-center', floor === f ? 'border-accent bg-accent text-white' : 'border-hairline bg-card text-ink')}
          >
            <span className="num block text-[13px] font-bold leading-none">{f}</span>
            <span className={cls('num mt-0.5 block text-[9.5px] leading-none', floor === f ? 'on-accent-sub' : 'opacity-70')}>{floors[f].length}{T(lang, '대', ' ta')}</span>
          </button>
        ))}
      </div>
      <div className={cls('relative overflow-hidden rounded-[16px] border border-hairline p-3', light ? 'bg-[#E9EFF5]' : 'bg-[#0C121C]')}>
        <div className="grid grid-cols-3 gap-2 lg:grid-cols-6">
          {zones.map((z) => (
            <div key={z} className={cls('relative flex h-[74px] flex-col justify-between rounded-[10px] border p-1.5', light ? 'border-[#0284C7]/30 bg-[#E0F2FE]' : 'border-[#38BDF8]/40 bg-[#0E2B3B]')}>
              <span className={cls('text-[13px] font-bold', light ? 'text-[#0369A1]' : 'text-[#7DD3FC]')}>{z}</span>
              <div className="flex flex-wrap gap-1">
                {floors[floor].filter((j) => j.code[0] === z).map((j) => (
                  <span
                    key={j.code}
                    className={cls(
                      'inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[9.5px] font-bold',
                      j.status === 'next'
                        ? (light ? 'bg-accent text-white shadow-[0_0_0_3px_rgba(4,120,87,.22)]' : 'bg-[#10E5A3] text-[#04201F] shadow-[0_0_0_3px_rgba(16,229,163,.28)]')
                        : j.status === 'done'
                          ? (light ? 'bg-accentSoft text-accent' : 'bg-[#10E5A3]/25 text-[#9FE8C4]')
                          : (light ? 'border border-hairline bg-white text-ink2' : 'bg-white/10 text-white/80'),
                    )}
                  >
                    <span className="shrink-0">{j.code}</span><span>{j.plate}</span>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className={cls('mt-2 flex items-center justify-between text-[10.5px]', light ? 'text-ink2' : 'text-white/60')}>
          <span className="inline-flex items-center gap-1"><Navigation size={12} className={light ? 'text-route' : 'text-[#38BDF8]'} /> {T(lang, '추천 동선: A04 → B19 → A22', 'Marshrut: A04 → B19 → A22')}</span>
          <span className="inline-flex items-center gap-1"><CircleDot size={12} className={light ? 'text-route' : 'text-[#38BDF8]'} /> {T(lang, '내 위치', 'Mening joyim')}</span>
        </div>
      </div>
    </div>
  );
}

function CarMemoryDemo() {
  const { lang } = useApp();
  const [q, setQ] = useState('4483');
  const cars: Record<string, { model: string; color: string; note: string; scratch: boolean }> = {
    '4483': { model: 'BMW 5', color: 'Black', note: T(lang, '엘리베이터 옆 · 뒤 범퍼 미세 기스', 'Lift yonida · orqa bamperda kichik tirnalish'), scratch: true },
    '7000': { model: 'Grandeur', color: 'White', note: T(lang, '램프 입구 근처', 'Rampa kirishida'), scratch: false },
    '3824': { model: 'Kia K5', color: 'Grey', note: T(lang, '기둥 옆 · 좁음', 'Ustun yonida · tor'), scratch: false },
  };
  const key = Object.keys(cars).find((k) => k.includes(q.replace(/[^0-9]/g, '')) || q.replace(/[^0-9]/g, '').includes(k)) || (q ? '' : '4483');
  const car = key ? cars[key] : null;
  return (
    <div className="card-inset p-3" data-testid="bento-memory">
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        inputMode="numeric"
        className="num field text-center text-[22px] font-bold tracking-[0.12em]"
        aria-label={lang === 'ko' ? '번호판 뒤 4자리' : 'Davlat raqamining oxirgi 4 xonasi'}
        maxLength={4}
      />
      <div className="mt-2 min-h-[92px] rounded-[16px] border border-hairline bg-card p-3">
        {car ? (
          <>
            <div className="flex items-center justify-between">
              <span className="t-headline">{car.model}</span>
              <span className="chip chip-grey">{car.color}</span>
            </div>
            <p className="t-caption mt-1.5 text-ink2">{car.note}</p>
            {car.scratch && <span className="chip chip-bad mt-2"><TriangleAlert size={12} /> {T(lang, '기스주의 · Tirnalish xavfi', 'Tirnalish xavfi')}</span>}
          </>
        ) : (
          <p className="t-caption pt-5 text-center text-ink3">{T(lang, '뒤 4자리를 입력해 보세요 (예: 4483)', 'Oxirgi 4 xonani yozing (masalan: 4483)')}</p>
        )}
      </div>
      <div className="mt-2 flex gap-1.5">
        {['4483', '7000', '3824'].map((p) => (
          <button key={p} type="button" onClick={() => setQ(p)} className="chip chip-grey tap min-h-[44px] px-3">{p}</button>
        ))}
      </div>
    </div>
  );
}

function MergeDemo() {
  const { lang } = useApp();
  const [step, setStep] = useState(0);
  const lines = ['5층 -> 이거하고 1층 go', '5층 D12 9090 기스주의', '1층 C07 5512 Wax 세차'];
  return (
    <div className="card-inset p-3" data-testid="bento-merge">
      <div className="rounded-[13px] border border-hairline bg-card p-3 font-mono text-[11.5px] leading-[18px] text-ink2">
        {lines.slice(0, step + 1).map((l) => <div key={l}>{l}</div>)}
        {step === 0 && <div className="text-ink3">…</div>}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button type="button" data-testid="bento-merge-next" onClick={() => setStep((s) => Math.min(lines.length, s + 1))} className="btn-ghost !min-h-[44px]">
          <Merge size={14} /> {step >= lines.length ? T(lang, '완료', 'Tayyor') : T(lang, '붙여넣기', 'Qo‘yish')}
        </button>
        <span className="t-caption ml-auto text-ink3">{T(lang, '완료된 차는 그대로', 'Bajarilganlar tegmasdan')}</span>
      </div>
      <div className="mt-2 space-y-1.5">
        {step >= lines.length ? (
          <>
            <div className="flex items-center gap-2 rounded-xl border border-good/30 bg-goodSoft px-2.5 py-2 text-[11.5px] font-semibold text-good"><CheckCircle2 size={12} /> B5 D12 · 9090 · {T(lang, '+1대 추가', '+1 mashina')}</div>
            <div className="flex items-center gap-2 rounded-xl border border-good/30 bg-goodSoft px-2.5 py-2 text-[11.5px] font-semibold text-good"><CheckCircle2 size={12} /> B1 C07 · 5512 · Wax · {T(lang, '+1대 추가', '+1 mashina')}</div>
            <div className="t-caption text-ink3">{T(lang, '이미 완료된 4483(B5 A04)은 그대로 유지', 'Bajarilgan 4483 (B5 A04) o‘zgarmadi')}</div>
          </>
        ) : (
          <div className="t-caption text-ink3">{T(lang, '새 카톡 → 남은 동선만 다시 정렬.', 'Yangi xabar → faqat qolgan marshrut qayta tartibda.')}</div>
        )}
      </div>
    </div>
  );
}

function OfflineDemo() {
  const { lang } = useApp();
  const [off, setOff] = useState(true);
  const [queued, setQueued] = useState(1);
  return (
    <div className="card-inset p-3" data-testid="bento-offline">
      <div className="flex items-center justify-between">
        <span className={cls('chip', off ? 'chip-warn' : 'chip-good')}>
          {off ? <><WifiOff size={12} /> {T(lang, `오프라인 · 대기 ${queued}`, `Oflayn · navbat ${queued}`)}</> : <><CheckCircle2 size={12} /> {T(lang, '온라인 · 동기화됨', 'Onlayn · sinxron')}</>}
        </span>
        <button type="button" data-testid="bento-offline-toggle" onClick={() => { setOff((v) => !v); if (off) setQueued(0); }} className="btn-ghost !min-h-[44px] text-[12px]">
          {off ? T(lang, '신호 켜기', 'Signalni yoqish') : T(lang, '끊기', 'Uzish')}
        </button>
      </div>
      <div className="mt-2.5 space-y-1.5">
        {[ T(lang, 'B5 A04 4483 · 완료', 'B5 A04 4483 · Bajarildi'), T(lang, '사진 (전) · 2.1 MB', 'Rasm (oldin) · 2.1 MB'), T(lang, '메모 · 기스주의', 'Izoh · Tirnalish xavfi') ].map((row, i) => (
          <div key={row} className={cls('flex items-center justify-between rounded-xl border px-2.5 py-2 text-[11.5px] font-semibold', off ? 'border-hairline bg-card text-ink2' : 'border-good/30 bg-goodSoft text-good')}>
            <span className="num truncate">{row}</span>
            <span>{off ? <span className="num rounded-full bg-inset px-1.5 text-[10.5px] font-bold text-warn">{i + 1}</span> : <Check size={12} />}</span>
          </div>
        ))}
      </div>
      <div className="bar mt-2.5"><i style={{ width: off ? `${34 + queued * 20}%` : '100%' }} /></div>
    </div>
  );
}

function TelegramMini() {
  const { lang } = useApp();
  return (
    <div className="card-inset p-3 font-mono text-[11px] leading-[17px]" data-testid="bento-telegram">
      <div className="rounded-xl rounded-bl-sm bg-card px-2.5 py-2 text-ink2"><span className="font-bold text-accent">/today</span> → B5 · A04 · 4483</div>
      <div className="mt-1.5 rounded-xl rounded-bl-sm bg-card px-2.5 py-2 text-ink2"><span className="font-bold text-accent">/cars 4483</span> → BMW 5 · Black</div>
      <div className="mt-1.5 ml-auto w-fit rounded-xl rounded-br-sm bg-accent px-2.5 py-2 text-white">{T(lang, '완료', 'Bajarildi')}</div>
    </div>
  );
}

function TelegramChatMock() {
  const { lang } = useApp();
  const rows: Array<{ side: 'in' | 'out'; ko?: string; uz?: string }> = [
    { side: 'in', ko: '/today', uz: '/today' },
    { side: 'out', ko: 'B5 · A04 — 4483\nBMW 5 · Black\n기스주의 · Tirnalish xavfi\n2 / 12 완료 · 10대 남음', uz: 'B5 · A04 — 4483\nBMW 5 · Black\nTirnalish xavfi\n2 / 12 bajarildi · 10 ta qoldi' },
    { side: 'in', ko: '완료', uz: 'Bajarildi' },
    { side: 'out', ko: 'B5 · B19 — 7000\nGrandeur · White\nWax 세차 · Mum (Wax) yuvish', uz: 'B5 · B19 — 7000\nGrandeur · White\nMum (Wax) yuvish' },
  ];
  return (
    <div className="mx-auto w-full max-w-[360px] overflow-hidden rounded-[26px] border border-hairline bg-card shadow-lift" data-testid="telegram-preview">
      <div className="flex items-center gap-2.5 border-b border-hairline bg-inset px-3.5 py-3">
        <span className="grid h-9 w-9 place-items-center rounded-full bg-accent text-white"><Send size={16} /></span>
        <div>
          <div className="text-[13.5px] font-bold leading-tight">NightOps Bot</div>
          <div className="t-caption text-accent">@nightops_uz_bot</div>
        </div>
      </div>
      <div className="space-y-2 bg-canvas p-3.5">
        {rows.map((r, i) => (
          <div key={i} className={cls('max-w-[86%] whitespace-pre-line rounded-2xl px-3 py-2 text-[12px] leading-[17px]', r.side === 'in' ? 'ml-auto rounded-br-sm bg-accent text-white' : 'rounded-bl-sm border border-hairline bg-card text-ink')}>
            <span lang={lang === 'ko' ? 'ko' : undefined}>{lang === 'ko' ? r.ko : r.uz}</span>
          </div>
        ))}
        <div className="flex gap-1.5">
          <span className="chip chip-blue">{T(lang, '완료', 'Bajarildi')}</span>
          <span className="chip chip-grey">{T(lang, '새로고침', 'Yangilash')}</span>
        </div>
      </div>
    </div>
  );
}

/* ── brand glyphs ── */
function GoogleGlyph({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8Z" />
      <path fill="#34A853" d="M12 24c3.2 0 6-.9 8-2.8l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.3 14.4a7.2 7.2 0 0 1 0-4.7V6.6H1.3a12 12 0 0 0 0 10.8l4-3Z" />
      <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3c.9-2.8 3.6-4.8 6.7-4.8Z" />
    </svg>
  );
}
export function KakaoGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <rect width="24" height="24" rx="7" fill="#FEE500" />
      <path fill="#191600" d="M12 5.5c-3.6 0-6.5 2.3-6.5 5.2 0 1.8 1.1 3.4 2.9 4.4l-.7 2.3c-.1.3.2.5.4.3l2.7-1.8c.4.1.8.1 1.2.1 3.6 0 6.5-2.3 6.5-5.2S15.6 5.5 12 5.5Z" />
    </svg>
  );
}
export function TelegramGlyph({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <circle cx="12" cy="12" r="11" fill="#2AABEE" />
      <path fill="#fff" d="M6.2 11.8l9.7-3.8c.5-.2.9.1.8.9l-1.6 7.7c-.1.5-.4.6-.9.4l-2.6-1.9-1.3 1.2c-.1.1-.3.3-.6.3l.2-2.7 4.9-4.4c.2-.2 0-.3-.3-.1l-6 3.8-2.6-.8c-.6-.2-.6-.5.3-.6Z" />
    </svg>
  );
}
