import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { LoadingScreen } from '../brand/LoadingScreen';
import { useAuth } from '../../context/AuthContext';
import type { StaffRole } from '../../types/domain';

interface ProtectedRouteProps {
  allowedRoles: StaffRole[];
  children: ReactNode;
}

export function ProtectedRoute({ allowedRoles, children }: ProtectedRouteProps) {
  const { loading, user, profile, hasRole } = useAuth();

  if (loading) {
    return <LoadingScreen message="Verifying staff permissions..." />;
  }

  if (
    !user || !profile || !profile.is_active ||
    profile.account_status !== 'active'
  ) {
    return <Navigate to="/staff/login" replace />;
  }

  if (!hasRole(allowedRoles)) {
    return (
      <main className="grid min-h-svh place-items-center bg-[#141416] px-6 text-[#FAF7F2]">
        <div className="max-w-md rounded-2xl border border-rose-500/40 bg-[#1D1D21] p-6 text-center">
          <h1 className="font-display text-2xl font-semibold text-rose-300">Access Restricted</h1>
          <p className="mt-2 text-sm text-[#D7D0C4]">
            Your active staff role (<strong>{profile.role_code}</strong>) does not have permission to open this workspace.
          </p>
        </div>
      </main>
    );
  }

  return <>{children}</>;
}
