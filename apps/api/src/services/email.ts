import nodemailer from 'nodemailer';

export interface EmailPayload {
  to: string;
  subject: string;
  message: string;
  name: string;
  type: 'invitation' | 'welcome' | 'password_reset' | string;
  actionUrl?: string;
  companyName?: string;
}

export function isEmailDeliveryConfigured(): boolean {
  return Boolean(
    (process.env.SMTP_HOST && process.env.SMTP_USER) ||
    process.env.RESEND_API_KEY ||
    process.env.N8N_WEBHOOK_URL
  );
}

function getSmtpTransport() {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;

  if (!host || !user) return null;

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: {
      user,
      pass,
    },
    tls: {
      rejectUnauthorized: process.env.NODE_ENV === 'production',
    },
  });
}

export function generateHtmlEmail(payload: EmailPayload): string {
  const company = payload.companyName || 'Upasthiq';
  const actionUrl = payload.actionUrl || payload.message.match(/https?:\/\/[^\s]+/)?.[0];
  const isInvite = payload.type === 'invitation';
  const isReset = payload.type === 'password_reset';
  const buttonText = isInvite ? 'Activate My Account' : isReset ? 'Reset My Password' : 'Open Workspace';

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${payload.subject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 40px 15px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width: 580px; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.06); border: 1px solid #e2e8f0;" cellspacing="0" cellpadding="0">
          <!-- Header Banner -->
          <tr>
            <td style="background-color: #102B55; padding: 32px 36px; text-align: left;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <span style="font-size: 24px; font-weight: 800; color: #ffffff; letter-spacing: -0.5px;">
                      Upasthiq<span style="color: #16a34a;">.</span>
                    </span>
                    <span style="display: block; font-size: 11px; font-weight: 700; color: #94a3b8; letter-spacing: 1.2px; margin-top: 4px; text-transform: uppercase;">
                      ${company} Workspace
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding: 36px 36px 28px 36px;">
              <h1 style="margin: 0 0 16px 0; font-size: 22px; font-weight: 700; color: #102B55; letter-spacing: -0.3px;">
                ${payload.subject}
              </h1>
              
              <p style="margin: 0 0 20px 0; font-size: 15px; line-height: 24px; color: #334155;">
                Hello <strong>${payload.name || 'there'}</strong>,
              </p>

              <div style="font-size: 15px; line-height: 24px; color: #475569; white-space: pre-line; margin-bottom: 28px;">
                ${payload.message.replace(/https?:\/\/[^\s]+/g, '').trim()}
              </div>

              ${actionUrl ? `
              <!-- CTA Button -->
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin: 30px 0;">
                <tr>
                  <td align="center" style="border-radius: 12px; background-color: #16a34a;">
                    <a href="${actionUrl}" target="_blank" style="display: inline-block; padding: 14px 32px; font-size: 15px; font-weight: 700; color: #ffffff; text-decoration: none; border-radius: 12px; letter-spacing: 0.2px;">
                      ${buttonText} &rarr;
                    </a>
                  </td>
                </tr>
              </table>

              <!-- Alternative Link -->
              <p style="margin: 24px 0 8px 0; font-size: 12px; color: #64748b; line-height: 18px;">
                Button not working? Copy and paste this URL into your browser:
              </p>
              <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 14px; word-break: break-all; font-family: monospace; font-size: 12px; color: #102B55;">
                <a href="${actionUrl}" style="color: #102B55; text-decoration: underline;">${actionUrl}</a>
              </div>
              ` : ''}

              <!-- Security Notice -->
              <div style="margin-top: 32px; padding-top: 20px; border-top: 1px solid #f1f5f9;">
                <p style="margin: 0; font-size: 12px; line-height: 18px; color: #94a3b8;">
                  Note: This invitation is sent from your company HR workspace. If you did not request or expect this, please contact your organization administrator.
                </p>
              </div>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #f8fafc; padding: 20px 36px; border-top: 1px solid #e2e8f0; text-align: center;">
              <p style="margin: 0; font-size: 12px; color: #64748b;">
                &copy; ${new Date().getFullYear()} ${company} &middot; Powered by Upasthiq Workspace
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();
}

export interface EmailResult {
  success: boolean;
  provider: 'smtp' | 'resend' | 'n8n' | 'ethereal' | 'simulated';
  messageId?: string;
  previewUrl?: string;
}

let cachedEtherealTransport: ReturnType<typeof nodemailer.createTransport> | null = null;
async function getEtherealTransport(): Promise<ReturnType<typeof nodemailer.createTransport> | null> {
  try {
    if (!cachedEtherealTransport) {
      const testAccount = await nodemailer.createTestAccount();
      cachedEtherealTransport = nodemailer.createTransport({
        host: testAccount.smtp.host,
        port: testAccount.smtp.port,
        secure: testAccount.smtp.secure,
        auth: {
          user: testAccount.user,
          pass: testAccount.pass,
        },
      });
      console.log(`[EMAIL SERVICE] Initialized zero-config test mailbox (${testAccount.user})`);
    }
    return cachedEtherealTransport;
  } catch (err) {
    console.warn('[EMAIL SERVICE] Failed to initialize Ethereal test mailbox:', err);
    return null;
  }
}

