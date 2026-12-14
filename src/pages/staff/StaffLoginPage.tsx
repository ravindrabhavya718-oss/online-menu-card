import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Lock, ArrowLeft } from 'lucide-react';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { useAuth } from '../../context/AuthContext';
import type { StaffRole } from '../../types/domain';

function defaultRouteForRole(role: StaffRole): string {
  switch (role) {
    case 'kitchen':
      return '/kitchen';
    case 'waiter':
      return '/waiter';
    case 'cashier':
      return '/pos';
    case 'owner':
    case 'manager':
      return '/admin';
  }
}

export function StaffLoginPage() {
  const { signIn, profile, configured } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (profile?.is_active && profile.account_status === 'active') {
      navigate(defaultRouteForRole(profile.role_code), { replace: true });
    }
  }, [profile, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const res = await signIn(email.trim(), password);
    setSubmitting(false);
    if (res.error) {
      setError(res.error);
    }
  };

  return (
    <main className="grid min-h-svh place-items-center bg-[#141416] px-4 py-10 text-[#FAF7F2]">
      <div className="w-full max-w-md rounded-2xl border border-[#C9A45C]/35 bg-[#1D1D21] p-7 shadow-2xl">
        <div className="flex items-center justify-between">
          <BrandLogo theme="dark" compact />
          <Link to="/" className="inline-flex items-center gap-1 text-xs text-[#D7D0C4] hover:text-[#E6C98B]">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Home
          </Link>
        </div>

        <h1 className="font-display mt-6 text-3xl font-semibold text-[#E6C98B]">Staff Operations Sign-In</h1>
        <p className="mt-1 text-xs text-[#D7D0C4]">
          Role-protected access for Owner, Manager, Cashier/POS, Kitchen Display, and Waiters.
        </p>

        {!configured ? (
          <div role="alert" className="mt-4 rounded-xl border border-amber-400/50 bg-amber-950/50 p-3 text-xs text-amber-200">
            Supabase environment variables are not configured. Add <code>VITE_SUPABASE_URL</code> and{' '}
            <code>VITE_SUPABASE_ANON_KEY</code> to <code>.env.local</code> before signing in.
          </div>
        ) : null}

        {error ? (
          <div role="alert" className="mt-4 rounded-xl border border-rose-400/50 bg-rose-950/60 p-3 text-xs text-rose-200">
            {error}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="staff-email" className="mb-1.5 block text-xs font-medium text-[#D7D0C4]">
              Staff Email
            </label>
            <input
              id="staff-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-[#C9A45C]/30 bg-[#141416] px-4 text-sm text-[#FAF7F2]"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="staff-password" className="block text-xs font-medium text-[#D7D0C4]">
                Password
              </label>
              <button
                type="button"
                aria-pressed={showPassword}
                onClick={() => setShowPassword((v) => !v)}
                className="inline-flex items-center gap-1 text-xs text-[#E6C98B]"
              >
                {showPassword ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            <input
              id="staff-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="current-password"
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-[#C9A45C]/30 bg-[#141416] px-4 text-sm text-[#FAF7F2]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || !configured}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#C9A45C] text-sm font-semibold text-[#141416] transition hover:bg-[#E6C98B] disabled:opacity-50"
          >
            <Lock className="h-4 w-4" aria-hidden="true" />
            {submitting ? 'Verifying Credentials...' : 'Sign In'}
          </button>
        </form>

        <div className="mt-6 border-t border-[#C9A45C]/20 pt-4 text-center text-xs text-[#D7D0C4]">
          <Link to="/staff/setup" className="text-[#E6C98B] underline underline-offset-4">
            First-time owner setup
          </Link>
          <p className="mt-2">
            Staff access is by owner invitation only. New staff must accept their secure email invitation and finish account setup.
          </p>
        </div>
      </div>
    </main>
  );
}
