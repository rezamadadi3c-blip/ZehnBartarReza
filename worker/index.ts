export interface CloudflareEnv {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
  AI?: {
    run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
  };
  GEMINI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  GROQ_API_KEY?: string;
  TAVILY_API_KEY?: string;
  BRAVE_API_KEY?: string;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

const APK_DIRECT_DOWNLOAD_URL =
  'https://drive.google.com/uc?id=1G3DtX0J3AU-dL3dYfLAkqainRbWh_-Mj&export=download';

function jsonResponse(body: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
      ...(extraHeaders || {}),
    },
  });
}

export default {
  async fetch(request: Request, env: CloudflareEnv): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    // 1. Unified Health & Capabilities Endpoint (compatible with existing zehn-bartar-reza Worker)
    if (url.pathname === '/api/health') {
      return jsonResponse({
        ok: true,
        status: 'ok',
        service: 'zehn-bartar-reza',
        app: 'ذهن برتر رضا',
        version: '5.0.0',
        runtime: 'cloudflare-workers-edge',
        ai: Boolean(env.AI || env.GEMINI_API_KEY || env.OPENROUTER_API_KEY),
        aiBinding: Boolean(env.AI),
        providers: {
          cloudflareWorkersAI: Boolean(env.AI),
          googleGemini: Boolean(env.GEMINI_API_KEY),
          groq: Boolean(env.GROQ_API_KEY),
          openrouter: Boolean(env.OPENROUTER_API_KEY),
        },
        features: {
          chat: true,
          voiceHandsFree: true,
          imageAnalysis: true,
          documentAnalysis: true,
          webSearch: true,
          siteComparison: true,
          cryptoQuantAndTabdealGate: true,
          hotSwappableModules: true,
        },
        models: {
          chat: '@cf/zai-org/glm-4.7-flash',
          vision: '@cf/google/gemma-4-26b-a4b-it',
          transcription: '@cf/openai/whisper-large-v3-turbo',
        },
        artificialCapsRemoved: true,
        timestamp: new Date().toISOString(),
      });
    }

    // 2. Direct Cloud AI Persian Chat Endpoint (Workers AI + Server Secrets ONLY)
    if (
      (url.pathname === '/api/cloud/chat' || url.pathname === '/api/chat') &&
      request.method === 'POST'
    ) {
      try {
        const body = (await request.json()) as {
          prompt?: string;
          message?: string;
          systemPrompt?: string;
          history?: Array<{ role: string; content: string }>;
          messages?: Array<{ role: string; content: string }>;
        };
        const rawMessages = body.history || body.messages || [];
        const lastFromArr =
          rawMessages.length > 0
            ? rawMessages[rawMessages.length - 1]?.content
            : '';
        const prompt = String(
          body.prompt || body.message || lastFromArr || ''
        ).trim();
        if (!prompt) {
          return jsonResponse({ error: 'متن پیام الزامی است.' }, 400);
        }

        const systemContent =
          body.systemPrompt ||
          'تو دستیار هوشمند شخصی «ذهن برتر رضا» متعلق به رضا مددی هستی. پاسخ‌هایت دقیق، پیوسته، مهندسی‌شده و به زبان فارسی روان باشد.';
        const recentHistory = Array.isArray(rawMessages)
          ? rawMessages.slice(-16).map((m) => ({
              role: m.role === 'assistant' ? 'assistant' : 'user',
              content: String(m.content || '').slice(0, 4000),
            }))
          : [];

        if (env.AI) {
          const modelsToTry = [
            '@cf/zai-org/glm-4.7-flash',
            '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
          ];
          for (const modelId of modelsToTry) {
            try {
              const aiRes = (await env.AI.run(modelId, {
                messages: [
                  { role: 'system', content: systemContent },
                  ...recentHistory,
                  { role: 'user', content: prompt },
                ],
                max_tokens: 2048,
              })) as { response?: string; choices?: Array<{ message?: { content?: string } }> };

              const text =
                aiRes?.response ||
                aiRes?.choices?.[0]?.message?.content ||
                '';
              if (text.trim()) {
                return jsonResponse({
                  ok: true,
                  reply: text.trim(),
                  modelUsed: `Cloudflare Workers AI (${modelId})`,
                });
              }
            } catch {
              // try fallback Workers AI model
            }
          }
        }

        if (env.GEMINI_API_KEY) {
          const gRes = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
              env.GEMINI_API_KEY
            )}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [
                  {
                    role: 'user',
                    parts: [{ text: `${systemContent}\n\n${prompt}` }],
                  },
                ],
              }),
            }
          );
          if (gRes.ok) {
            const gJson = (await gRes.json()) as {
              candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
            };
            const text =
              gJson.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
            if (text) {
              return jsonResponse({
                ok: true,
                reply: text,
                modelUsed: 'Google Gemini 2.5 Flash (Edge)',
              });
            }
          }
        }

        return jsonResponse(
          { ok: false, fallbackToHybrid: true },
          503,
          { 'X-ZehnBartar-Fallback': 'local-engine' }
        );
      } catch (err) {
        return jsonResponse(
          {
            ok: false,
            error: err instanceof Error ? err.message : 'EDGE_AI_ERROR',
          },
          500
        );
      }
    }

    // 3. Cloud Vision Image Analysis via Cloudflare Workers AI
    if (url.pathname === '/api/cloud/vision' && request.method === 'POST') {
      try {
        const body = (await request.json()) as {
          base64Image?: string;
          base64Data?: string;
          prompt?: string;
        };
        const rawImage = body.base64Image || body.base64Data;
        if (!env.AI || !rawImage) {
          return jsonResponse({ ok: false, visionAvailable: Boolean(env.AI) }, 503);
        }
        const cleaned = rawImage.includes(',')
          ? rawImage.split(',')[1]
          : rawImage;
        const bin = atob(cleaned);
        const bytes = Array.from(bin, (ch) => ch.charCodeAt(0));
        const vRes = (await env.AI.run('@cf/google/gemma-4-26b-a4b-it', {
          image: bytes,
          prompt:
            body.prompt ||
            'این تصویر را به زبان فارسی دقیق تحلیل کن و تمام جزئیات مهم آن را توضیح بده.',
          max_tokens: 1024,
        })) as { description?: string; response?: string };
        return jsonResponse({
          ok: true,
          analysis: vRes?.response || vRes?.description || '',
          modelUsed: '@cf/google/gemma-4-26b-a4b-it',
        });
      } catch {
        return jsonResponse({ ok: false }, 503);
      }
    }

    // 4. Cloud Audio Speech-to-Text via Whisper Large v3 Turbo
    if (
      (url.pathname === '/api/cloud/transcribe' ||
        url.pathname === '/api/transcribe') &&
      request.method === 'POST'
    ) {
      try {
        const body = (await request.json()) as { base64Audio?: string };
        if (!env.AI || !body.base64Audio) {
          return jsonResponse({ ok: false }, 503);
        }
        const cleaned = body.base64Audio.includes(',')
          ? body.base64Audio.split(',')[1]
          : body.base64Audio;
        const bin = atob(cleaned);
        const audio = Array.from(bin, (ch) => ch.charCodeAt(0));
        const tr = (await env.AI.run('@cf/openai/whisper-large-v3-turbo', {
          audio,
        })) as { text?: string };
        return jsonResponse({
          ok: true,
          text: tr?.text || '',
          transcript: tr?.text || '',
          modelUsed: '@cf/openai/whisper-large-v3-turbo',
        });
      } catch {
        return jsonResponse({ ok: false }, 503);
      }
    }

    // 4B. Cloud Persian Text-to-Speech (Neural Persian MP3 Proxy for Android WebView & Browsers)
    if (
      (url.pathname === '/api/cloud/tts' || url.pathname === '/api/tts') &&
      request.method === 'POST'
    ) {
      try {
        const body = (await request.json()) as { text?: string; lang?: string };
        const text = String(body.text || '').trim().slice(0, 220);
        if (!text) {
          return jsonResponse({ ok: false, error: 'متن گفتار خالی است.' }, 400);
        }
        const tl = String(body.lang || 'fa')
          .toLowerCase()
          .startsWith('en')
          ? 'en'
          : 'fa';
        const ttsRes = await fetch(
          `https://translate.google.com/translate_tts?ie=UTF-8&tl=${tl}&client=tw-ob&q=${encodeURIComponent(
            text
          )}`,
          {
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
            },
          }
        );
        if (!ttsRes.ok) {
          return jsonResponse({ ok: false }, 502);
        }
        const buf = new Uint8Array(await ttsRes.arrayBuffer());
        if (buf.byteLength < 200) {
          return jsonResponse({ ok: false }, 502);
        }
        let binary = '';
        for (let i = 0; i < buf.byteLength; i++) {
          binary += String.fromCharCode(buf[i]);
        }
        return jsonResponse({
          ok: true,
          mimeType: 'audio/mpeg',
          audioBase64: `data:audio/mpeg;base64,${btoa(binary)}`,
          byteLength: buf.byteLength,
          engine: 'cloudflare_edge_persian_tts',
        });
      } catch {
        return jsonResponse({ ok: false }, 503);
      }
    }

    // 5. Direct Android APK Download Redirect on Cloudflare Edge
    if (url.pathname === '/downloads/ZehnBartar-Android.apk') {
      return Response.redirect(APK_DIRECT_DOWNLOAD_URL, 302);
    }

    // 6. Delegate stateful user tables to persistent client engine while keeping Cloud AI active
    if (url.pathname.startsWith('/api/')) {
      return jsonResponse(
        {
          standaloneFallback: true,
          runtime: 'cloudflare-workers-edge',
          message:
            'Edge worker active — delegating stateful persistence to client autonomous engine.',
        },
        503,
        { 'X-ZehnBartar-Fallback': 'local-engine' }
      );
    }

    return env.ASSETS.fetch(request);
  },
};
