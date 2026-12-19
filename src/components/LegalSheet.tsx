import React from 'react';
import { FileText, Info, ShieldCheck } from 'lucide-react';
import { Sheet } from './ui';
import { useApp } from '../lib/store';

export type LegalKind = 'privacy' | 'terms' | 'about';

const T = (lang: 'ko' | 'uz', ko: string, uz: string) => (lang === 'ko' ? ko : uz);

/** Bilingual Privacy Policy / Terms / About sheet (Landing footer + Auth screen). */
export function LegalSheet({ kind, onClose }: { kind: LegalKind | null; onClose: () => void }) {
  const { lang } = useApp();
  const privacy = kind === 'privacy';
  const about = kind === 'about';
  const title = about
    ? T(lang, '회사 소개', 'Biz haqimizda')
    : privacy
      ? T(lang, '개인정보처리방침', 'Maxfiylik siyosati')
      : T(lang, '이용약관', 'Foydalanish shartlari');

  return (
    <Sheet
      open={kind !== null}
      onClose={onClose}
      maxW="max-w-2xl"
      title={
        <span className="inline-flex items-center gap-2" data-testid="legal-sheet-title">
          {about ? <Info size={16} className="text-accent" /> : privacy ? <ShieldCheck size={16} className="text-accent" /> : <FileText size={16} className="text-accent" />}
          {title}
        </span>
      }
    >
      <div className="space-y-5 text-[13.5px] leading-relaxed text-ink2" data-testid={about ? 'legal-about' : privacy ? 'legal-privacy' : 'legal-terms'}>
        {about ? null : (
          <p className="t-caption text-ink3">
            {T(lang, '시행일: 2026년 12월 19일 · NightOps', 'Kuchga kirgan sana: 2026-yil 19-dekabr · NightOps')}
          </p>
        )}

        {about ? (
          <>
            <section className="space-y-2">
              <h3 className="text-[14.5px] font-bold text-ink">{T(lang, '무엇을 하는가', 'Nima qilamiz')}</h3>
              <p>
                {T(
                  lang,
                  'NightOps는 부산과 한국의 아파트·상가 지하주차장에서 일하는 출장 세차팀을 위한 현장 운영 앱입니다. 팀장은 배차·동선·정산을, 팀원은 층별 동선과 차량 기억을 한 손으로 확인합니다.',
                  'NightOps — Busan va Koreya kvartira hamda savdo binolarining yer osti garajlarida ishlaydigan avtoyuvish jamoalari uchun ish jarayoni ilovasi. Menejer topshiriq, marshrut va hisob-kitobni; ishchi qavatma-qavat yo‘l va mashina xotirasini bir qo‘lda ko‘radi.',
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="text-[14.5px] font-bold text-ink">{T(lang, '누구를 위한가', 'Kimlar uchun')}</h3>
              <p>
                {T(
                  lang,
                  '밤새 지하주차장을 오가는 세차 팀원과 팀장님을 위해 만들었습니다. 한국어와 우즈베크어를 함께 지원합니다.',
                  'Tungi smenada yer osti garajlarida ishlaydigan yuvish jamoalari va menejerlar uchun yaratilgan. Koreyscha va o‘zbekcha tillari qo‘llab-quvvatlanadi.',
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="text-[14.5px] font-bold text-ink">{T(lang, '우리의 원칙', 'Tamoyillarimiz')}</h3>
              <p>
                {T(
                  lang,
                  '번호판은 마지막 4자리만 저장하고(개인정보 보호법), 사진은 비공개로 보관하며, 지하 B5에서도 오프라인으로 동작합니다. NightOps는 팀원을 감시하는 도구가 아니라 힘든 야간 작업을 덜어 주는 도구입니다.',
                  'Davlat raqami faqat oxirgi 4 xona saqlanadi (PIPA), rasmlar yopiq saqlanadi va B5 qavatda ham oflayn ishlaydi. NightOps xodimlarni kuzatish vositasi emas — mashaqqatli tungi ishni yengillashtirish vositasi.',
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="text-[14.5px] font-bold text-ink">{T(lang, '연락처', 'Aloqa')}</h3>
              <p>
                {T(
                  lang,
                  '질문이나 제안은 Telegram @nightops_uz_bot으로 보내 주세요. 48시간 이내에 답장합니다.',
                  'Savol va takliflarni Telegram @nightops_uz_bot orqali yuboring. 48 soat ichida javob beramiz.',
                )}
              </p>
            </section>
          </>
        ) : privacy ? (
          <>
            <section className="space-y-2">
              <h3 className="text-[14.5px] font-bold text-ink">{T(lang, '1. 수집하는 정보', '1. Qanday maʼlumotlar saqlanadi')}</h3>
              <p>
                {T(
                  lang,
                  '로그인 계정 정보(이름, 이메일, Google·KakaoTalk·Telegram 제공자 식별자), 워크스페이스 운영 정보(회사·건물명, 팀원 이름, 배차 문자, 작업 메모, 차량 기억, 사진, 메시지), 접속 상태와 언어·테마 설정을 저장합니다.',
                  'Kirish hisobi maʼlumotlari (ism, email, Google·KakaoTalk·Telegram provayder identifikatori), ish maydoni maʼlumotlari (kompaniya·bino nomi, jamoa aʼzolari ismi, topshiriq matni, izohlar, mashina xotirasi, rasmlar, xabarlar) hamda til va mavzu sozlamalari saqlanadi.',
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="text-[14.5px] font-bold text-ink">{T(lang, '2. 차량번호 처리 (개인정보 보호법)', '2. Davlat raqamlarini qayta ishlash (PIPA)')}</h3>
              <p>
                {T(
                  lang,
                  '차량 번호판은 문자를 해석하는 즉시 마지막 4자리만 남기고 절단되며, 원본 배차 문자는 저장 전에 마스킹됩니다. 차량 기억은 마지막 4자리 키로만 저장되고, Telegram 알림에는 번호판을 절대 싣지 않으며 층·기둥 정보만 전송합니다.',
                  'Davlat raqami matn o‘qilishi bilan darhol faqat oxirgi 4 xonasigacha qisqartiriladi va asl topshiriq matni saqlashdan oldin yashiriladi. Mashina xotirasi faqat oxirgi 4 xona kaliti bilan saqlanadi; Telegram xabarlarida raqam hech qachon yuborilmaydi — faqat qavat va ustun ko‘rsatiladi.',
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="text-[14.5px] font-bold text-ink">{T(lang, '3. 사진·접근 격리', '3. Rasmlar va kirish izolyatsiyasi')}</h3>
              <p>
                {T(
                  lang,
                  '작업 사진은 비공개 저장소(R2)에 보관되어 해당 회사·건물 세션으로만 열람할 수 있으며 공개 링크가 없습니다. 모든 데이터는 회사·건물 단위로 격리되고, 작업자는 본인 및 공용 대기 차량만 볼 수 있습니다.',
                  'Ish rasmlari yopiq saqlash joyida (R2) turadi va faqat tegishli kompaniya·bino sessiyasi orqali ko‘riladi; ochiq havolalar yo‘q. Barcha maʼlumotlar kompaniya·bino darajasida izolyatsiya qilingan, ishchi faqat o‘zi va umumiy navbatdagi mashinalarni ko‘radi.',
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="text-[14.5px] font-bold text-ink">{T(lang, '4. 제3자 제공·보관', '4. Uchinchi tomonlar va saqlash')}</h3>
              <p>
                {T(
                  lang,
                  '개인정보를 판매하지 않습니다. 데이터는 Cloudflare(D1·R2)에 저장되며, 로그인을 위해 Google·KakaoTalk·Telegram 인증만 사용합니다. 로그아웃 시 세션 토큰이 즉시 삭제됩니다.',
                  'Maʼlumotlar sotilmaydi. Ular Cloudflare (D1·R2) da saqlanadi; kirish uchun faqat Google·KakaoTalk·Telegram autentifikatsiyasi ishlatiladi. Chiqishda sessiya tokeni darhol o‘chiriladi.',
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="text-[14.5px] font-bold text-ink">{T(lang, '5. 열람·삭제 요청', '5. Koʻrish va oʻchirish')}</h3>
              <p>
                {T(
                  lang,
                  '소속 워크스페이스 관리자를 통해 정보 열람·정정·삭제를 요청할 수 있으며, 앱 설정에서 계정 연결을 해제하거나 로그아웃할 수 있습니다.',
                  'Maʼlumotni ko‘rish, tuzatish yoki o‘chirishni ish maydoni menejeri orqali so‘rash mumkin; sozlamalarda hisobni uzish yoki chiqish ham mumkin.',
                )}
              </p>
            </section>
          </>
        ) : (
          <>
            <section className="space-y-2">
              <h3 className="text-[14.5px] font-bold text-ink">{T(lang, '1. 서비스', '1. Xizmat')}</h3>
              <p>
                {T(
                  lang,
                  'NightOps는 지하 출장 세차팀을 위한 배차·동선·차량 기억·사진·리포트 도구입니다. 계정과 워크스페이스는 회사·건물 단위로 격리됩니다.',
                  'NightOps yer osti avtoyuvish jamoalari uchun topshiriq, marshrut, mashina xotirasi, rasm va hisobot vositasidir. Hisob va ish maydonlari kompaniya·bino darajasida ajratiladi.',
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="text-[14.5px] font-bold text-ink">{T(lang, '2. 고용관계 없음', '2. Mehnat munosabati yoʻq')}</h3>
              <p>
                {T(
                  lang,
                  'NightOps는 고용주·파견 사업자·중개자가 아니며, 운영사와 팀원·거래처 사이에 어떤 고용계약도 체결하지 않습니다. 급여·출퇴근·정산 내보내기는 계산 편의를 위한 기능일 뿐이며, 임금·보험·세무 등 법적 의무는 각 회사와 팀에 있습니다.',
                  'NightOps ish beruvchi, yollash agentligi yoki vositachi emas va hech qanday mehnat shartnomasini tuzmaydi. Davomat, oylik va hisob-kitob eksporti faqat hisoblash uchun yordamchi vosita; ish haqi, sug‘urta va soliq majburiyatlari kompaniya va jamoaning o‘zida.',
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="text-[14.5px] font-bold text-ink">{T(lang, '3. AI 고지', '3. AI haqida ogohlantirish')}</h3>
              <p>
                {T(
                  lang,
                  'NightOps AI의 답변, 사진·파일 차량 추출, 번역, 읽어주기(TTS)는 자동 시스템이 생성하며 오류나 누락이 있을 수 있습니다. 차량번호·위치·안내문은 실제와 대조해 확인하세요. AI 출력은 법률·노무·안전 자문이 아닙니다.',
                  'NightOps AI javoblari, rasm·fayldan mashina ajratish, tarjima va ovozli o‘qish avtomatik tizim tomonidan yaratiladi va xato yoki kamchilik bo‘lishi mumkin. Mashina raqami, joyi va xabarnomalarni har doim tekshiring. AI natijasi huquqiy·mehnat·xavfsizlik maslahati emas.',
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="text-[14.5px] font-bold text-ink">{T(lang, '4. 사용자 책임', '4. Foydalanuvchi masʼuliyati')}</h3>
              <p>
                {T(
                  lang,
                  '사용자는 번호판·사진 등 개인정보를 관련 법령(개인정보 보호법 등)에 맞게 수집·이용해야 하며, 계정을 타인에게 넘기거나 서비스를 오용해서는 안 됩니다.',
                  'Foydalanuvchi davlat raqami va rasmlar kabi maʼlumotlarni amaldagi qonunlarga (PIPA) mos yig‘ishi va ishlatishi shart; hisobni boshqasiga bermaslik va xizmatdan suiisteʼmol qilmaslik talab etiladi.',
                )}
              </p>
            </section>

            <section className="space-y-2">
              <h3 className="text-[14.5px] font-bold text-ink">{T(lang, '5. 변경·중단', '5. Oʻzgartirish va toʻxtatish')}</h3>
              <p>
                {T(
                  lang,
                  '약관과 기능은 사전 안내 후 변경될 수 있으며, 운영상 필요 시 서비스가 일시 중단될 수 있습니다. 변경된 내용은 이 화면에 게시됩니다.',
                  'Shartlar va funksiyalar oldindan xabar bilan o‘zgarishi, xizmat vaqtincha to‘xtatilishi mumkin. O‘zgarishlar shu sahifada e’lon qilinadi.',
                )}
              </p>
            </section>
          </>
        )}

        <div className="hairline" />
        <p className="t-caption text-ink3">
          {T(lang, '문의: 소속 워크스페이스 관리자 · NightOps', 'Aloqa: ish maydoni menejeri · NightOps')}
        </p>
      </div>
    </Sheet>
  );
}
