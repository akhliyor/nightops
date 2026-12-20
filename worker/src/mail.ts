/**
 * NightOps transactional mail — Brevo only, with a truthful `mail_not_configured` answer when the
 * sender is not set up. Used for the 6-digit email sign-in / account-link codes.
 */
export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export type MailResult = { ok: true; via: 'brevo' } | { ok: false; reason: 'mail_not_configured' | 'mail_send_failed' };

export const NIGHTSOPS_APP_URL = 'https://nightops.useclasspilot.com';

type MailEnv = { BREVO_API_KEY?: string; MAIL_FROM?: string };

export const mailConfigured = (env: MailEnv): boolean => Boolean(env.MAIL_FROM && env.BREVO_API_KEY);

export async function sendMail(env: MailEnv, msg: MailMessage): Promise<MailResult> {
  if (!mailConfigured(env)) return { ok: false, reason: 'mail_not_configured' };
  const from = String(env.MAIL_FROM).trim();
  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': env.BREVO_API_KEY!, 'content-type': 'application/json' },
      body: JSON.stringify({
        sender: { name: 'NightOps', email: from },
        to: [{ email: msg.to }],
        subject: msg.subject,
        htmlContent: msg.html,
        textContent: msg.text,
      }),
    });
    // The provider body can echo recipient data, so it is never surfaced.
    if (!res.ok) return { ok: false, reason: 'mail_send_failed' };
    return { ok: true, via: 'brevo' };
  } catch {
    return { ok: false, reason: 'mail_send_failed' };
  }
}

/** 6-digit verification code mail — Uzbek and Korean side by side, table layout, no external assets. */
export function verificationCodeEmail(code: string, purpose: 'login' | 'link' = 'login'): { subject: string; html: string; text: string } {
  const isLink = purpose === 'link';
  const subject = isLink ? `NightOps — Email ulash kodi: ${code}` : `NightOps — Kirish kodi: ${code}`;
  const titleUz = isLink ? 'Email manzilni ulash' : 'Kirish kodi';
  const titleKo = isLink ? '이메일 연결 인증 코드' : '로그인 인증 코드';
  const leadUz = isLink
    ? 'Quyidagi 6 xonali kodni ilovaga kiriting — NightOps hisobingizga shu email ulangan bo‘ladi. Kod 10 daqiqada amal qiladi.'
    : 'Quyidagi 6 xonali kodni ilovaga kiriting. Kod 10 daqiqada amal qiladi.';
  const leadKo = isLink
    ? '아래 6자리 코드를 앱에 입력하세요 — 이 이메일이 NightOps 계정에 연결됩니다. 10분 후 만료됩니다.'
    : '아래 6자리 코드를 앱에 입력하세요. 10분 후 만료됩니다.';
  const html = `<!doctype html>
<html lang="uz">
  <body style="margin:0;padding:0;background:#0b1220;font-family:Arial,Helvetica,sans-serif;color:#e2e8f0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b1220;padding:32px 12px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#111826;border:1px solid #1f2a3c;border-radius:18px;">
          <tr><td style="padding:26px 28px 0 28px;">
            <div style="font-size:20px;font-weight:bold;letter-spacing:-0.02em;color:#f8fafc;">NightOps</div>
            <div style="font-size:11px;font-weight:bold;letter-spacing:0.08em;color:#34d399;padding-top:4px;">YER OSTI AVTOYUVISH OS</div>
          </td></tr>
          <tr><td style="padding:22px 28px 0 28px;font-size:15px;font-weight:bold;color:#f1f5f9;">${titleUz}</td></tr>
          <tr><td style="padding:2px 28px 0 28px;font-size:13px;color:#94a3b8;">${titleKo}</td></tr>
          <tr><td style="padding:16px 28px 0 28px;">
            <div style="background:#062a22;border:1px solid #0f513f;border-radius:14px;padding:18px 8px;text-align:center;font-size:34px;font-weight:bold;letter-spacing:10px;color:#34d399;font-family:'Courier New',Courier,monospace;">${code}</div>
          </td></tr>
          <tr><td style="padding:20px 28px 0 28px;font-size:14px;line-height:21px;color:#cbd5e1;">
            ${leadUz}<br />
            <span style="color:#94a3b8;">${leadKo}</span>
          </td></tr>
          <tr><td style="padding:10px 28px 0 28px;font-size:13px;line-height:20px;color:#94a3b8;">
            Agar siz soʻramagan boʻlsangiz, bu xatni eʼtiborsiz qoldiring.<br />
            <span>요청하지 않으셨다면 이 이메일을 무시하세요.</span>
          </td></tr>
          <tr><td style="padding:22px 28px 24px 28px;font-size:11px;line-height:17px;color:#64748b;">
            NightOps — Koreya er osti avtoyuvish jamoalari uchun tungi boshqaruv.<br />
            <a href="${NIGHTSOPS_APP_URL}" style="color:#34d399;text-decoration:none;">nightops.useclasspilot.com</a>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
  const text = [
    `NightOps — ${titleUz}: ${code}`,
    '',
    titleKo,
    '',
    `${leadUz} / ${leadKo}`,
    '',
    'Agar siz soʻramagan boʻlsangiz, bu xatni eʼtiborsiz qoldiring. / 요청하지 않으셨다면 이 이메일을 무시하세요.',
    '',
    NIGHTSOPS_APP_URL,
  ].join('\n');
  return { subject, html, text };
}
