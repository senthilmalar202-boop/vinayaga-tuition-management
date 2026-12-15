// In-memory Bearer token storage (never persisted to localStorage or sessionStorage)
let memoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  let resp: Response;
  try {
    resp = await fetch(url, {
      ...options,
      headers,
    });
  } catch {
    throw new Error('Unable to reach the server. Please check your connection and try again.');
  }

  const rawText = await resp.text().catch(() => '');
  let data = {} as { error?: string; message?: string } & T;
  if (rawText) {
    try {
      data = JSON.parse(rawText) as { error?: string; message?: string } & T;
    } catch {
      // Non-JSON error body
    }
  }

  if (!resp.ok) {
    const serverMessage = data.error || data.message;
    if (serverMessage) {
      throw new Error(serverMessage);
    }
    if (resp.status >= 500) {
      throw new Error('The server encountered an unexpected issue. Please try again shortly.');
    }
    throw new Error(`Unable to complete this action (HTTP ${resp.status}).`);
  }

  return data;
}
