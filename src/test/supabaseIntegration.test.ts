import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { createClient } = vi.hoisted(() => ({
  createClient: vi.fn(),
}));

vi.mock('@supabase/supabase-js', () => ({ createClient }));

describe('Supabase Edge Function diagnostics', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://test-project.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-anon-key');
    createClient.mockReturnValue({
      auth: {
        getSession: vi.fn().mockResolvedValue({
          data: { session: null },
        }),
      },
    });
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('enables Supabase URL callback parsing and persisted sessions', async () => {
    await import('../lib/supabase');

    expect(createClient).toHaveBeenCalledWith(
      'https://test-project.supabase.co',
      'public-anon-key',
      expect.objectContaining({
        auth: expect.objectContaining({
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        }),
      }),
    );
  });

  it('surfaces a missing function response instead of a generic fetch error', async () => {
    fetchMock.mockResolvedValue(new Response('Function not found', {
      status: 404,
      headers: { 'content-type': 'text/plain' },
    }));
    const { invokeEdgeFunction } = await import('../lib/supabase');

    const result = await invokeEdgeFunction('staff-manage', {
      action: 'owner_setup_status',
    });

    expect(result).toEqual({
      data: null,
      error: 'Function not found',
      status: 404,
    });
  });

  it('includes the function URL and CORS guidance on network failures', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const { invokeEdgeFunction } = await import('../lib/supabase');

    const result = await invokeEdgeFunction('staff-manage', {
      action: 'owner_setup_status',
    });

    expect(result.status).toBe(0);
    expect(result.error).toContain(
      'https://test-project.supabase.co/functions/v1/staff-manage',
    );
    expect(result.error).toContain('CORS/network errors');
    expect(result.error).toContain('Failed to fetch');
  });
});
