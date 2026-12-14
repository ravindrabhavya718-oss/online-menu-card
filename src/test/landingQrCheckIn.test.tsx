import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../context/LanguageContext';
import { LandingPage } from '../pages/LandingPage';

vi.mock('../lib/menuData', async (importOriginal) => {
  const original = await importOriginal<typeof import('../lib/menuData')>();
  return {
    ...original,
    fetchPublishedMenu: vi.fn().mockResolvedValue({
      settings: original.DEFAULT_PLACEHOLDER_SETTINGS,
      categories: [],
      items: [],
      isConfigured: false,
    }),
  };
});

describe('table QR check-in entry points', () => {
  it('offers camera scanning and preserves staff, loyalty, and manual fallback links', async () => {
    render(
      <MemoryRouter>
        <LanguageProvider>
          <LandingPage />
        </LanguageProvider>
      </MemoryRouter>
    );
    await screen.findByText(/Database status: Awaiting/);

    expect(screen.getByRole('button', { name: /scan table qr/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /staff suite/i })).toHaveAttribute('href', '/staff/login');
    expect(screen.getByRole('link', { name: /loyalty/i })).toHaveAttribute('href', '/loyalty');
    expect(screen.getByText('Enter token manually')).toBeInTheDocument();
    expect(screen.getByLabelText('Table QR Token')).not.toBeVisible();
  });

  it('shows secure-camera guidance and opens the manual fallback from the scanner', async () => {
    render(
      <MemoryRouter>
        <LanguageProvider>
          <LandingPage />
        </LanguageProvider>
      </MemoryRouter>
    );
    await screen.findByText(/Database status: Awaiting/);

    fireEvent.click(screen.getByRole('button', { name: /scan table qr/i }));
    expect(await screen.findByRole('dialog', { name: /scan table qr/i })).toBeInTheDocument();
    expect(await screen.findByText(/requires a secure https connection/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /enter token manually instead/i }));
    await waitFor(() => expect(screen.getByLabelText('Table QR Token')).toBeVisible());
  });
});
