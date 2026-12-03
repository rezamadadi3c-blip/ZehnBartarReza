import { handleLocalApiRequest } from './localBackend';

const TOKEN_STORAGE_KEY = 'zehnbartar_auth_token';

declare global {
  interface Window {
    __ZEHNBARTAR_STANDALONE__?: boolean;
  }
}

export function isOfflineStandaloneEnv(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    Boolean(window.__ZEHNBARTAR_STANDALONE__) ||
    window.location.protocol === 'file:' ||
    window.location.protocol === 'content:'
  );
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  // Native Android APK / standalone file mode uses persistent local database engine
  if (isOfflineStandaloneEnv() || (token && token.startsWith('local:'))) {
    return handleLocalApiRequest<T>(endpoint, { ...options, headers });
  }

  try {
    const response = await fetch(endpoint, {
      ...options,
      headers,
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.error || 'خطایی در ارتباط با سرور رخ داد.');
    }
    return data as T;
  } catch (err) {
    // Seamless offline fallback if server is unreachable on mobile PWA
    if (err instanceof TypeError) {
      return handleLocalApiRequest<T>(endpoint, { ...options, headers });
    }
    throw err;
  }
}
