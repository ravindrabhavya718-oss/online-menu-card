import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '../components/auth/ProtectedRoute';
import { CartProvider, useCart } from '../context/CartContext';
import { LanguageProvider } from '../context/LanguageContext';
import { StaffLoginPage } from '../pages/staff/StaffLoginPage';
import * as AuthModule from '../context/AuthContext';
import { act } from 'react';

describe('Authentication & Role-Based Permissions', () => {
  it('renders Staff Login screen cleanly with accessible email and password controls', () => {
    render(
      <AuthModule.AuthProvider>
        <MemoryRouter>
          <StaffLoginPage />
        </MemoryRouter>
      </AuthModule.AuthProvider>
    );
    expect(screen.getByRole('heading', { name: /Staff Operations Sign-In/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Staff Email/i)).toHaveAttribute('autocomplete', 'email');
    expect(screen.getByLabelText(/Password/i)).toHaveAttribute('autocomplete', 'current-password');
  });

  it('blocks kitchen staff from accessing POS/Billing or Owner Admin routes', () => {
    vi.spyOn(AuthModule, 'useAuth').mockReturnValue({
      user: { id: 'u1' } as never,
      session: {} as never,
      profile: {
        id: 'u1',
        full_name: 'Chef Ravi',
        email: 'chef@example.com',
        phone: '',
        role_code: 'kitchen',
        assigned_station_id: null,
        is_active: true,
        account_status: 'active',
        created_at: '',
      },
      loading: false,
      configured: true,
      signIn: async () => ({ error: null }),
      signOut: async () => {},
      refreshProfile: async () => null,
      hasRole: (allowed) => allowed.includes('kitchen'),
    });

    render(
      <MemoryRouter initialEntries={['/pos']}>
        <Routes>
          <Route
            path="/pos"
            element={
              <ProtectedRoute allowedRoles={['owner', 'manager', 'cashier']}>
                <div>POS Terminal Secret Content</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.queryByText('POS Terminal Secret Content')).not.toBeInTheDocument();
    expect(screen.getByText(/Access Restricted/i)).toBeInTheDocument();
    vi.restoreAllMocks();
  });
});

function CartHarness() {
  const { setSessionId, items, addItem, updateQuantity, estimatedSubtotalPaise, clearCart } = useCart();
  return (
    <div>
      <button type="button" onClick={() => setSessionId('sess-table-1')}>
        Bind Session
      </button>
      <button
        type="button"
        onClick={() =>
          addItem({
            menu_item_id: 'dish-1',
            title_en: 'Dal Makhani',
            titles: { en: 'Dal Makhani', te: 'దాల్ మఖానీ', hi: 'दाल मखनी' },
            unit_price_paise: 59500,
            quantity: 1,
            selected_addons: [{ id: 'a1', titles: { en: 'Naan' }, price_paise: 8500 }],
            special_instructions: 'Less butter',
          })
        }
      >
        Add Dish
      </button>
      <button type="button" onClick={() => items[0] && updateQuantity(items[0].cart_key, 1)}>
        Inc
      </button>
      <button type="button" onClick={clearCart}>
        Clear
      </button>
      <span data-testid="subtotal">{estimatedSubtotalPaise}</span>
      <span data-testid="count">{items.reduce((s, i) => s + i.quantity, 0)}</span>
    </div>
  );
}

describe('Session-Scoped Cart Persistence', () => {
  it('persists items per table session and computes unit + addon totals in paise', async () => {
    render(
      <LanguageProvider>
        <CartProvider>
          <CartHarness />
        </CartProvider>
      </LanguageProvider>
    );

    await act(async () => {
      screen.getByText('Bind Session').click();
    });
    await act(async () => {
      screen.getByText('Add Dish').click();
    });

    expect(screen.getByTestId('count').textContent).toBe('1');
    expect(screen.getByTestId('subtotal').textContent).toBe('68000');

    await act(async () => {
      screen.getByText('Inc').click();
    });
    expect(screen.getByTestId('count').textContent).toBe('2');
    expect(screen.getByTestId('subtotal').textContent).toBe('136000');
  });
});
