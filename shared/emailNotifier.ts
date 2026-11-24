import { SUPERADMIN_EMAIL } from './firebaseAuthVerify.ts';
import type { CloneProject } from '../src/types/clone.ts';

export interface EmailDispatchResult {
  status: 'sent' | 'inbox-only' | 'failed';
  recipient: string;
  detail: string;
}

export async function notifySuperadminPackageReady(params: {
  project: CloneProject;
  zipBytes: number;
  createdByEmail: string;
  resendApiKey?: string;
  resendFromEmail?: string;
  emailWebhookUrl?: string;
  appUrl?: string;
}): Promise<EmailDispatchResult> {
  const {
    project,
    zipBytes,
    createdByEmail,
    resendApiKey,
    resendFromEmail,
    emailWebhookUrl,
    appUrl,
  } = params;

  const sizeKb = Math.max(1, Math.round(zipBytes / 1024));
  const subject = `[Repokit] Gói cài đặt mới hoàn tất: ${project.sourceMeta.title}`;
  const htmlBody = `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:600px;color:#0f172a;line-height:1.6;">
      <h2 style="margin:0 0 12px;">Gói cài đặt clone đã sẵn sàng trên Backend</h2>
      <p>Hệ thống vừa đóng gói hoàn chỉnh gói cài đặt AI Studio cho dự án sau:</p>
      <table style="width:100%;border-collapse:collapse;margin:16px 0;font-size:13px;">
        <tr><td style="padding:6px 0;color:#64748b;">Tên dự án</td><td style="padding:6px 0;font-weight:600;">${escapeHtml(project.sourceMeta.title)}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b;">Loại nguồn</td><td style="padding:6px 0;">${project.sourceMeta.detectedKind === 'android' ? 'Android (CH Play)' : 'Website'}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b;">URL nguồn</td><td style="padding:6px 0;">${escapeHtml(project.sourceMeta.sourceUrl)}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b;">Module Slug</td><td style="padding:6px 0;font-family:monospace;">${escapeHtml(project.integrationModuleSlug)}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b;">Kích thước gói (.zip)</td><td style="padding:6px 0;">${sizeKb} KB (${project.files.length} tệp nguồn)</td></tr>
        <tr><td style="padding:6px 0;color:#64748b;">Người thực hiện</td><td style="padding:6px 0;">${escapeHtml(createdByEmail)}</td></tr>
        <tr><td style="padding:6px 0;color:#64748b;">Mã gói Backend</td><td style="padding:6px 0;font-family:monospace;">${escapeHtml(project.id)}</td></tr>
      </table>
      ${
        appUrl
          ? `<p><a href="${escapeHtml(appUrl)}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:600;">Mở bảng điều khiển Superadmin</a></p>`
          : ''
      }
      <p style="font-size:12px;color:#64748b;margin-top:20px;">Lưu ý: Chỉ Superadmin (${SUPERADMIN_EMAIL}) hoặc các tài khoản Gmail được bạn cấp phép mới có thể tải gói cài đặt này về máy.</p>
    </div>
  `;

  if (resendApiKey) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: resendFromEmail || 'Repokit <onboarding@resend.dev>',
          to: [SUPERADMIN_EMAIL],
          subject,
          html: htmlBody,
        }),
        signal: AbortSignal.timeout(8000),
      });

      if (res.ok) {
        return {
          status: 'sent',
          recipient: SUPERADMIN_EMAIL,
          detail: `Đã gửi email thông báo thành công tới ${SUPERADMIN_EMAIL}.`,
        };
      }
      const errText = await res.text().catch(() => '');
      return {
        status: 'failed',
        recipient: SUPERADMIN_EMAIL,
        detail: `Gửi email qua Resend thất bại (${res.status}): ${errText.slice(0, 120)}`,
      };
    } catch (err) {
      return {
        status: 'failed',
        recipient: SUPERADMIN_EMAIL,
        detail: err instanceof Error ? err.message : 'Lỗi kết nối dịch vụ gửi email.',
      };
    }
  }

  if (emailWebhookUrl) {
    try {
      const res = await fetch(emailWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: SUPERADMIN_EMAIL,
          subject,
          html: htmlBody,
          packageId: project.id,
          title: project.sourceMeta.title,
          sourceUrl: project.sourceMeta.sourceUrl,
          moduleSlug: project.integrationModuleSlug,
          createdByEmail,
          zipSizeKb: sizeKb,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        return {
          status: 'sent',
          recipient: SUPERADMIN_EMAIL,
          detail: `Đã chuyển tiếp thông báo email tới ${SUPERADMIN_EMAIL} qua webhook.`,
        };
      }
    } catch {
      // Fall through to inbox-only
    }
  }

  return {
    status: 'inbox-only',
    recipient: SUPERADMIN_EMAIL,
    detail: `Đã ghi nhận gói hoàn tất cho ${SUPERADMIN_EMAIL} trong Hộp thư Superadmin (thêm RESEND_API_KEY hoặc EMAIL_WEBHOOK_URL để gửi email SMTP/API trực tiếp).`,
  };
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
