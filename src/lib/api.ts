import { auth } from './firebase.ts';

// Store session token strictly in JS memory (never localStorage or sessionStorage)
let memorySessionToken: string | null = null;
let authMode: 'session' | 'firebase' | null = null;

export function setSessionAuth(token: string) {
  memorySessionToken = token;
  authMode = 'session';
}

export function setFirebaseAuthMode() {
  memorySessionToken = null;
  authMode = 'firebase';
}

export function clearAuthMemory() {
  memorySessionToken = null;
  authMode = null;
}

export function getAuthMode() {
  return authMode;
}

async function resolveBearerToken(): Promise<string | null> {
  if (authMode === 'session' && memorySessionToken) {
    return memorySessionToken;
  }
  if (auth.currentUser) {
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  }
  return memorySessionToken;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiRequest<T = any>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: unknown;
    skipAuth?: boolean;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (!options.skipAuth) {
    const token = await resolveBearerToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const response = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await response.text();
  let parsed: any = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { error: text };
    }
  }

  if (!response.ok) {
    throw new ApiError(parsed?.error || `Request failed (${response.status})`, response.status);
  }

  return parsed as T;
}
