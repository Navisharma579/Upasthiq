export interface PushMessage {
  to: string | string[];
  title: string;
  body: string;
  data?: Record<string, unknown>;
  priority?: 'default' | 'normal' | 'high';
  sound?: 'default' | null;
  badge?: number;
  channelId?: string;
}

export interface PushResult {
  success: boolean;
  tickets?: Array<{ status: 'ok' | 'error'; id?: string; message?: string; details?: unknown }>;
  error?: string;
}

export async function sendExpoPushNotification(
  message: PushMessage,
  options?: { isDemoOrTest?: boolean }
): Promise<PushResult> {
  const recipients = Array.isArray(message.to) ? message.to : [message.to];
  const validTokens = recipients.filter((t) => typeof t === 'string' && t.trim().length > 0);

  if (validTokens.length === 0) {
    return { success: false, error: 'No valid recipient push tokens provided.' };
  }

  // In test / offline environments, record mock delivery cleanly
  if (options?.isDemoOrTest || process.env.NODE_ENV === 'test') {
    return {
      success: true,
      tickets: validTokens.map((token) => ({
        status: 'ok',
        id: `mock-ticket-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      })),
    };
  }

  try {
    const payload = validTokens.map((token) => ({
      to: token,
      title: message.title,
      body: message.body,
      data: message.data || {},
      sound: message.sound !== null ? 'default' : null,
      priority: message.priority || 'high',
      channelId: message.channelId || 'default',
    }));

    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errText = await response.text();
      return { success: false, error: `Expo push service returned HTTP ${response.status}: ${errText}` };
    }

    const data = (await response.json()) as { data: Array<{ status: 'ok' | 'error'; id?: string; message?: string }> };
    return {
      success: true,
      tickets: data.data || [],
    };
  } catch (err: any) {
    return {
      success: false,
      error: err.message || 'Network error while dispatching push notification.',
    };
  }
}
