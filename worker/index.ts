export interface CloudflareEnv {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
}

const APK_DIRECT_DOWNLOAD_URL =
  'https://drive.google.com/uc?id=1_Gqo53BPpCR4eqbJeMv60g1Zi2nxUtX5&export=download';

export default {
  async fetch(request: Request, env: CloudflareEnv): Promise<Response> {
    const url = new URL(request.url);

    // Health endpoint on Cloudflare Edge
    if (url.pathname === '/api/health') {
      return new Response(
        JSON.stringify({
          status: 'ok',
          app: 'ذهن برتر رضا',
          version: '3.0.0',
          runtime: 'cloudflare-workers-edge',
          timestamp: new Date().toISOString(),
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        }
      );
    }

    // Direct Android APK download redirect when hosted on Cloudflare Edge
    if (url.pathname === '/downloads/ZehnBartar-Android.apk') {
      return Response.redirect(APK_DIRECT_DOWNLOAD_URL, 302);
    }

    // Signal browser client to engage persistent local autonomous engine on stateless Edge
    if (url.pathname.startsWith('/api/')) {
      return new Response(
        JSON.stringify({
          standaloneFallback: true,
          runtime: 'cloudflare-workers-edge',
          message:
            'Edge worker active — delegating stateful persistence to client autonomous engine.',
        }),
        {
          status: 503,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'X-ZehnBartar-Fallback': 'local-engine',
            'Cache-Control': 'no-store',
          },
        }
      );
    }

    return env.ASSETS.fetch(request);
  },
};
