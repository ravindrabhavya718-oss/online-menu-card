import { useCallback, useEffect, useState } from 'react';
import { MailPlus, UserPlus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { invokeEdgeFunction, supabase } from '../../lib/supabase';
import type { KitchenStation, StaffInvitation, StaffProfile, StaffRole } from '../../types/domain';

type AssignableStaffRole = Exclude<StaffRole, 'owner'>;
type StaffListResponse = { staff: StaffProfile[]; invitations: StaffInvitation[] };

const STAFF_ROLES: Array<{ value: AssignableStaffRole; label: string }> = [
  { value: 'manager', label: 'Manager' },
  { value: 'cashier', label: 'Cashier' },
  { value: 'waiter', label: 'Waiter' },
  { value: 'kitchen', label: 'Kitchen Staff' },
];

function inviteStatus(
  member: StaffProfile,
  invitations: StaffInvitation[],
): { label: string; invitation: StaffInvitation | null; expired: boolean } {
  const latestInvitation = invitations.find((item) =>
    item.auth_user_id === member.id
  ) ?? null;
  if (member.account_status !== 'pending') {
    return {
      label: member.account_status.charAt(0).toUpperCase() + member.account_status.slice(1),
      invitation: latestInvitation,
      expired: false,
    };
  }
  const invitation = latestInvitation?.status === 'pending' ? latestInvitation : null;
  const expired = !invitation || new Date(invitation.expires_at).getTime() <= Date.now();
  return {
    label: expired ? 'Invitation expired' : 'Pending invitation',
    invitation,
    expired,
  };
}

export function StaffManagerPanel() {
  const { profile } = useAuth();
  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [invitations, setInvitations] = useState<StaffInvitation[]>([]);
  const [stations, setStations] = useState<KitchenStation[]>([]);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [roleCode, setRoleCode] = useState<AssignableStaffRole>('waiter');
  const [stationId, setStationId] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const loadStaff = useCallback(async () => {
    if (profile?.role_code !== 'owner') {
      setLoading(false);
      return;
    }
    const [staffResult, stationResult] = await Promise.all([
      invokeEdgeFunction<StaffListResponse>('staff-manage', { action: 'list_staff' }),
      supabase
        ? supabase.from('kitchen_stations').select('*').order('sort_order')
        : Promise.resolve({ data: null, error: new Error('Supabase is not configured.') }),
    ]);
    if (staffResult.error || !staffResult.data) {
      setFeedback(staffResult.error ?? 'Unable to load staff accounts.');
    } else {
      setStaff(staffResult.data.staff);
      setInvitations(staffResult.data.invitations);
    }
    if (stationResult.error) {
      setFeedback('Unable to load kitchen stations.');
    } else {
      setStations((stationResult.data as KitchenStation[] | null) ?? []);
    }
    setLoading(false);
  }, [profile?.role_code]);

  useEffect(() => {
    void loadStaff();
  }, [loadStaff]);

  const inviteStaff = async (
    existing?: Pick<StaffProfile, 'full_name' | 'email' | 'role_code' | 'assigned_station_id'>,
  ) => {
    setFeedback(null);
    setSubmitting(true);
    const name = existing?.full_name ?? fullName.trim();
    const staffEmail = existing?.email ?? email.trim();
    const role = existing?.role_code === 'owner' ? 'waiter' : existing?.role_code ?? roleCode;
    const station = existing?.assigned_station_id ?? stationId;
    const result = await invokeEdgeFunction<{ invitation_id: string }>('staff-manage', {
      action: 'invite_staff',
      full_name: name,
      email: staffEmail,
      role_code: role,
      assigned_station_id: role === 'kitchen' && station ? station : null,
    });
    setSubmitting(false);
    if (result.error) {
      setFeedback(result.error);
      return;
    }
    setFullName('');
    setEmail('');
    setRoleCode('waiter');
    setStationId('');
    setFeedback(`Secure invitation sent to ${staffEmail}. It expires in one hour.`);
    await loadStaff();
  };

  const updateStaff = async (
    member: StaffProfile,
    changes: { role_code?: AssignableStaffRole; account_status?: 'active' | 'suspended' | 'deactivated' },
  ) => {
    setFeedback(null);
    const result = await invokeEdgeFunction('staff-manage', {
      action: 'update_staff_account',
      staff_id: member.id,
      ...changes,
    });
    if (result.error) {
      setFeedback(result.error);
      return;
    }
    setFeedback(`${member.full_name}'s account was updated.`);
    await loadStaff();
  };

  const revokeInvitation = async (invitation: StaffInvitation) => {
    setFeedback(null);
    const result = await invokeEdgeFunction('staff-manage', {
      action: 'revoke_invitation',
      invitation_id: invitation.id,
    });
    if (result.error) {
      setFeedback(result.error);
      return;
    }
    setFeedback(`Invitation for ${invitation.email} was revoked.`);
    await loadStaff();
  };

  if (profile?.role_code !== 'owner') {
    return (
      <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-900">
        Staff account management is restricted to the active restaurant owner.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-semibold">Staff Invitations &amp; Accounts</h2>
        <p className="text-xs text-[#656058]">
          Only the active owner can invite staff, set roles, or change account status. Staff must accept the email invitation and set a password before access is enabled.
        </p>
      </div>

      {feedback ? (
        <div role="status" className="rounded-xl border border-[#C9A45C] bg-[#F2ECE1] px-4 py-3 text-xs font-semibold">
          {feedback}
        </div>
      ) : null}

      <form onSubmit={(event) => {
        event.preventDefault();
        void inviteStaff();
      }} className="grid gap-3 rounded-2xl border border-[#E4DCCD] bg-white p-4 sm:grid-cols-2 lg:grid-cols-6">
        <label className="text-xs font-medium text-[#656058]">
          Staff Name
          <input
            required
            minLength={2}
            autoComplete="name"
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            className="mt-1 min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3 text-xs text-[#141416]"
          />
        </label>
        <label className="text-xs font-medium text-[#656058]">
          Staff Email
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="mt-1 min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3 text-xs text-[#141416]"
          />
        </label>
        <label className="text-xs font-medium text-[#656058]">
          Assigned Role
          <select
            value={roleCode}
            onChange={(event) => setRoleCode(event.target.value as AssignableStaffRole)}
            className="mt-1 min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3 text-xs text-[#141416]"
          >
            {STAFF_ROLES.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-[#656058]">
          Kitchen Station
          <select
            disabled={roleCode !== 'kitchen'}
            value={stationId}
            onChange={(event) => setStationId(event.target.value)}
            className="mt-1 min-h-10 w-full rounded-xl border border-[#E4DCCD] px-3 text-xs text-[#141416] disabled:opacity-40"
          >
            <option value="">All Stations</option>
            {stations.map((station) => (
              <option key={station.id} value={station.id}>{station.name}</option>
            ))}
          </select>
        </label>
        <div className="flex items-end lg:col-span-2">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-10 w-full items-center justify-center gap-1 rounded-xl bg-[#141416] text-xs font-semibold text-[#E6C98B] disabled:opacity-50"
          >
            {submitting ? <MailPlus className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" /> : <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />}
            {submitting ? 'Sending Invitation…' : 'Send Secure Invitation'}
          </button>
        </div>
      </form>

      {loading ? <p role="status" className="text-sm text-[#656058]">Loading staff accounts…</p> : null}
      {!loading ? (
        <div className="table-wrapper rounded-2xl border border-[#E4DCCD] bg-white">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-[#141416] text-[#E6C98B]">
              <tr>
                <th scope="col" className="px-4 py-3">Name</th>
                <th scope="col" className="px-4 py-3">Email</th>
                <th scope="col" className="px-4 py-3">Role</th>
                <th scope="col" className="px-4 py-3">Status</th>
                <th scope="col" className="px-4 py-3">Owner Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2ECE1]">
              {staff.map((member) => {
                const state = inviteStatus(member, invitations);
                const invitation = state.invitation;
                const hasAcceptedInvitation = invitations.some((item) =>
                  item.auth_user_id === member.id && item.status === 'accepted'
                );
                const canResendInvitation = Boolean(
                  invitation &&
                    !hasAcceptedInvitation &&
                    ((member.account_status === 'pending' && state.expired) ||
                      (member.account_status === 'deactivated' &&
                        ['expired', 'revoked'].includes(invitation.status))),
                );
                return (
                  <tr key={member.id}>
                    <td className="px-4 py-3 font-semibold">{member.full_name}</td>
                    <td className="px-4 py-3">{member.email}</td>
                    <td className="px-4 py-3">
                      {member.role_code === 'owner' ? (
                        <span className="font-semibold">Owner (protected)</span>
                      ) : (
                        <select
                          aria-label={`Role for ${member.full_name}`}
                          disabled={member.account_status === 'pending'}
                          value={member.role_code}
                          onChange={(event) => updateStaff(member, { role_code: event.target.value as AssignableStaffRole })}
                          className="rounded-lg border border-[#E4DCCD] px-2 py-1"
                        >
                          {STAFF_ROLES.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
                        </select>
                      )}
                    </td>
                    <td className="px-4 py-3">{state.label}</td>
                    <td className="space-x-2 px-4 py-3">
                      {member.role_code !== 'owner' && member.account_status === 'pending' && invitation ? (
                        <>
                          {canResendInvitation ? (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => void inviteStaff(member)}
                              className="rounded-lg border border-[#C9A45C] px-2.5 py-1 font-semibold"
                            >
                              Invite Again
                            </button>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => void revokeInvitation(invitation)}
                            className="rounded-lg border border-rose-300 px-2.5 py-1 font-semibold text-rose-800"
                          >
                            Revoke
                          </button>
                        </>
                      ) : null}
                      {member.role_code !== 'owner' &&
                      member.account_status === 'deactivated' &&
                      canResendInvitation &&
                      invitation ? (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void inviteStaff(member)}
                          className="rounded-lg border border-[#C9A45C] px-2.5 py-1 font-semibold"
                        >
                          Invite Again
                        </button>
                      ) : null}
                      {member.role_code !== 'owner' && member.account_status === 'active' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => void updateStaff(member, { account_status: 'suspended' })}
                            className="rounded-lg border border-amber-300 px-2.5 py-1 font-semibold text-amber-900"
                          >
                            Suspend
                          </button>
                          <button
                            type="button"
                            onClick={() => void updateStaff(member, { account_status: 'deactivated' })}
                            className="rounded-lg border border-rose-300 px-2.5 py-1 font-semibold text-rose-800"
                          >
                            Deactivate
                          </button>
                        </>
                      ) : null}
                      {member.role_code !== 'owner' &&
                      ['suspended', 'deactivated'].includes(member.account_status) &&
                      hasAcceptedInvitation ? (
                        <button
                          type="button"
                          onClick={() => void updateStaff(member, { account_status: 'active' })}
                          className="rounded-lg border border-emerald-300 px-2.5 py-1 font-semibold text-emerald-900"
                        >
                          Activate
                        </button>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
              {staff.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-[#656058]">
                    No staff profiles exist yet. Send an invitation to onboard staff.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