export async function sendAutomationEmail(payload: EmailPayload): Promise<EmailResult> {
  const html = generateHtmlEmail(payload);
  const actionUrl = payload.actionUrl || payload.message.match(/https?:\/\/[^\s]+/)?.[0];

  // 1. Direct SMTP (Nodemailer: Gmail, Brevo, SendGrid, Amazon SES, Outlook, custom)
  const smtpTransport = getSmtpTransport();
  if (smtpTransport) {
    try {
      const from = process.env.SMTP_FROM || `Upasthiq HR <${process.env.SMTP_USER}>`;
      const info = await smtpTransport.sendMail({
        from,
        to: payload.to,
        subject: payload.subject,
        text: payload.message,
        html,
      });
      console.log(`[EMAIL SERVICE] Email sent via SMTP to ${payload.to}. MessageId: ${info.messageId}`);
      return { success: true, provider: 'smtp', messageId: info.messageId };
    } catch (smtpErr) {
      console.error('[EMAIL SERVICE] SMTP delivery failed:', smtpErr);
    }
  }

  // 2. Resend HTTP API
  const resendApiKey = process.env.RESEND_API_KEY;
  if (resendApiKey) {
    try {
      const from = process.env.RESEND_FROM || 'Upasthiq <onboarding@resend.dev>';
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: payload.to,
          subject: payload.subject,
          text: payload.message,
          html,
        }),
      });
      if (response.ok) {
        const resData = await response.json() as { id?: string };
        console.log(`[EMAIL SERVICE] Email sent via Resend to ${payload.to}. ID: ${resData?.id}`);
        return { success: true, provider: 'resend', messageId: resData?.id };
      } else {
        console.error(`[EMAIL SERVICE] Resend failed with status ${response.status}: ${await response.text()}`);
      }
    } catch (resendErr) {
      console.error('[EMAIL SERVICE] Resend delivery error:', resendErr);
    }
  }

  // 3. n8n Webhook
  const webhookUrl = process.env.N8N_WEBHOOK_URL;
  if (webhookUrl) {
    try {
      const webhookSecret = process.env.N8N_WEBHOOK_SECRET;
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(webhookSecret ? { 'Authorization': `Bearer ${webhookSecret}` } : {}),
        },
        body: JSON.stringify({
          ...payload,
          html,
          actionUrl,
        }),
      });
      if (response.ok) {
        console.log(`[EMAIL SERVICE] Webhook dispatched to n8n for ${payload.to}`);
        return { success: true, provider: 'n8n' };
      } else {
        console.error(`[EMAIL SERVICE] n8n webhook failed with status ${response.status}: ${await response.text()}`);
      }
    } catch (n8nErr) {
      console.error('[EMAIL SERVICE] n8n webhook error:', n8nErr);
    }
  }

  // 4. In test runners (Vitest/Jest), return simulated immediately to avoid external network calls
  if (process.env.NODE_ENV === 'test' || process.env.VITEST) {
    return { success: false, provider: 'simulated' };
  }

  // 5. Zero-Config Ethereal Email Delivery (Generates live HTML preview URL)
  const etherealTransport = await getEtherealTransport();
  if (etherealTransport) {
    try {
      const info = await etherealTransport.sendMail({
        from: `Upasthiq HR <${payload.companyName?.toLowerCase().replace(/\s+/g, '') || 'workspace'}@upasthiq.com>`,
        to: payload.to,
        subject: payload.subject,
        text: payload.message,
        html,
      });
      const previewUrl = nodemailer.getTestMessageUrl(info) || undefined;
      console.log(`[EMAIL SERVICE] Email delivered to Ethereal preview for ${payload.to}. MessageId: ${info.messageId}`);
      if (previewUrl) {
        console.log(`[EMAIL SERVICE] View rendered email in browser: ${previewUrl}`);
      }
      return { success: true, provider: 'ethereal', messageId: info.messageId, previewUrl };
    } catch (etherealSendErr) {
      console.error('[EMAIL SERVICE] Ethereal send failed:', etherealSendErr);
    }
  }

  // 6. Fallback / Dev Log Simulation
  console.log(`
================================================================================
[EMAIL SERVICE - NOTICE: NO LIVE EMAIL PROVIDER CONFIGURED]
To: ${payload.to} (${payload.name})
Subject: ${payload.subject}
Type: ${payload.type}
${actionUrl ? `Action Link: ${actionUrl}` : ''}
--------------------------------------------------------------------------------
Message:
${payload.message}
--------------------------------------------------------------------------------
To deliver real emails directly to inboxes, add SMTP details to your .env file:
  SMTP_HOST=smtp.gmail.com
  SMTP_PORT=587
  SMTP_USER=your-email@gmail.com
  SMTP_PASS=your-gmail-app-password
  SMTP_FROM="Upasthiq HR <your-email@gmail.com>"
Or use Resend:
  RESEND_API_KEY=re_...
================================================================================
  `.trim());

  return { success: false, provider: 'simulated' };
}
