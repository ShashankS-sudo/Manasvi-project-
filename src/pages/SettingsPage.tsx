import { useEffect, useState, type FormEvent } from 'react';
import { RefreshCw, Save, Shield } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import type { Department, ManagedUser, RoleName } from '../lib/types.ts';
import {
  Card,
  ConfirmDialog,
  FormField,
  InlineBanner,
  PageHeader,
  StatusText,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
} from '../components/UiPrimitives.tsx';

export function SettingsPage({ onNotificationsChanged }: { onNotificationsChanged: () => void }) {
  const { apiFetch, user } = useAuth();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [usersList, setUsersList] = useState<ManagedUser[]>([]);
  const [banner, setBanner] = useState<{ tone: 'error' | 'success'; message: string } | null>(null);
  const [resetConfirm, setResetConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const isAdmin = user?.role === 'admin';

  const loadData = async () => {
    try {
      const dRes = await apiFetch<{ departments: Department[] }>('/api/departments');
      setDepartments(dRes.departments);
      if (isAdmin) {
        const uRes = await apiFetch<{ users: ManagedUser[] }>('/api/users');
        setUsersList(uRes.users);
      }
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to load settings.' });
    }
  };

  useEffect(() => {
    loadData();
  }, [isAdmin]);

  const updateDeptThreshold = async (dept: Department, minStaff: number, occPct: number) => {
    try {
      await apiFetch(`/api/departments/${dept.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ minStaffThreshold: minStaff, occupancyAlertPct: occPct }),
      });
      setBanner({ tone: 'success', message: `Saved alert thresholds for ${dept.name}.` });
      loadData();
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to save thresholds.' });
    }
  };

  const updateUserRole = async (id: number, role: RoleName) => {
    try {
      await apiFetch(`/api/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      setBanner({ tone: 'success', message: 'Updated account role.' });
      loadData();
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Role update failed.' });
    }
  };

  const toggleUserActive = async (u: ManagedUser) => {
    try {
      await apiFetch(`/api/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      setBanner({ tone: 'success', message: `${u.email} ${!u.isActive ? 'reactivated' : 'deactivated'}.` });
      loadData();
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Status update failed.' });
    }
  };

  const handlePasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      setBanner({ tone: 'error', message: 'New password must be at least 8 characters.' });
      return;
    }
    setBusy(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: currentPassword || undefined,
          newPassword,
        }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setBanner({ tone: 'success', message: 'Account password updated successfully.' });
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Password change failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleResetDemo = async () => {
    setBusy(true);
    try {
      await apiFetch('/api/settings/reset-demo', { method: 'POST' });
      setResetConfirm(false);
      onNotificationsChanged();
      loadData();
      setBanner({ tone: 'success', message: 'Synthetic hospital demonstration data restored.' });
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Reset failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings & Governance"
        subtitle="Manage your profile security, department alert thresholds, user role assignments, and demonstration dataset."
      />

      {banner && <InlineBanner tone={banner.tone} message={banner.message} onDismiss={() => setBanner(null)} />}

      {/* Profile & Security */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-5 p-6">
          <div className="flex items-center gap-2.5 mb-4">
            <Shield className="w-4 h-4 text-[#0D9488]" />
            <h2 className="text-base font-semibold text-[#0F2942]">Account Profile</h2>
          </div>
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between py-2 border-b border-slate-100">
              <dt className="text-slate-500">Full Name</dt>
              <dd className="font-medium text-[#0F2942]">{user?.fullName}</dd>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100">
              <dt className="text-slate-500">Email</dt>
              <dd className="text-slate-700">{user?.email}</dd>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100">
              <dt className="text-slate-500">Role</dt>
              <dd className="font-medium text-[#0F766E]">{user?.roleLabel}</dd>
            </div>
            <div className="flex justify-between py-2">
              <dt className="text-slate-500">Sign-in Method</dt>
              <dd className="text-slate-700 capitalize">{user?.authProvider}</dd>
            </div>
          </dl>
        </Card>

        <Card className="lg:col-span-7 p-6">
          <h2 className="text-base font-semibold text-[#0F2942] mb-1">Password &amp; Access Security</h2>
          <p className="text-xs text-slate-500 mb-4">
            Set or update your password for email/password sign-in (stored securely using salted scrypt hashing).
          </p>
          <form onSubmit={handlePasswordChange} className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            {user?.authProvider === 'password' && (
              <FormField label="Current Password" required>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className={inputCls}
                  required
                />
              </FormField>
            )}
            <FormField label="New Password (min 8 chars)" required>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className={inputCls}
                required
              />
            </FormField>
            <div>
              <button type="submit" disabled={busy} className={btnPrimaryCls}>
                <Save className="w-4 h-4" />
                Update Password
              </button>
            </div>
          </form>
        </Card>
      </div>

      {/* Department Alert Thresholds */}
      {isAdmin && (
        <Card className="overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-[#0F2942]">Department Alert Thresholds</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Configure when occupancy and staffing alerts trigger across notifications and recommendations.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-xs font-medium text-slate-600">
                  <th className="py-3 px-6">Department</th>
                  <th className="py-3 px-4">Floor</th>
                  <th className="py-3 px-4">Head</th>
                  <th className="py-3 px-4">Min Active Staff</th>
                  <th className="py-3 px-4">Occupancy Alert %</th>
                  <th className="py-3 px-6 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {departments.map((d) => (
                  <ThresholdRow key={d.id} dept={d} onSave={updateDeptThreshold} />
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* User & Role Management */}
      {isAdmin && (
        <Card className="overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-[#0F2942]">User Accounts &amp; Role-Based Access</h2>
            <p className="text-xs text-slate-500 mt-0.5">Assign Administrator, Department Manager, or Hospital Staff permissions.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-xs font-medium text-slate-600">
                  <th className="py-3 px-6">User</th>
                  <th className="py-3 px-4">Provider</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {usersList.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 px-6">
                      <div className="font-medium text-[#0F2942]">{u.fullName}</div>
                      <div className="text-xs text-slate-500">{u.email}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 capitalize">{u.authProvider}</td>
                    <td className="py-3 px-4">
                      <select
                        value={u.role}
                        onChange={(e) => updateUserRole(u.id, e.target.value as RoleName)}
                        className="text-xs border border-slate-300 rounded-md px-2.5 py-1.5 bg-white text-[#0F2942]"
                      >
                        <option value="admin">Administrator</option>
                        <option value="manager">Department Manager</option>
                        <option value="staff">Hospital Staff</option>
                      </select>
                    </td>
                    <td className="py-3 px-4">
                      <StatusText label={u.isActive ? 'Active' : 'Disabled'} tone={u.isActive ? 'nominal' : 'critical'} />
                    </td>
                    <td className="py-3 px-6 text-right">
                      {u.id !== user?.id && (
                        <button
                          type="button"
                          onClick={() => toggleUserActive(u)}
                          className="text-xs font-medium text-slate-600 hover:text-[#0F2942] underline underline-offset-2 cursor-pointer"
                        >
                          {u.isActive ? 'Deactivate' : 'Reactivate'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Demo Data Reset */}
      {isAdmin && (
        <Card className="p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#0F2942]">Demonstration Dataset</h2>
            <p className="text-xs text-slate-500 mt-1">
              Restore the synthetic hospital records (6 departments, 44 beds, 29 patients, 29 staff, 90 days of metrics) and regenerate forecasts.
            </p>
          </div>
          <button type="button" onClick={() => setResetConfirm(true)} className={btnSecondaryCls}>
            <RefreshCw className="w-4 h-4" />
            Reset Demo Data
          </button>
        </Card>
      )}

      <ConfirmDialog
        open={resetConfirm}
        title="Restore Demonstration Data"
        description="This will replace current patient, bed, staff, equipment, inventory, and alert records with the initial synthetic hospital dataset. User accounts are preserved."
        confirmLabel="Restore Dataset"
        danger
        loading={busy}
        onConfirm={handleResetDemo}
        onClose={() => setResetConfirm(false)}
      />
    </div>
  );
}

function ThresholdRow({
  dept,
  onSave,
}: {
  dept: Department;
  onSave: (dept: Department, minStaff: number, occPct: number) => void;
}) {
  const [minStaff, setMinStaff] = useState(String(dept.minStaffThreshold));
  const [occPct, setOccPct] = useState(String(dept.occupancyAlertPct));

  return (
    <tr>
      <td className="py-3 px-6 font-medium text-[#0F2942] whitespace-nowrap">
        {dept.name} <span className="text-xs font-mono text-slate-400">({dept.code})</span>
      </td>
      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{dept.floor}</td>
      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{dept.headName}</td>
      <td className="py-3 px-4">
        <input
          type="number"
          min={1}
          max={100}
          value={minStaff}
          onChange={(e) => setMinStaff(e.target.value)}
          className="w-20 px-2.5 py-1 text-sm font-mono border border-slate-300 rounded-md"
        />
      </td>
      <td className="py-3 px-4">
        <input
          type="number"
          min={40}
          max={100}
          value={occPct}
          onChange={(e) => setOccPct(e.target.value)}
          className="w-20 px-2.5 py-1 text-sm font-mono border border-slate-300 rounded-md"
        />
      </td>
      <td className="py-3 px-6 text-right">
        <button
          type="button"
          onClick={() => onSave(dept, Number(minStaff), Number(occPct))}
          className="text-xs font-medium text-[#0D9488] hover:text-[#0F766E] cursor-pointer"
        >
          Save
        </button>
      </td>
    </tr>
  );
}
