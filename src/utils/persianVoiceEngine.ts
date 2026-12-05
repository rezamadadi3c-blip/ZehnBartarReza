// ============================================================================
// ZEHN BARTAR REZA — MULTI-LAYER PERSIAN VOICE ENGINE (TTS + STT + DIAGNOSTICS)
// Guarantees real audible Persian speech output & voice input across:
//   1. Android APK WebView (Cloud Neural MP3 + Native Dalvik TextToSpeech & RecognizerIntent)
//   2. Mobile Chrome / Samsung Internet / iOS Safari
//   3. Desktop Chrome / Edge / Firefox
// ============================================================================

export type ActiveTtsEngine =
  | 'cloud_worker_tts'
  | 'direct_neural_mp3'
  | 'android_native_tts'
  | 'browser_speech_synthesis'
  | 'none';

export type ActiveSttEngine =
  | 'android_native_stt'
  | 'browser_web_speech'
  | 'media_recorder_whisper'
  | 'manual_voice_box';

export interface VoiceDiagnosticReport {
  isStandaloneApk: boolean;
  nativeAndroidBridgeReady: boolean;
  nativeAndroidTtsReady: boolean;
  cloudWorkerReachable: boolean;
  htmlAudioSupported: boolean;
  browserSpeechSynthesisSupported: boolean;
  persianSystemVoiceInstalled: boolean;
  systemVoicesCount: number;
  nativeAndroidSttAvailable: boolean;
  browserWebSpeechAvailable: boolean;
  mediaRecorderAvailable: boolean;
  canSpeakOutLoud: boolean;
  canListenToVoice: boolean;
  activeTtsEngineLabel: string;
  activeSttEngineLabel: string;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

function isStandaloneAndroidApk(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { __ZEHNBARTAR_STANDALONE__?: boolean })
        .__ZEHNBARTAR_STANDALONE__
    )
  );
}

function callAndroidNativeBridge(cmd: string, arg = ''): string | null {
  if (!isStandaloneAndroidApk() || typeof window.prompt !== 'function') {
    return null;
  }
  try {
    const res = window.prompt(cmd, arg);
    return typeof res === 'string' ? res : null;
  } catch {
    return null;
  }
}

