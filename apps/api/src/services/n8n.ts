// n8n email automation service

interface EmailPayload {
  to: string;
  subject: string;
  message: string;
  name: string;
  type: string;
}

export async function sendAutomationEmail(payload: EmailPayload): Promise<void> {
  const webhookUrl = process.env.N8N_WEBHOOK_URL;
  const webhookSecret = process.env.N8N_WEBHOOK_SECRET;

  if (!webhookUrl) {
    console.warn('N8N_WEBHOOK_URL is not set. Skipping email automation.');
    return;
  }

  try {
    const response = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(webhookSecret ? { 'Authorization': `Bearer ${webhookSecret}` } : {}),
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      console.error(`n8n webhook failed with status ${response.status}: ${await response.text()}`);
    }
  } catch (error) {
    console.error('Failed to send automation email to n8n webhook:', error);
  }
}
