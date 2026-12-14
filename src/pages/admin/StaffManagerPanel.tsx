import { useCallback, useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { invokeEdgeFunction, supabase } from '../../lib/supabase';
import type { KitchenStation, StaffProfile, StaffRole } from '../../types/domain';

export function StaffManagerPanel() {
  const { profile } = useAuth();
  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [stations, setStations] = useState<KitchenStation[]>([]);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [roleCode, setRoleCode] = useState<StaffRole>('waiter');
  const [stationId, setStationId] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadStaff = useCallback(async () => {
    if (!supabase) return;
    const [pRes, stRes] = await Promise.all([
      supabase.from('profiles').select('*').order('created_at', { ascending: false }),
      supabase.from('kitchen_stations').select('*').order('sort_order'),
    ]);
    if (pRes.data) setStaff(pRes.data as StaffProfile[]);
    if (stRes.data) setStations(stRes.data as KitchenStation[]);
  }, []);

  useEffect(() => {
    loadStaff();
  }, [loadStaff]);

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const res = await invokeEdgeFunction<{ profile: StaffProfile }>('staff-manage', {
      action: 'create_staff',
      full_name: fullName.trim(),
      email: email.trim(),
      password,
      role_code: roleCode,
      assigned_station_id: roleCode === 'kitchen' && stationId ? stationId : null,
    });
    if (res.error) {
      setFeedback(res.error);
      return;
    }
    setFullName('');
    setEmail('');
    setPassword('');
    setFeedback('Staff account provisioned.');
    await loadStaff();
  };

  const handleToggleActive = async (member: StaffProfile) => {
    const res = await invokeEdgeFunction('staff-manage', {
      action: 'update_role_status',
      staff_id: member.id,
      is_active: !member.is_active,
    });
    if (res.error) {
      setFeedback(res.error);
    } else {
      await loadStaff();
    }
  };

  const handleRoleChange = async (member: StaffProfile, nextRole: StaffRole) => {
    const res = await invokeEdgeFunction('staff-manage', {
      action: 'update_role_status',
      staff_id: member.id,
      role_code: nextRole,
    });
    if (res.error) {
      setFeedback(res.error);
    } else {
      await loadStaff();
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-semibold">Staff Accounts & Role Permissions</h2>
        <p className="text-xs text-[#656058]">
          Owner-controlled staff provisioning via authenticated Edge Function (service credentials never exposed in browser).
        </p>
      </div>

      {feedback ? (
        <div role="status" className="rounded-xl border border-[#C9A45C] bg-[#F2ECE1] px-4 py-3 text-xs font-semibold">
          {feedback}
        </div>
      ) : null}

      {profile?.role_code === 'owner' ? (
        <form onSubmit={handleCreateStaff} className="grid gap-3 rounded-2xl border border-[#E4DCCD] bg-white p-4 sm:grid-cols-6">
          <input required placeholder="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} className="min-h-10 rounded-xl border border-[#E4DCCD] px-3 text-xs" />
          <input type="email" required placeholder="Staff Email" value={email} onChange={(e) => setEmail(e.target.value)} className="min-h-10 rounded-xl border border-[#E4DCCD] px-3 text-xs" />
          <input type="password" required minLength={8} placeholder="Temp Password (8+)" value={password} onChange={(e) => setPassword(e.target.value)} className="min-h-10 rounded-xl border border-[#E4DCCD] px-3 text-xs" />
          <select value={roleCode} onChange={(e) => setRoleCode(e.target.value as StaffRole)} className="min-h-10 rounded-xl border border-[#E4DCCD] px-3 text-xs">
            <option value="waiter">Waiter</option>
            <option value="kitchen">Kitchen</option>
            <option value="cashier">Cashier / POS</option>
            <option value="manager">Manager</option>
            <option value="owner">Owner</option>
          </select>
          <select disabled={roleCode !== 'kitchen'} value={stationId} onChange={(e) => setStationId(e.target.value)} className="min-h-10 rounded-xl border border-[#E4DCCD] px-3 text-xs disabled:opacity-40">
            <option value="">All Stations</option>
            {stations.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <button type="submit" className="inline-flex min-h-10 items-center justify-center gap-1 rounded-xl bg-[#141416] text-xs font-semibold text-[#E6C98B]">
            <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Staff
          </button>
        </form>
      ) : null}

      <div className="table-wrapper rounded-2xl border border-[#E4DCCD] bg-white">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-[#141416] text-[#E6C98B]">
            <tr>
              <th scope="col" className="px-4 py-3">Name</th>
              <th scope="col" className="px-4 py-3">Email</th>
              <th scope="col" className="px-4 py-3">Role</th>
              <th scope="col" className="px-4 py-3">Status</th>
              <th scope="col" className="px-4 py-3">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F2ECE1]">
            {staff.map((m) => (
              <tr key={m.id}>
                <td className="px-4 py-3 font-semibold">{m.full_name}</td>
                <td className="px-4 py-3">{m.email}</td>
                <td className="px-4 py-3">
                  <select
                    aria-label={`Role for ${m.full_name}`}
                    disabled={profile?.role_code !== 'owner'}
                    value={m.role_code}
                    onChange={(e) => handleRoleChange(m, e.target.value as StaffRole)}
                    className="rounded-lg border border-[#E4DCCD] px-2 py-1"
                  >
                    <option value="waiter">waiter</option>
                    <option value="kitchen">kitchen</option>
                    <option value="cashier">cashier</option>
                    <option value="manager">manager</option>
                    <option value="owner">owner</option>
                  </select>
                </td>
                <td className="px-4 py-3">{m.is_active ? 'Active' : 'Suspended'}</td>
                <td className="px-4 py-3">
                  {profile?.role_code === 'owner' ? (
                    <button
                      type="button"
                      onClick={() => handleToggleActive(m)}
                      className="rounded-lg border border-[#E4DCCD] px-2.5 py-1 font-semibold"
                    >
                      {m.is_active ? 'Deactivate' : 'Reactivate'}
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
