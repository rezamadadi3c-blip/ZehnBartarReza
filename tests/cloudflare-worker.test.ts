import { describe, expect, it } from 'vitest';
import worker from '../worker/index';

describe('Cloudflare Workers Edge Entry (zehn-bartar-reza — v4.0.0 Cloud AI)', () => {
  const mockEnv = {
    AI: {
      async run(model: string, input: Record<string, unknown>) {
        if (model.includes('whisper')) {
          return { text: 'سلام رضا مددی، این تست رونویسی صوتی است' };
        }
        if (model.includes('gemma')) {
          return { response: 'تصویر شامل نمودار کندلی صعودی بیت‌کوین است.' };
        }
        return {
          response: `پاسخ ابری فارسی از مدل ${model} برای پیام‌های ارسالی (${
            Array.isArray(input.messages) ? input.messages.length : 0
          })`,
        };
      },
    },
    ASSETS: {
      async fetch(req: Request) {
        return new Response(`STATIC:${new URL(req.url).pathname}`, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      },
    },
  };

  it('serves /api/health, Cloud AI endpoints (/api/cloud/chat, /vision, /transcribe), APK redirect, and SPA fallback', async () => {
    const healthRes = await worker.fetch(
      new Request('https://zehn-bartar-reza.reza-madadi-3c.workers.dev/api/health'),
      mockEnv
    );
    expect(healthRes.status).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson.status).toBe('ok');
    expect(healthJson.runtime).toBe('cloudflare-workers-edge');
    expect(healthJson.aiBinding).toBe(true);

    // Cloud Persian AI Chat
    const chatRes = await worker.fetch(
      new Request('https://zehn-bartar-reza.reza-madadi-3c.workers.dev/api/cloud/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'سلام! برنامه امروز من چیست؟' }),
      }),
      mockEnv
    );
    expect(chatRes.status).toBe(200);
    const chatJson = await chatRes.json();
    expect(chatJson.ok).toBe(true);
    expect(chatJson.reply).toContain('پاسخ ابری فارسی');

    // Cloud Vision AI
    const visionRes = await worker.fetch(
      new Request('https://zehn-bartar-reza.reza-madadi-3c.workers.dev/api/cloud/vision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: 'این تصویر چیست؟',
          base64Data: Buffer.from('fake-png-bytes').toString('base64'),
        }),
      }),
      mockEnv
    );
    expect(visionRes.status).toBe(200);
    const visionJson = await visionRes.json();
    expect(visionJson.ok).toBe(true);
    expect(visionJson.analysis).toContain('بیت‌کوین');

    // Cloud Whisper Audio Transcription
    const sttRes = await worker.fetch(
      new Request(
        'https://zehn-bartar-reza.reza-madadi-3c.workers.dev/api/cloud/transcribe',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            base64Audio: Buffer.from('fake-audio-bytes').toString('base64'),
          }),
        }
      ),
      mockEnv
    );
    expect(sttRes.status).toBe(200);
    const sttJson = await sttRes.json();
    expect(sttJson.ok).toBe(true);
    expect(sttJson.transcript).toContain('رضا مددی');

    const apkRes = await worker.fetch(
      new Request(
        'https://zehn-bartar-reza.reza-madadi-3c.workers.dev/downloads/ZehnBartar-Android.apk'
      ),
      mockEnv
    );
    expect(apkRes.status).toBe(302);
    expect(apkRes.headers.get('location')).toContain('drive.google.com');

    const apiFallbackRes = await worker.fetch(
      new Request(
        'https://zehn-bartar-reza.reza-madadi-3c.workers.dev/api/auth/demo',
        { method: 'POST' }
      ),
      mockEnv
    );
    expect(apiFallbackRes.status).toBe(503);
    expect(apiFallbackRes.headers.get('x-zehnbartar-fallback')).toBe(
      'local-engine'
    );
  });
});