export function getBrowserSpeechRecognitionCtor():
  | (new () => SpeechRecognitionLike)
  | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function cleanTextForPersianSpeech(raw: string): string {
  return String(raw || '')
    .replace(/```[\s\S]*?```/g, ' ، قطعه کد در صفحه نمایش داده شده است ، ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' لینک وب ')
    .replace(/[#*_~>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function splitPersianSpeechChunks(
  rawText: string,
  maxChunkChars = 165
): string[] {
  const cleaned = cleanTextForPersianSpeech(rawText);
  if (!cleaned) return [];
  if (cleaned.length <= maxChunkChars) return [cleaned];

  // Split by natural Persian & Latin sentence/clause boundaries
  const sentences = cleaned
    .split(/(?<=[.!?؟؛\n])\s+|(?<=،)\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';

  for (const part of sentences) {
    if (!current) {
      if (part.length <= maxChunkChars) {
        current = part;
      } else {
        // Hard split very long unpunctuated segment on word spaces
        const words = part.split(' ');
        for (const w of words) {
          if ((current + ' ' + w).trim().length <= maxChunkChars) {
            current = (current + ' ' + w).trim();
          } else {
            if (current) chunks.push(current);
            current = w.slice(0, maxChunkChars);
          }
        }
      }
    } else if ((current + ' ' + part).length <= maxChunkChars) {
      current = current + ' ' + part;
    } else {
      chunks.push(current);
      current = part.slice(0, maxChunkChars);
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

// Active playback state so stopAllPersianSpeech() immediately cancels any layer
let activePlaybackToken = 0;
let activeHtmlAudio: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;

function cleanupHtmlAudio(): void {
  if (activeHtmlAudio) {
    try {
      activeHtmlAudio.pause();
      activeHtmlAudio.src = '';
    } catch {
      // ignore
    }
    activeHtmlAudio = null;
  }
  if (activeObjectUrl) {
    try {
      URL.revokeObjectURL(activeObjectUrl);
    } catch {
      // ignore
    }
    activeObjectUrl = null;
  }
}

export function stopAllPersianSpeech(): void {
  activePlaybackToken += 1;
  cleanupHtmlAudio();
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  callAndroidNativeBridge('__ZEHN_TTS_STOP__', '');
}

async function playAudioElementSrc(
  src: string,
  rate: number,
  token: number,
  noReferrer = false
): Promise<boolean> {
  if (typeof Audio === 'undefined' || token !== activePlaybackToken) {
    return false;
  }
  cleanupHtmlAudio();

  return new Promise<boolean>((resolve) => {
    try {
      const audio = new Audio();
      if (noReferrer) {
        audio.setAttribute('referrerpolicy', 'no-referrer');
      }
      audio.preload = 'auto';
      audio.src = src;
      audio.playbackRate = Math.min(2.0, Math.max(0.6, rate || 1.0));
      activeHtmlAudio = audio;

      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(safetyTimer);
        resolve(ok);
      };

      const safetyTimer = setTimeout(() => finish(false), 18000);

      audio.onended = () => finish(true);
      audio.onerror = () => finish(false);

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => finish(false));
      }
    } catch {
      resolve(false);
    }
  });
}

async function tryPlayChunkViaBackendOrWorker(
  chunk: string,
  lang: string,
  rate: number,
  cloudWorkerUrl: string | undefined,
  token: number
): Promise<ActiveTtsEngine | null> {
  if (typeof fetch !== 'function' || token !== activePlaybackToken) return null;

  const shortLang = lang.toLowerCase().startsWith('en') ? 'en' : 'fa';
  const endpoints: string[] = [];

  if (!isStandaloneAndroidApk()) {
    endpoints.push('/api/ai/tts');
  }
  if (cloudWorkerUrl) {
    const base = cloudWorkerUrl.replace(/\/$/, '');
    endpoints.push(`${base}/api/cloud/tts`, `${base}/api/tts`);
  }

  for (const ep of endpoints) {
    if (token !== activePlaybackToken) return null;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 4500);
      const res = await fetch(ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: chunk, lang: shortLang }),
        signal: ctrl.signal,
      });
      clearTimeout(t);
      if (!res.ok) continue;

      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('audio/')) {
        const blob = await res.blob();
        if (blob.size > 200) {
          const objUrl = URL.createObjectURL(blob);
          activeObjectUrl = objUrl;
          const played = await playAudioElementSrc(objUrl, rate, token);
          if (played) return 'cloud_worker_tts';
        }
      } else {
        const j = (await res.json()) as {
          ok?: boolean;
          audioBase64?: string;
          mimeType?: string;
        };
        if (j.ok && j.audioBase64 && j.audioBase64.length > 250) {
          const dataUri = j.audioBase64.startsWith('data:')
            ? j.audioBase64
            : `data:${j.mimeType || 'audio/mpeg'};base64,${j.audioBase64}`;
          const played = await playAudioElementSrc(dataUri, rate, token);
          if (played) return 'cloud_worker_tts';
        }
      }
    } catch {
      // Try next endpoint
    }
  }

  return null;
}

