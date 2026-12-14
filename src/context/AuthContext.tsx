/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { StaffProfile, StaffRole } from '../types/domain';

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: StaffProfile | null;
  loading: boolean;
  configured: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<StaffProfile | null>;
  hasRole: (allowed: StaffRole[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const configured = isSupabaseConfigured();

  const loadProfile = useCallback(async (userId: string) => {
    if (!supabase) return null;
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    if (error) {
      setProfile(null);
      return null;
    }
    const nextProfile = (data as StaffProfile | null) ?? null;
    setProfile(nextProfile);
    return nextProfile;
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      setSession(data.session ?? null);
      setUser(data.session?.user ?? null);
      if (data.session?.user) {
        await loadProfile(data.session.user.id);
      }
      if (mounted) setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (nextSession?.user) {
        await loadProfile(nextSession.user.id);
      } else {
        setProfile(null);
      }
      setLoading(false);
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfile]);

  useEffect(() => {
    const client = supabase;
    if (!client || !user || profile?.account_status !== 'active') return;
    let checking = false;
    const refreshActiveProfile = async () => {
      if (checking) return;
      checking = true;
      const currentProfile = await loadProfile(user.id);
      if (!currentProfile || !currentProfile.is_active || currentProfile.account_status !== 'active') {
        await client.auth.signOut();
      }
      checking = false;
    };
    window.addEventListener('focus', refreshActiveProfile);
    return () => window.removeEventListener('focus', refreshActiveProfile);
  }, [loadProfile, profile?.account_status, user]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) {
      return { error: 'Supabase credentials are not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.' };
    }
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { error: error.message };
    if (data.user) {
      const nextProfile = await loadProfile(data.user.id);
      if (!nextProfile || nextProfile.account_status !== 'active' || !nextProfile.is_active) {
        await supabase.auth.signOut();
        setProfile(null);
        if (nextProfile?.account_status === 'pending') {
          return { error: 'Your staff invitation has not been accepted. Open the secure invitation email to complete account setup.' };
        }
        return { error: 'This account is not an active staff account. Contact the restaurant owner.' };
      }
    }
    return { error: null };
  }, [loadProfile]);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!user) {
      setProfile(null);
      return null;
    }
    return loadProfile(user.id);
  }, [loadProfile, user]);

  const hasRole = useCallback(
    (allowed: StaffRole[]) => {
      if (!profile || !profile.is_active || profile.account_status !== 'active') return false;
      return allowed.includes(profile.role_code);
    },
    [profile]
  );

  return (
    <AuthContext.Provider value={{ user, session, profile, loading, configured, signIn, signOut, refreshProfile, hasRole }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
