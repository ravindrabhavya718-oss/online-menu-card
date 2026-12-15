import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export function isSupabaseConfigured(): boolean {
  return Boolean(
    supabaseUrl &&
      supabaseAnonKey &&
      !supabaseUrl.includes('your-project-ref') &&
      !supabaseAnonKey.includes('your-supabase-anon-key')
  );
}

export const supabase: SupabaseClient | null = isSupabaseConfigured()
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export interface EdgeFunctionResult<T> {
  data: T | null;
  error: string | null;
  status: number;
}

export interface GoogleProviderStatus {
  enabled: boolean;
  error: string | null;
}

export async function getGoogleProviderStatus(): Promise<GoogleProviderStatus> {
  if (!supabaseUrl || !supabaseAnonKey) {
    return {
      enabled: false,
      error: 'Supabase URL and public anon key are not configured in this frontend build.',
    };
  }
  try {
    const response = await fetch(`${supabaseUrl}/auth/v1/settings`, {
      headers: { apikey: supabaseAnonKey },
    });
    if (!response.ok) {
      return {
        enabled: false,
        error: `Supabase Auth settings returned HTTP ${response.status}.`,
      };
    }
    const settings: unknown = await response.json();
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
      return { enabled: false, error: 'Supabase Auth returned invalid provider settings.' };
    }
    const external = (settings as Record<string, unknown>).external;
    if (!external || typeof external !== 'object' || Array.isArray(external)) {
      return { enabled: false, error: 'Supabase Auth did not return external provider settings.' };
    }
    const google = (external as Record<string, unknown>).google;
    if (typeof google !== 'boolean') {
      return { enabled: false, error: 'Supabase Auth did not report Google provider availability.' };
    }
    return { enabled: google, error: null };
  } catch (error) {
    return {
      enabled: false,
      error: `Could not read Google provider status from ${supabaseUrl}/auth/v1/settings. ${
        error instanceof Error ? error.message : 'Network error.'
      }`,
    };
  }
}

export async function invokeEdgeFunction<T>(
  functionName: string,
  body: Record<string, unknown>,
  options?: { guestSessionToken?: string }
): Promise<EdgeFunctionResult<T>> {
  if (!supabase || !supabaseUrl || !supabaseAnonKey) {
    return {
      data: null,
      error: 'Backend connection is awaiting Supabase environment credentials (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).',
      status: 503,
    };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    apikey: supabaseAnonKey,
  };

  try {
    if (options?.guestSessionToken) {
      headers['x-guest-session'] = options.guestSessionToken;
    } else {
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session?.access_token) {
        headers.Authorization = `Bearer ${sessionData.session.access_token}`;
      }
    }

    const res = await fetch(`${supabaseUrl}/functions/v1/${functionName}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    const contentType = res.headers.get('content-type') ?? '';
    if (contentType.includes('application/pdf')) {
      const blob = await res.blob();
      return { data: blob as unknown as T, error: null, status: res.status };
    }

    const responseText = await res.text();
    let responseBody: unknown;
    try {
      responseBody = responseText ? JSON.parse(responseText) : null;
    } catch {
      const detail = responseText.trim();
      return {
        data: null,
        error: res.ok
          ? `Supabase Edge Function "${functionName}" returned a non-JSON response.`
          : detail.slice(0, 500) ||
            `Supabase Edge Function "${functionName}" returned HTTP ${res.status}.`,
        status: res.status,
      };
    }

    if (!res.ok) {
      const body = responseBody && typeof responseBody === 'object' && !Array.isArray(responseBody)
        ? responseBody as Record<string, unknown>
        : null;
      return {
        data: null,
        error: typeof body?.error === 'string'
          ? body.error
          : typeof body?.message === 'string'
            ? body.message
            : typeof body?.msg === 'string'
              ? body.msg
              : `Supabase Edge Function "${functionName}" returned HTTP ${res.status}.`,
        status: res.status,
      };
    }

    if (responseBody === null) {
      return {
        data: null,
        error: `Supabase Edge Function "${functionName}" returned an empty response.`,
        status: res.status,
      };
    }

    return { data: responseBody as T, error: null, status: res.status };
  } catch (err) {
    return {
      data: null,
      error: `Could not reach Supabase Edge Function "${functionName}" at ${supabaseUrl}/functions/v1/${functionName}. Check the deployed frontend project URL, function deployment, and browser CORS/network errors. ${
        err instanceof Error ? err.message : 'Network error communicating with server.'
      }`,
      status: 0,
    };
  }
}
