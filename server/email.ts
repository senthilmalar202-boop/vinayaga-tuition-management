import nodemailer from 'nodemailer';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanEnv(val?: string): string {
  const trimmed = (val || '').trim();
  if (!trimmed || trimmed.startsWith('MY_')) return '';
  return trimmed;
}

export function isEmailConfigured(): boolean {
  return Boolean(
    cleanEnv(process.env.SMTP_HOST) &&
      cleanEnv(process.env.SMTP_USER) &&
      cleanEnv(process.env.SMTP_PASS)
  );
}

export interface AdminNotificationEmailPayload {
  subject: string;
  heading: string;
  details: Array<{ label: string; value: string }>;
  messageBody?: string;
}

export async function sendAdminInquiryEmail(
  payload: AdminNotificationEmailPayload,
  fallbackAdminEmail = 'darsin.2501028@srec.ac.in'
): Promise<{ sent: boolean; configured: boolean }> {
  const host = cleanEnv(process.env.SMTP_HOST);
  const user = cleanEnv(process.env.SMTP_USER);
  const pass = cleanEnv(process.env.SMTP_PASS);
  if (!host || !user || !pass) {
    return { sent: false, configured: false };
  }

  const port = Number(process.env.SMTP_PORT || 587) || 587;
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const from = cleanEnv(process.env.SMTP_FROM) || user;
  const to = cleanEnv(process.env.ADMIN_NOTIFICATION_EMAIL) || fallbackAdminEmail;

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  });

  const rowsHtml = payload.details
    .map(
      (d) =>
        `<tr>
          <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-weight:600;color:#0F2347;width:160px;">${escapeHtml(d.label)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#334155;">${escapeHtml(d.value || '-')}</td>
        </tr>`
    )
    .join('');

  const messageHtml = payload.messageBody
    ? `<div style="margin-top:16px;padding:12px 14px;background:#FFFDF7;border:1px solid #F5B700;border-radius:8px;color:#0F2347;">
        <strong>Message:</strong><br/>${escapeHtml(payload.messageBody).replace(/\n/g, '<br/>')}
       </div>`
    : '';

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <div style="background:#0F2347;color:#ffffff;padding:16px 20px;">
        <h2 style="margin:0;font-size:18px;color:#F5B700;">VINAYAGA TUITION</h2>
        <p style="margin:4px 0 0;font-size:13px;color:#e2e8f0;">${escapeHtml(payload.heading)}</p>
      </div>
      <div style="padding:20px;background:#ffffff;">
        <table style="width:100%;border-collapse:collapse;font-size:14px;">
          ${rowsHtml}
        </table>
        ${messageHtml}
        <p style="margin-top:20px;font-size:12px;color:#64748b;">
          Sent automatically from VINAYAGA TUITION Portal · Managed by DIVYABHARATHI MAHENDRAN
        </p>
      </div>
    </div>
  `;

  const textLines = [
    'VINAYAGA TUITION',
    payload.heading,
    '',
    ...payload.details.map((d) => `${d.label}: ${d.value || '-'}`),
    ...(payload.messageBody ? ['', 'Message:', payload.messageBody] : []),
  ];

  try {
    await transporter.sendMail({
      from,
      to,
      subject: payload.subject,
      text: textLines.join('\n'),
      html,
    });
    return { sent: true, configured: true };
  } catch (err) {
    console.error('Optional SMTP notification failed:', err instanceof Error ? err.message : err);
    return { sent: false, configured: true };
  }
}