async function tryPlayChunkDirectNeuralMp3(
  chunk: string,
  lang: string,
  rate: number,
  token: number
): Promise<boolean> {
  if (token !== activePlaybackToken) return false;
  const tl = lang.toLowerCase().startsWith('en') ? 'en' : 'fa';
  const ttsUrl = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${tl}&client=tw-ob&q=${encodeURIComponent(
    chunk
  )}`;

  // Method A: Fetch MP3 bytes directly (works seamlessly in Android APK with UniversalAccessFromFileURLs)
  if (typeof fetch === 'function') {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 4500);
      const res = await fetch(ttsUrl, {
        referrerPolicy: 'no-referrer',
        signal: ctrl.signal,
      });
      clearTimeout(t);
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 200) {
          const objUrl = URL.createObjectURL(blob);
          activeObjectUrl = objUrl;
          const played = await playAudioElementSrc(objUrl, rate, token);
          if (played) return true;
        }
      }
    } catch {
      // Fall through to direct <audio referrerpolicy="no-referrer"> element
    }
  }

  // Method B: Direct HTMLAudioElement stream with no-referrer
  return playAudioElementSrc(ttsUrl, rate, token, true);
}

async function trySpeakViaBrowserSpeechSynthesis(
  chunk: string,
  lang: string,
  rate: number,
  pitch: number,
  token: number,
  requireMatchingScript: boolean
): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof SpeechSynthesisUtterance === 'undefined' ||
    token !== activePlaybackToken
  ) {
    return false;
  }

  const voices = window.speechSynthesis.getVoices();
  const isPersianText = /[\u0600-\u06FF]/.test(chunk);
  const faOrArVoice =
    voices.find((v) => v.lang.toLowerCase().startsWith('fa')) ||
    voices.find((v) => v.lang.toLowerCase().startsWith('ar'));

  // Crucial guard: if text is Persian and OS has NO Persian/Arabic voice,
  // speechSynthesis will silently skip all Persian characters!
  if (requireMatchingScript && isPersianText && !faOrArVoice) {
    return false;
  }

  return new Promise<boolean>((resolve) => {
    try {
      const utter = new SpeechSynthesisUtterance(chunk);
      utter.lang = faOrArVoice ? faOrArVoice.lang : lang || 'fa-IR';
      if (faOrArVoice) utter.voice = faOrArVoice;
      utter.rate = Math.min(2.0, Math.max(0.6, rate || 1.0));
      utter.pitch = Math.min(2.0, Math.max(0.5, pitch || 1.0));

      let started = false;
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(startWatchdog);
        clearTimeout(maxTimer);
        resolve(ok);
      };

      // Watchdog: if Chromium/WebView speechSynthesis never starts within 1.8s, fail over!
      const startWatchdog = setTimeout(() => {
        if (!started) {
          try {
            window.speechSynthesis.cancel();
          } catch {
            // ignore
          }
          done(false);
        }
      }, 1800);

      const maxTimer = setTimeout(() => done(started), 20000);

      utter.onstart = () => {
        started = true;
      };
      utter.onend = () => done(true);
      utter.onerror = () => done(false);

      window.speechSynthesis.speak(utter);
    } catch {
      resolve(false);
    }
  });
}

async function trySpeakViaAndroidNativeTts(
  fullCleanedText: string,
  token: number
): Promise<boolean> {
  if (!isStandaloneAndroidApk() || token !== activePlaybackToken) return false;
  const res = callAndroidNativeBridge('__ZEHN_TTS_SPEAK__', fullCleanedText);
  if (res !== 'OK') return false;

  // Estimate natural reading duration so UI speaking wave & Hands-Free loop work seamlessly
  const estMs = Math.min(
    25000,
    Math.max(1800, Math.round(fullCleanedText.length * 68))
  );
  await new Promise<void>((r) => setTimeout(r, estMs));
  return token === activePlaybackToken;
}

export async function speakPersianText(options: {
  text: string;
  lang?: string;
  rate?: number;
  pitch?: number;
  cloudWorkerUrl?: string;
  onStart?: (engine: ActiveTtsEngine) => void;
  onEnd?: (engine: ActiveTtsEngine) => void;
  onError?: (reason: string) => void;
}): Promise<ActiveTtsEngine> {
  stopAllPersianSpeech();
  const myToken = activePlaybackToken;

  const chunks = splitPersianSpeechChunks(options.text, 165);
  if (chunks.length === 0) return 'none';

  const lang = options.lang || 'fa-IR';
  const rate = options.rate || 1.05;
  const pitch = options.pitch || 1.0;

  let chosenEngine: ActiveTtsEngine = 'none';
  let notifiedStart = false;
  const notifyStartOnce = (eng: ActiveTtsEngine) => {
    chosenEngine = eng;
    if (!notifiedStart) {
      notifiedStart = true;
      options.onStart?.(eng);
    }
  };

  for (let i = 0; i < chunks.length; i++) {
    if (myToken !== activePlaybackToken) break;
    const chunk = chunks[i];

    // Layer 1: Backend / Cloudflare Worker Neural Persian MP3 TTS
    const backendEng = await tryPlayChunkViaBackendOrWorker(
      chunk,
      lang,
      rate,
      options.cloudWorkerUrl,
      myToken
    );
    if (backendEng) {
      notifyStartOnce(backendEng);
      continue;
    }

    // Layer 2: Direct Neural Persian MP3 Stream (works in Android WebView & mobile browsers without OS voice packs!)
    const directOk = await tryPlayChunkDirectNeuralMp3(
      chunk,
      lang,
      rate,
      myToken
    );
    if (directOk) {
      notifyStartOnce('direct_neural_mp3');
      continue;
    }

    // Layer 3: Browser SpeechSynthesis (when matching Persian/Arabic voice exists)
    const synthOk = await trySpeakViaBrowserSpeechSynthesis(
      chunk,
      lang,
      rate,
      pitch,
      myToken,
      true
    );
    if (synthOk) {
      notifyStartOnce('browser_speech_synthesis');
      continue;
    }

    // Layer 4: Offline Native Android OS TextToSpeech Bridge (inside ZehnBartar-Android.apk)
    const remainingText = chunks.slice(i).join(' ۔ ');
    notifyStartOnce('android_native_tts');
    const nativeOk = await trySpeakViaAndroidNativeTts(remainingText, myToken);
    if (nativeOk) {
      options.onEnd?.('android_native_tts');
      return 'android_native_tts';
    }

    // Final attempt: unguarded browser speechSynthesis (e.g., English text or fallback OS voice)
    const fallbackSynth = await trySpeakViaBrowserSpeechSynthesis(
      chunk,
      lang,
      rate,
      pitch,
      myToken,
      false
    );
    if (fallbackSynth) {
      notifyStartOnce('browser_speech_synthesis');
      continue;
    }

    if (!notifiedStart) {
      options.onError?.(
        'برای پخش صدای سخنگوی فارسی، اتصال اینترنت را روشن کنید یا موتور گفتار فارسی (Google TTS) را در تنظیمات اندروید فعال نمایید.'
      );
      return 'none';
    }
    break;
  }

  cleanupHtmlAudio();
  if (notifiedStart && myToken === activePlaybackToken) {
    options.onEnd?.(chosenEngine);
  }
  return chosenEngine;
}

// ============================================================================
// MULTI-LAYER PERSIAN SPEECH INPUT (STT: ANDROID NATIVE -> WEBSPEECH -> WHISPER)
// ============================================================================
export interface ActiveVoiceRecognitionHandle {
  engine: ActiveSttEngine;
  stop: () => void;
}

export async function startPersianVoiceInput(options: {
  lang?: string;
  cloudWorkerUrl?: string;
  onInterim?: (text: string) => void;
  onFinalResult: (spokenText: string, engine: ActiveSttEngine) => void;
  onError?: (msg: string) => void;
  onStop?: () => void;
}): Promise<ActiveVoiceRecognitionHandle | null> {
  const lang = options.lang || 'fa-IR';

  // Layer 1: Native Android OS RecognizerIntent (inside ZehnBartar-Android.apk!)
  if (isStandaloneAndroidApk()) {
    const status = callAndroidNativeBridge('__ZEHN_STT_START__', lang);
    if (status === 'STARTED') {
      options.onInterim?.('🎙️ میکروفون بومی اندروید فعال شد؛ لطفاً صحبت کنید...');
      let stopped = false;
      const startedAt = Date.now();
      const pollId = setInterval(() => {
        if (stopped) return;
        if (Date.now() - startedAt > 25000) {
          stopped = true;
          clearInterval(pollId);
          options.onStop?.();
          return;
        }
        const polled = callAndroidNativeBridge('__ZEHN_STT_POLL__', '');
        if (!polled || polled === 'PENDING') return;

        stopped = true;
        clearInterval(pollId);
        options.onStop?.();

        if (polled.startsWith('RESULT:')) {
          const transcript = polled.slice('RESULT:'.length).trim();
          if (transcript) {
            options.onFinalResult(transcript, 'android_native_stt');
          }
        }
      }, 350);

      return {
        engine: 'android_native_stt',
        stop: () => {
          stopped = true;
          clearInterval(pollId);
          options.onStop?.();
        },
      };
    }
  }

  // Layer 2: Browser Web Speech API (SpeechRecognition / webkitSpeechRecognition)
  const SpeechRec = getBrowserSpeechRecognitionCtor();
  if (SpeechRec) {
    try {
      const rec = new SpeechRec();
      rec.lang = lang;
      rec.continuous = false;
      rec.interimResults = true;

      let finalCaptured = '';
      rec.onresult = (event) => {
        let interim = '';
        for (let i = 0; i < event.results.length; i++) {
          const item = event.results[i];
          const chunk = item[0]?.transcript || '';
          if (item.isFinal) {
            finalCaptured += chunk + ' ';
          } else {
            interim += chunk;
          }
        }
        options.onInterim?.((finalCaptured + interim).trim());
      };

      rec.onerror = () => {
        options.onStop?.();
      };

      rec.onend = () => {
        options.onStop?.();
        const spoken = finalCaptured.trim();
        if (spoken) {
          options.onFinalResult(spoken, 'browser_web_speech');
        }
      };

      rec.start();
      return {
        engine: 'browser_web_speech',
        stop: () => {
          try {
            rec.stop();
          } catch {
            // ignore
          }
          options.onStop?.();
        },
      };
    } catch {
      // Fall through to MediaRecorder + Cloud Whisper
    }
  }

  // Layer 3: MediaRecorder Microphone -> Cloud Whisper Large v3 Turbo
  if (
    typeof navigator !== 'undefined' &&
    navigator.mediaDevices?.getUserMedia &&
    typeof MediaRecorder !== 'undefined'
  ) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        options.onInterim?.('⏳ در حال تبدیل گفتار به متن با هوش ابری Whisper...');
        const blob = new Blob(chunks, {
          type: recorder.mimeType || 'audio/webm',
        });
        const reader = new FileReader();
        reader.onload = async () => {
          const base64Audio = String(reader.result || '');
          const workerBase = (
            options.cloudWorkerUrl ||
            'https://zehn-bartar-reza.reza-madadi-3c.workers.dev'
          ).replace(/\/$/, '');

          for (const ep of [
            `${workerBase}/api/cloud/transcribe`,
            `${workerBase}/api/transcribe`,
          ]) {
            try {
              const r = await fetch(ep, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ base64Audio }),
              });
              if (r.ok) {
                const j = (await r.json()) as {
                  text?: string;
                  transcript?: string;
                };
                const spoken = (j.text || j.transcript || '').trim();
                options.onStop?.();
                if (spoken) {
                  options.onFinalResult(spoken, 'media_recorder_whisper');
                  return;
                }
              }
            } catch {
              // try next endpoint
            }
          }
          options.onStop?.();
          options.onError?.(
            'ضبط صدا انجام شد اما سرویس رونویسی ابری در دسترس نبود؛ اتصال اینترنت را بررسی کنید.'
          );
        };
        reader.readAsDataURL(blob);
      };

      options.onInterim?.(
        '🎙️ در حال ضبط صدای شما... (پس از پایان صحبت دوباره روی دکمه میکروفون بزنید)'
      );
      recorder.start();

      return {
        engine: 'media_recorder_whisper',
        stop: () => {
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
        },
      };
    } catch {
      // Microphone blocked or unavailable
    }
  }

  options.onError?.(
    'دسترسی مستقیم میکروفون در این محیط محدود است؛ می‌توانید از کادر فرمان صوتی استفاده کنید.'
  );
  return null;
}

export async function diagnoseVoiceCapabilities(
  cloudWorkerUrl?: string
): Promise<VoiceDiagnosticReport> {
  const standalone = isStandaloneAndroidApk();
  const ping = standalone
    ? callAndroidNativeBridge('__ZEHN_BRIDGE_PING__', '')
    : null;
  const nativeBridgeReady = Boolean(ping && ping.startsWith('NATIVE_'));
  const nativeTtsReady = ping === 'NATIVE_TTS_READY';

  const htmlAudioSupported = typeof Audio !== 'undefined';
  const browserSynth =
    typeof window !== 'undefined' && 'speechSynthesis' in window;
  const voices = browserSynth ? window.speechSynthesis.getVoices() : [];
  const persianSystemVoice = voices.some(
    (v) =>
      v.lang.toLowerCase().startsWith('fa') ||
      v.lang.toLowerCase().startsWith('ar')
  );

  let cloudReachable = false;
  if (cloudWorkerUrl && typeof fetch === 'function') {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 2800);
      const r = await fetch(`${cloudWorkerUrl.replace(/\/$/, '')}/api/health`, {
        signal: ctrl.signal,
      });
      clearTimeout(t);
      cloudReachable = r.ok;
    } catch {
      cloudReachable = false;
    }
  }

  const webSpeechStt = Boolean(getBrowserSpeechRecognitionCtor());
  const mediaRecorderAvail = Boolean(
    typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function' &&
      typeof MediaRecorder !== 'undefined'
  );

  const canSpeakOutLoud =
    htmlAudioSupported || nativeTtsReady || browserSynth;
  const canListenToVoice =
    nativeBridgeReady || webSpeechStt || mediaRecorderAvail;

  const activeTtsEngineLabel = htmlAudioSupported
    ? nativeTtsReady
      ? 'صدای عصبی فارسی (آنلاین) + موتور سخنگوی بومی اندروید (آفلاین)'
      : 'صدای عصبی فارسی ابری + سنتز گفتار مرورگر'
    : nativeTtsReady
    ? 'موتور سخنگوی بومی اندروید (TextToSpeech)'
    : browserSynth
    ? 'سنتز گفتار مرورگر (Web Speech)'
    : 'نیازمند فعال‌سازی صدا';

  const activeSttEngineLabel = nativeBridgeReady
    ? 'تشخیص گفتار بومی اندروید (fa-IR) + رونویسی ابری Whisper'
    : webSpeechStt
    ? 'تشخیص گفتار زنده (Web Speech fa-IR)'
    : mediaRecorderAvail
    ? 'ضبط میکروفون + رونویسی ابری Whisper'
    : 'ورودی متنی / شبیه‌ساز مکالمه';

  return {
    isStandaloneApk: standalone,
    nativeAndroidBridgeReady: nativeBridgeReady,
    nativeAndroidTtsReady: nativeTtsReady,
    cloudWorkerReachable: cloudReachable,
    htmlAudioSupported,
    browserSpeechSynthesisSupported: browserSynth,
    persianSystemVoiceInstalled: persianSystemVoice,
    systemVoicesCount: voices.length,
    nativeAndroidSttAvailable: nativeBridgeReady,
    browserWebSpeechAvailable: webSpeechStt,
    mediaRecorderAvailable: mediaRecorderAvail,
    canSpeakOutLoud,
    canListenToVoice,
    activeTtsEngineLabel,
    activeSttEngineLabel,
  };
}
