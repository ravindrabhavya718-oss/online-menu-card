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
      },
    })
  : null;

export interface EdgeFunctionResult<T> {
  data: T | null;
  error: string | null;
  status: number;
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

  if (options?.guestSessionToken) {
    headers['x-guest-session'] = options.guestSessionToken;
  } else {
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData.session?.access_token) {
      headers.Authorization = `Bearer ${sessionData.session.access_token}`;
    }
  }

  try {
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

    const json = await res.json();
    if (!res.ok) {
      return {
        data: null,
        error: typeof json?.error === 'string' ? json.error : `Request failed (${res.status})`,
        status: res.status,
      };
    }

    return { data: json as T, error: null, status: res.status };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err.message : 'Network error communicating with server',
      status: 0,
    };
  }
}
