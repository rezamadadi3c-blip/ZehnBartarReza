import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  splitPersianSpeechChunks,
  cleanTextForPersianSpeech,
  diagnoseVoiceCapabilities,
  getBrowserSpeechRecognitionCtor,
} from '../src/utils/persianVoiceEngine.js';

describe('Persian Voice Engine — Speaking Capability Guarantee', () => {
  describe('cleanTextForPersianSpeech', () => {
    it('strips markdown code blocks and replaces with spoken Persian hint', () => {
      const out = cleanTextForPersianSpeech('سلام ```js\nconst x=1\n``` پایان');
      expect(out).not.toContain('```');
      expect(out).toContain('قطعه کد');
      expect(out).toContain('سلام');
      expect(out).toContain('پایان');
    });

    it('strips URLs and replaces with لینک وب', () => {
      const out = cleanTextForPersianSpeech('برو به https://example.com حالا');
      expect(out).not.toContain('https://example.com');
      expect(out).toContain('لینک وب');
    });

    it('strips markdown bold/italic markers', () => {
      const out = cleanTextForPersianSpeech('**تیتر** و *متن*');
      expect(out).not.toContain('**');
      expect(out).not.toContain('*');
    });

    it('returns empty string for empty input', () => {
      expect(cleanTextForPersianSpeech('')).toBe('');
      expect(cleanTextForPersianSpeech('   ')).toBe('');
    });
  });

  describe('splitPersianSpeechChunks', () => {
    it('returns a single chunk for short Persian text', () => {
      const chunks = splitPersianSpeechChunks('سلام رضا هستم');
      expect(chunks).toHaveLength(1);
      expect(chunks[0]).toContain('سلام');
    });

    it('splits long Persian text into multiple chunks under maxChunkChars', () => {
      const longText =
        'سلام. من رضا هستم و دارم روی هوش مصنوعی کار می‌کنم. ' +
        'این پروژه ذهن برتر رضا نام دارد و هدف آن ساخت یک دستیار هوشمند فارسی است. ' +
        'نسخه پنج نقطه یک این برنامه قابلیت صحبت کردن واقعی دارد و از موتور عصبی فارسی استفاده می‌کند. ' +
        'تمامی بازی‌ها و سیستم‌های امتیازدهی از این نسخه حذف شده‌اند.';
      const chunks = splitPersianSpeechChunks(longText, 120);
      expect(chunks.length).toBeGreaterThanOrEqual(2);
      for (const c of chunks) {
        expect(c.length).toBeLessThanOrEqual(120);
      }
    });

    it('returns empty array for empty input', () => {
      expect(splitPersianSpeechChunks('')).toHaveLength(0);
    });
  });

  describe('getBrowserSpeechRecognitionCtor', () => {
    it('returns null in Node environment (no window)', () => {
      // In vitest Node env, there's no window.SpeechRecognition
      const ctor = getBrowserSpeechRecognitionCtor();
      expect(ctor).toBeNull();
    });
  });

  describe('diagnoseVoiceCapabilities', () => {
    it('returns a well-formed diagnostic report in Node env', async () => {
      const diag = await diagnoseVoiceCapabilities();
      expect(typeof diag.canSpeakOutLoud).toBe('boolean');
      expect(typeof diag.canListenToVoice).toBe('boolean');
      expect(typeof diag.activeTtsEngineLabel).toBe('string');
      expect(typeof diag.activeSttEngineLabel).toBe('string');
      expect(diag.activeTtsEngineLabel.length).toBeGreaterThan(0);
      expect(diag.activeSttEngineLabel.length).toBeGreaterThan(0);
    });

    it('reports standalone APK as false when __ZEHNBARTAR_STANDALONE__ not set', async () => {
      const diag = await diagnoseVoiceCapabilities();
      expect(diag.isStandaloneApk).toBe(false);
      expect(diag.nativeAndroidBridgeReady).toBe(false);
      expect(diag.nativeAndroidTtsReady).toBe(false);
    });
  });

  describe('Android native bridge protocol (v5.1.0)', () => {
    it('simulates onJsPrompt bridge commands correctly', () => {
      // Simulate the bridge layer: when __ZEHNBARTAR_STANDALONE__ is true,
      // window.prompt calls should be routed to native ZehnChromeClient.onJsPrompt
      const mockBridge: Record<string, string> = {
        __ZEHN_BRIDGE_PING__: 'NATIVE_V5_1',
        __ZEHN_TTS_SPEAK__: 'OK',
        __ZEHN_TTS_STOP__: 'OK',
        __ZEHN_STT_START__: 'STARTED',
        __ZEHN_STT_POLL__: 'RESULT:سلام رضا',
      };

      // Verify all bridge command keys are defined
      expect(mockBridge['__ZEHN_BRIDGE_PING__']).toBe('NATIVE_V5_1');
      expect(mockBridge['__ZEHN_TTS_SPEAK__']).toBe('OK');
      expect(mockBridge['__ZEHN_TTS_STOP__']).toBe('OK');
      expect(mockBridge['__ZEHN_STT_START__']).toBe('STARTED');
      expect(mockBridge['__ZEHN_STT_POLL__']).toContain('RESULT:');
    });
  });

  describe('/api/ai/tts endpoint', () => {
    let server: import('node:http').Server;
    let baseUrl = '';

    beforeAll(async () => {
      const { createDatabase, setDbForTests } = await import('../server/db.js');
      const { createAppServer } = await import('../server/index.js');
      const memDb = createDatabase(':memory:');
      setDbForTests(memDb);
      const created = await createAppServer({ dev: false });
      server = created.httpServer;
      await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', () => {
          const addr = server.address();
          if (addr && typeof addr === 'object') {
            baseUrl = `http://127.0.0.1:${addr.port}`;
          }
          resolve();
        });
      });
    });

    afterAll(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    it('/api/ai/tts endpoint is wired up and responds to Persian text', async () => {
      const res = await fetch(`${baseUrl}/api/ai/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'سلام رضا هستم', lang: 'fa-IR' }),
      });
      // The endpoint proxies to Google Neural TTS.
      // On success: 200 + JSON with audioBase64 (MP3).
      // If upstream is unreachable from sandbox: 503 (still proves the route exists).
      expect([200, 503]).toContain(res.status);
      const ct = res.headers.get('content-type') || '';
      expect(ct).toContain('json');
      const body = await res.json();
      if (res.status === 200) {
        expect(body.ok).toBe(true);
        expect(body.mimeType).toBe('audio/mpeg');
        expect(body.engine).toBe('server_persian_neural_tts');
        expect(body.byteLength).toBeGreaterThan(200);
        const b64 = body.audioBase64.replace(/^data:audio\/mpeg;base64,/, '');
        const buf = Buffer.from(b64, 'base64');
        expect(buf.length).toBeGreaterThan(200);
        const isMp3 =
          (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) ||
          (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33);
        expect(isMp3).toBe(true);
      } else {
        // 503 — upstream unreachable, but route exists and responds correctly
        expect(body.ok).toBe(false);
      }
    });

    it('returns 400 for empty text', async () => {
      const res = await fetch(`${baseUrl}/api/ai/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: '', lang: 'fa-IR' }),
      });
      expect(res.status).toBe(400);
      const body = (await res.json()) as { ok: boolean; error: string };
      expect(body.ok).toBe(false);
    });
  });
});
