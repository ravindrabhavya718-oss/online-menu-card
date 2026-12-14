/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { CartItem } from '../types/domain';

interface CartContextValue {
  sessionId: string | null;
  setSessionId: (id: string | null) => void;
  items: CartItem[];
  addItem: (item: Omit<CartItem, 'cart_key'>) => void;
  updateQuantity: (cartKey: string, delta: number) => void;
  removeItem: (cartKey: string) => void;
  clearCart: () => void;
  totalItems: number;
  estimatedSubtotalPaise: number;
}

const CartContext = createContext<CartContextValue | null>(null);

function makeCartKey(item: Omit<CartItem, 'cart_key'>): string {
  const addonIds = item.selected_addons
    .map((a) => a.id)
    .sort()
    .join(',');
  return `${item.menu_item_id}::${addonIds}::${item.special_instructions.trim()}`;
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [items, setItems] = useState<CartItem[]>([]);

  useEffect(() => {
    if (!sessionId) {
      setItems([]);
      return;
    }
    try {
      const raw = localStorage.getItem(`rk_restaurant_cart_${sessionId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setItems(parsed);
      } else {
        setItems([]);
      }
    } catch {
      setItems([]);
    }
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId) return;
    try {
      localStorage.setItem(`rk_restaurant_cart_${sessionId}`, JSON.stringify(items));
    } catch {
      // Ignore storage quota errors
    }
  }, [items, sessionId]);

  const addItem = useCallback((item: Omit<CartItem, 'cart_key'>) => {
    const key = makeCartKey(item);
    setItems((prev) => {
      const existing = prev.find((i) => i.cart_key === key);
      if (existing) {
        return prev.map((i) =>
          i.cart_key === key ? { ...i, quantity: Math.min(50, i.quantity + item.quantity) } : i
        );
      }
      return [...prev, { ...item, cart_key: key }];
    });
  }, []);

  const updateQuantity = useCallback((cartKey: string, delta: number) => {
    setItems((prev) =>
      prev
        .map((i) => (i.cart_key === cartKey ? { ...i, quantity: i.quantity + delta } : i))
        .filter((i) => i.quantity > 0)
    );
  }, []);

  const removeItem = useCallback((cartKey: string) => {
    setItems((prev) => prev.filter((i) => i.cart_key !== cartKey));
  }, []);

  const clearCart = useCallback(() => {
    setItems([]);
    if (sessionId) {
      try {
        localStorage.removeItem(`rk_restaurant_cart_${sessionId}`);
      } catch {
        // Ignore
      }
    }
  }, [sessionId]);

  const totalItems = useMemo(() => items.reduce((acc, i) => acc + i.quantity, 0), [items]);
  const estimatedSubtotalPaise = useMemo(
    () =>
      items.reduce((acc, i) => {
        const addonsSum = i.selected_addons.reduce((s, a) => s + a.price_paise, 0);
        return acc + (i.unit_price_paise + addonsSum) * i.quantity;
      }, 0),
    [items]
  );

  return (
    <CartContext.Provider
      value={{
        sessionId,
        setSessionId,
        items,
        addItem,
        updateQuantity,
        removeItem,
        clearCart,
        totalItems,
        estimatedSubtotalPaise,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
