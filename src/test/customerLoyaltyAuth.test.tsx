import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../context/LanguageContext';
import { CustomerLoyaltyPage } from '../pages/customer/CustomerLoyaltyPage';

const { getGoogleProviderStatus, invokeEdgeFunction, signInWithOAuth } = vi.hoisted(() => ({
  getGoogleProviderStatus: vi.fn(),
  invokeEdgeFunction: vi.fn(),
  signInWithOAuth: vi.fn(),
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null, signOut: vi.fn() }),
}));

vi.mock('../lib/supabase', () => ({
  getGoogleProviderStatus,
  invokeEdgeFunction,
  supabase: { auth: { signInWithOAuth } },
}));

beforeEach(() => {
  getGoogleProviderStatus.mockReset();
  invokeEdgeFunction.mockReset();
  signInWithOAuth.mockReset().mockResolvedValue({ error: null });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Customer loyalty Google authentication', () => {
  it('keeps Google login unavailable until provider configuration is enabled', () => {
    vi.stubEnv('VITE_GOOGLE_OAUTH_ENABLED', 'false');
    render(
      <MemoryRouter>
        <LanguageProvider>
          <CustomerLoyaltyPage />
        </LanguageProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('button', { name: /continue with google/i })).toBeDisabled();
    expect(screen.getByText(/google sign-in is currently unavailable/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/mobile number/i)).not.toBeInTheDocument();
  });

  it('keeps Google login disabled when the selected Supabase project has Google OAuth off', async () => {
    vi.stubEnv('VITE_GOOGLE_OAUTH_ENABLED', 'true');
    getGoogleProviderStatus.mockResolvedValue({ enabled: false, error: null });

    render(
      <MemoryRouter>
        <LanguageProvider>
          <CustomerLoyaltyPage />
        </LanguageProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /google sign-in is disabled in this supabase project/i,
    );
    expect(screen.getByRole('button', { name: /continue with google/i })).toBeDisabled();
  });

  it('starts Google OAuth with a loyalty callback URL only after provider verification', async () => {
    vi.stubEnv('VITE_GOOGLE_OAUTH_ENABLED', 'true');
    getGoogleProviderStatus.mockResolvedValue({ enabled: true, error: null });

    render(
      <MemoryRouter>
        <LanguageProvider>
          <CustomerLoyaltyPage />
        </LanguageProvider>
      </MemoryRouter>,
    );

    const button = screen.getByRole('button', { name: /continue with google/i });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(signInWithOAuth).toHaveBeenCalledTimes(1));
    const options = signInWithOAuth.mock.calls[0][0];
    expect(options.provider).toBe('google');
    expect(new URL(options.options.redirectTo).pathname).toMatch(/\/loyalty$/);
  });
});
