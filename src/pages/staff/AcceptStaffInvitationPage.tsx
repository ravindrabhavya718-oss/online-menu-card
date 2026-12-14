import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, KeyRound } from 'lucide-react';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { LoadingScreen } from '../../components/brand/LoadingScreen';
import { useAuth } from '../../context/AuthContext';
import { invokeEdgeFunction } from '../../lib/supabase';

function routeForRole(role: string): string {
  if (role === 'kitchen') return '/kitchen';
  if (role === 'waiter') return '/waiter';
  if (role === 'cashier') return '/pos';
  return '/admin';
}

export function AcceptStaffInvitationPage() {
  const { user, profile, loading, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (loading) {
    return <LoadingScreen message="Verifying your secure invitation..." />;
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (password.length < 12 || password !== confirmPassword) {
      setError('Use a password of at least 12 characters and enter it the same way twice.');
      return;
    }

    setSubmitting(true);
    const result = await invokeEdgeFunction('staff-manage', {
      action: 'accept_invitation',
      password,
      confirm_password: confirmPassword,
    });
    setPassword('');
    setConfirmPassword('');
    if (result.error) {
      setError(result.error);
      setSubmitting(false);
      return;
    }

    const activeProfile = await refreshProfile();
    setSubmitting(false);
    if (!activeProfile || activeProfile.account_status !== 'active') {
      setError('Account setup completed, but the active staff profile could not be loaded. Sign in again or contact the owner.');
      return;
    }
    navigate(routeForRole(activeProfile.role_code), { replace: true });
  };

  return (
    <main className="grid min-h-svh place-items-center bg-[#141416] px-4 py-10 text-[#FAF7F2]">
      <div className="w-full max-w-md rounded-2xl border border-[#C9A45C]/35 bg-[#1D1D21] p-7 shadow-2xl">
        <div className="flex items-center justify-between">
          <BrandLogo theme="dark" compact />
          <Link to="/staff/login" className="inline-flex items-center gap-1 text-xs text-[#D7D0C4] hover:text-[#E6C98B]">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Staff sign-in
          </Link>
        </div>
        <h1 className="font-display mt-6 text-3xl font-semibold text-[#E6C98B]">
          Accept Staff Invitation
        </h1>

        {!user ? (
          <div className="mt-5 space-y-3 text-sm text-[#D7D0C4]">
            <p>Open the secure invitation link from the email sent by the restaurant owner. The link must be valid and not expired.</p>
            <p>If you already accepted the invitation, use staff sign-in.</p>
          </div>
        ) : profile?.account_status === 'active' ? (
          <div className="mt-5 rounded-xl border border-emerald-400/40 bg-emerald-950/40 p-4 text-sm text-emerald-100">
            This staff account is already active.
          </div>
        ) : (
          <>
            <p className="mt-2 text-xs text-[#D7D0C4]">
              Signed in as <strong>{user.email}</strong>. Set a password to finish setup before entering the Staff Portal.
            </p>
            {error ? (
              <div role="alert" className="mt-4 rounded-xl border border-rose-400/50 bg-rose-950/60 p-3 text-xs text-rose-200">
                {error}
              </div>
            ) : null}
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="invite-password" className="mb-1.5 block text-xs font-medium text-[#D7D0C4]">
                  New Password (at least 12 characters)
                </label>
                <input
                  id="invite-password"
                  type="password"
                  required
                  minLength={12}
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="min-h-12 w-full rounded-xl border border-[#C9A45C]/30 bg-[#141416] px-4 text-sm"
                />
              </div>
              <div>
                <label htmlFor="invite-confirm-password" className="mb-1.5 block text-xs font-medium text-[#D7D0C4]">
                  Confirm Password
                </label>
                <input
                  id="invite-confirm-password"
                  type="password"
                  required
                  minLength={12}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  className="min-h-12 w-full rounded-xl border border-[#C9A45C]/30 bg-[#141416] px-4 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#C9A45C] text-sm font-semibold text-[#141416] disabled:opacity-50"
              >
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                {submitting ? 'Completing Setup…' : 'Complete Staff Setup'}
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
