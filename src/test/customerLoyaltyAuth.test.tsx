import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../context/LanguageContext';
import { CustomerLoyaltyPage } from '../pages/customer/CustomerLoyaltyPage';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null, signOut: vi.fn() }),
}));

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
});
