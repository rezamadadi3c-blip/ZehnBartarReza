import { describe, expect, it } from 'vitest';
import worker from '../worker/index';

describe('Cloudflare Workers Edge Entry (wrangler.jsonc)', () => {
  const mockEnv = {
    ASSETS: {
      async fetch(req: Request) {
        return new Response(`STATIC:${new URL(req.url).pathname}`, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      },
    },
  };

  it('serves /api/health, redirects APK download, and signals client engine fallback on /api/*', async () => {
    const healthRes = await worker.fetch(
      new Request('https://zehn-bartar-reza.workers.dev/api/health'),
      mockEnv
    );
    expect(healthRes.status).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson.status).toBe('ok');
    expect(healthJson.runtime).toBe('cloudflare-workers-edge');

    const apkRes = await worker.fetch(
      new Request(
        'https://zehn-bartar-reza.workers.dev/downloads/ZehnBartar-Android.apk'
      ),
      mockEnv
    );
    expect(apkRes.status).toBe(302);
    expect(apkRes.headers.get('location')).toContain('drive.google.com');

    const apiFallbackRes = await worker.fetch(
      new Request('https://zehn-bartar-reza.workers.dev/api/auth/demo', {
        method: 'POST',
      }),
      mockEnv
    );
    expect(apiFallbackRes.status).toBe(503);
    expect(apiFallbackRes.headers.get('x-zehnbartar-fallback')).toBe(
      'local-engine'
    );

    const spaRes = await worker.fetch(
      new Request('https://zehn-bartar-reza.workers.dev/'),
      mockEnv
    );
    expect(spaRes.status).toBe(200);
    expect(await spaRes.text()).toBe('STATIC:/');
  });
});
