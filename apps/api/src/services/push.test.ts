import { describe, expect, it, vi } from 'vitest';
import { sendExpoPushNotification } from './push.js';

describe('Push Notification Service (push.ts)', () => {
  it('returns error when no valid recipient tokens are given', async () => {
    const res = await sendExpoPushNotification({
      to: '',
      title: 'Hello',
      body: 'World',
    });
    expect(res.success).toBe(false);
    expect(res.error).toContain('No valid recipient');
  });

  it('delivers mock ticket in test environment for valid tokens', async () => {
    const res = await sendExpoPushNotification(
      {
        to: 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]',
        title: 'Leave Approved',
        body: 'Your leave request for tomorrow was approved.',
      },
      { isDemoOrTest: true }
    );

    expect(res.success).toBe(true);
    expect(res.tickets).toHaveLength(1);
    expect(res.tickets![0].status).toBe('ok');
    expect(res.tickets![0].id).toContain('mock-ticket-');
  });

  it('handles batch recipient arrays properly', async () => {
    const res = await sendExpoPushNotification(
      {
        to: ['ExponentPushToken[token1]', 'ExponentPushToken[token2]'],
        title: 'New Announcement',
        body: 'Townhall meeting at 4 PM.',
      },
      { isDemoOrTest: true }
    );

    expect(res.success).toBe(true);
    expect(res.tickets).toHaveLength(2);
  });
});
