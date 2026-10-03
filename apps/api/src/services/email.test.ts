import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generateHtmlEmail, isEmailDeliveryConfigured, sendAutomationEmail } from './email.js';

describe('Email Service', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    delete process.env.RESEND_API_KEY;
    delete process.env.N8N_WEBHOOK_URL;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('detects when email delivery is not configured', () => {
    expect(isEmailDeliveryConfigured()).toBe(false);
  });

  it('detects when SMTP is configured', () => {
    process.env.SMTP_HOST = 'smtp.gmail.com';
    process.env.SMTP_USER = 'test@example.com';
    expect(isEmailDeliveryConfigured()).toBe(true);
  });

  it('detects when Resend is configured', () => {
    process.env.RESEND_API_KEY = 're_123456';
    expect(isEmailDeliveryConfigured()).toBe(true);
  });

  it('detects when n8n webhook is configured', () => {
    process.env.N8N_WEBHOOK_URL = 'http://localhost:5678/webhook/email';
    expect(isEmailDeliveryConfigured()).toBe(true);
  });

  it('generates rich HTML email with activation button and links', () => {
    const html = generateHtmlEmail({
      to: 'john@example.com',
      name: 'John Doe',
      subject: 'Invitation to Join Acme Corp',
      message: 'You have been invited.\nClick link: https://acme.com/activate?token=abc',
      type: 'invitation',
      actionUrl: 'https://acme.com/activate?token=abc',
      companyName: 'Acme Corp',
    });

    expect(html).toContain('John Doe');
    expect(html).toContain('Acme Corp');
    expect(html).toContain('Activate My Account');
    expect(html).toContain('https://acme.com/activate?token=abc');
    expect(html).toContain('<!DOCTYPE html>');
  });

  it('simulates delivery gracefully when no provider is configured', async () => {
    const result = await sendAutomationEmail({
      to: 'unconfigured@example.com',
      name: 'Test Employee',
      subject: 'Welcome',
      message: 'Welcome message',
      type: 'welcome',
    });

    expect(result.provider).toBe('simulated');
    expect(result.success).toBe(false);
  });
});
