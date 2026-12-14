import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '../../components/brand/BrandLogo';
import { useAuth } from '../../context/AuthContext';
import { invokeEdgeFunction } from '../../lib/supabase';

interface OwnerSetupStatus {
  setup_complete: boolean;
  setup_token_configured: boolean;
}

export function OwnerSetupPage() {
  const { configured, signIn } = useAuth();
  const navigate = useNavigate();
  const [status, setStatus] = useState<OwnerSetupStatus | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    if (!configured) {
      setLoading(false);
      return;
    }
    invokeEdgeFunction<OwnerSetupStatus>('staff-manage', {
      action: 'owner_setup_status',
    }).then((result) => {
      if (!active) return;
      if (result.error) {
        setMessage(result.error);
      } else {
        setStatus(result.data);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [configured]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setMessage(null);
    setSubmitting(true);
    const result = await invokeEdgeFunction('staff-manage', {
      action: 'setup_owner',
      setup_token: setupToken,
      full_name: fullName.trim(),
      email: email.trim(),
      password,
    });
    setSetupToken('');
    if (result.error) {
      setMessage(result.error);
      setSubmitting(false);
      return;
    }

    const login = await signIn(email.trim(), password);
    setPassword('');
    setSubmitting(false);
    if (login.error) {
      setMessage(`Owner account created. Sign in to continue: ${login.error}`);
      setStatus({ setup_complete: true, setup_token_configured: true });
      return;
    }
    navigate('/admin', { replace: true });
  };

  return (
    <main className="grid min-h-svh place-items-center bg-[#141416] px-4 py-10 text-[#FAF7F2]">
      <div className="w-full max-w-lg rounded-2xl border border-[#C9A45C]/35 bg-[#1D1D21] p-7 shadow-2xl">
        <div className="flex items-center justify-between">
          <BrandLogo theme="dark" compact />
          <Link to="/staff/login" className="inline-flex items-center gap-1 text-xs text-[#D7D0C4] hover:text-[#E6C98B]">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Staff sign-in
          </Link>
        </div>

        <h1 className="font-display mt-6 text-3xl font-semibold text-[#E6C98B]">
          First-time Owner Setup
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-[#D7D0C4]">
          Owner registration is available once and requires the one-time setup secret configured by the system administrator.
        </p>

        {!configured ? (
          <div role="alert" className="mt-5 rounded-xl border border-amber-400/50 bg-amber-950/50 p-3 text-xs text-amber-200">
            Configure <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> before owner setup.
          </div>
        ) : null}
        {message ? (
          <div role="alert" className="mt-5 rounded-xl border border-rose-400/50 bg-rose-950/60 p-3 text-xs text-rose-200">
            {message}
          </div>
        ) : null}
        {loading ? (
          <p role="status" className="mt-5 text-sm text-[#D7D0C4]">Checking one-time setup status…</p>
        ) : null}
        {!loading && status?.setup_complete ? (
          <div className="mt-5 rounded-xl border border-emerald-400/40 bg-emerald-950/40 p-4 text-sm text-emerald-100">
            The restaurant owner account is already set up. Public owner registration is closed.
            <Link to="/staff/login" className="mt-3 block font-semibold underline underline-offset-4">
              Go to staff sign-in
            </Link>
          </div>
        ) : null}
        {!loading && status && !status.setup_complete && !status.setup_token_configured ? (
          <div role="alert" className="mt-5 rounded-xl border border-amber-400/50 bg-amber-950/50 p-4 text-xs text-amber-200">
            Owner setup is not configured. A system administrator must set the server-side <code>OWNER_SETUP_TOKEN</code> secret in Supabase Edge Function secrets. Generate a unique token and share it with the authorized owner through a secure channel.
          </div>
        ) : null}

        {!loading && status && !status.setup_complete && status.setup_token_configured ? (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="owner-setup-token" className="mb-1.5 block text-xs font-medium text-[#D7D0C4]">
                One-time Owner Setup Secret
              </label>
              <input
                id="owner-setup-token"
                type="password"
                required
                autoComplete="off"
                value={setupToken}
                onChange={(event) => setSetupToken(event.target.value)}
                className="min-h-12 w-full rounded-xl border border-[#C9A45C]/30 bg-[#141416] px-4 text-sm"
              />
            </div>
            <div>
              <label htmlFor="owner-full-name" className="mb-1.5 block text-xs font-medium text-[#D7D0C4]">
                Owner Name
              </label>
              <input
                id="owner-full-name"
                type="text"
                minLength={2}
                required
                autoComplete="name"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                className="min-h-12 w-full rounded-xl border border-[#C9A45C]/30 bg-[#141416] px-4 text-sm"
              />
            </div>
            <div>
              <label htmlFor="owner-email" className="mb-1.5 block text-xs font-medium text-[#D7D0C4]">
                Owner Email
              </label>
              <input
                id="owner-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="min-h-12 w-full rounded-xl border border-[#C9A45C]/30 bg-[#141416] px-4 text-sm"
              />
            </div>
            <div>
              <label htmlFor="owner-password" className="mb-1.5 block text-xs font-medium text-[#D7D0C4]">
                Password (at least 12 characters)
              </label>
              <input
                id="owner-password"
                type="password"
                required
                minLength={12}
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="min-h-12 w-full rounded-xl border border-[#C9A45C]/30 bg-[#141416] px-4 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={!configured || submitting}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#C9A45C] text-sm font-semibold text-[#141416] disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {submitting ? 'Creating Owner Account…' : 'Establish Restaurant Owner'}
            </button>
          </form>
        ) : null}
      </div>
    </main>
  );
}
