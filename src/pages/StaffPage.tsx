import { useEffect, useState, type FormEvent } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '../context/AuthContext.tsx';
import type { Department, StaffMember } from '../lib/types.ts';
import {
  Card,
  ConfirmDialog,
  EmptyState,
  FormField,
  InlineBanner,
  Modal,
  PageHeader,
  StatusText,
  TableSkeleton,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
} from '../components/UiPrimitives.tsx';

export function StaffPage({ onNotificationsChanged }: { onNotificationsChanged: () => void }) {
  const { apiFetch, user } = useAuth();
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('0');
  const [desigFilter, setDesigFilter] = useState('All');
  const [banner, setBanner] = useState<{ tone: 'error' | 'success'; message: string } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaffMember | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StaffMember | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    fullName: '',
    designation: 'Nurse' as StaffMember['designation'],
    specialty: '',
    departmentId: '',
    phone: '',
    email: '',
    shift: 'Morning' as StaffMember['shift'],
    availability: 'On Duty' as StaffMember['availability'],
    workloadPct: '65',
    patientsAssigned: '3',
  });

  const canManage = user?.role === 'admin' || user?.role === 'manager';

  const loadData = async () => {
    setLoading(true);
    try {
      const [sRes, dRes] = await Promise.all([
        apiFetch<{ staff: StaffMember[] }>('/api/staff'),
        apiFetch<{ departments: Department[] }>('/api/departments'),
      ]);
      setStaff(sRes.staff);
      setDepartments(dRes.departments);
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to load staff roster.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filtered = staff.filter((s) => {
    if (deptFilter !== '0' && String(s.departmentId) !== deptFilter) return false;
    if (desigFilter !== 'All' && s.designation !== desigFilter) return false;
    if (search.trim() && !`${s.staffCode} ${s.fullName} ${s.specialty} ${s.email}`.toLowerCase().includes(search.toLowerCase())) {
      return false;
    }
    return true;
  });

  const deptChartData = departments.map((d) => {
    const active = staff.filter((s) => s.departmentId === d.id && s.availability !== 'On Leave');
    const avgWorkload = active.length
      ? Math.round(active.reduce((acc, s) => acc + s.workloadPct, 0) / active.length)
      : 0;
    return {
      code: d.code,
      active: active.length,
      threshold: d.minStaffThreshold,
      workload: avgWorkload,
    };
  });

  const desigData = (['Doctor', 'Nurse', 'Technician', 'Administrative'] as const).map((role) => ({
    designation: role,
    count: staff.filter((s) => s.designation === role).length,
  }));

  const openAdd = () => {
    setEditing(null);
    setForm({
      fullName: '',
      designation: 'Nurse',
      specialty: '',
      departmentId: String(departments[0]?.id ?? ''),
      phone: '',
      email: '',
      shift: 'Morning',
      availability: 'On Duty',
      workloadPct: '65',
      patientsAssigned: '3',
    });
    setModalOpen(true);
  };

  const openEdit = (s: StaffMember) => {
    setEditing(s);
    setForm({
      fullName: s.fullName,
      designation: s.designation,
      specialty: s.specialty,
      departmentId: String(s.departmentId),
      phone: s.phone,
      email: s.email,
      shift: s.shift,
      availability: s.availability,
      workloadPct: String(s.workloadPct),
      patientsAssigned: String(s.patientsAssigned),
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        fullName: form.fullName.trim(),
        designation: form.designation,
        specialty: form.specialty.trim(),
        departmentId: Number(form.departmentId),
        phone: form.phone.trim(),
        email: form.email.trim(),
        shift: form.shift,
        availability: form.availability,
        workloadPct: Number(form.workloadPct),
        patientsAssigned: Number(form.patientsAssigned),
      };
      if (editing) {
        await apiFetch(`/api/staff/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        setBanner({ tone: 'success', message: `Updated ${payload.fullName}.` });
      } else {
        await apiFetch('/api/staff', { method: 'POST', body: JSON.stringify(payload) });
        setBanner({ tone: 'success', message: `Added ${payload.fullName} to staff roster.` });
      }
      setModalOpen(false);
      onNotificationsChanged();
      loadData();
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Unable to save staff member.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/staff/${deleteTarget.id}`, { method: 'DELETE' });
      setBanner({ tone: 'success', message: `Removed ${deleteTarget.fullName}.` });
      setDeleteTarget(null);
      onNotificationsChanged();
      loadData();
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to remove staff member.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Staff Management"
        subtitle="Manage doctors, nurses, technicians, and administrative personnel with shift assignments and department staffing threshold monitoring."
        actions={
          canManage && (
            <button type="button" onClick={openAdd} className={btnPrimaryCls}>
              <Plus className="w-4 h-4" />
              Add Staff
            </button>
          )
        }
      />

      {banner && (
        <div className="mb-4">
          <InlineBanner tone={banner.tone} message={banner.message} onDismiss={() => setBanner(null)} />
        </div>
      )}

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
        <Card className="lg:col-span-7 p-6">
          <h2 className="text-base font-semibold text-[#0F2942]">Department Staffing vs Minimum Threshold</h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Active clinicians compared to required safe staffing level</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={deptChartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="code" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 10, borderColor: '#CBD5E1', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="active" name="Active Staff" fill="#0F2942" radius={[3, 3, 0, 0]} />
                <Bar dataKey="threshold" name="Min Threshold" fill="#0D9488" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="lg:col-span-5 p-6">
          <h2 className="text-base font-semibold text-[#0F2942]">Role Distribution</h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">Headcount across clinical and administrative roles</p>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={desigData} layout="vertical" margin={{ top: 4, right: 16, left: 20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="designation" width={92} tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ borderRadius: 10, borderColor: '#CBD5E1', fontSize: 12 }} />
                <Bar dataKey="count" name="Staff Count" fill="#0D9488" radius={[0, 3, 3, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Table */}
      <Card className="overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search staff ID, name, or specialty..."
              className={`${inputCls} pl-9`}
            />
          </div>
          <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} className={`${inputCls} md:w-52`}>
            <option value="0">All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={String(d.id)}>
                {d.name}
              </option>
            ))}
          </select>
          <select value={desigFilter} onChange={(e) => setDesigFilter(e.target.value)} className={`${inputCls} md:w-44`}>
            <option value="All">All Roles</option>
            <option value="Doctor">Doctor</option>
            <option value="Nurse">Nurse</option>
            <option value="Technician">Technician</option>
            <option value="Administrative">Administrative</option>
          </select>
        </div>

        {loading ? (
          <TableSkeleton rows={6} cols={7} />
        ) : filtered.length === 0 ? (
          <EmptyState title="No staff records match" description="Try clearing the search or role filter." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Staff ID</th>
                  <th className="py-3 px-4">Name &amp; Specialty</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Shift</th>
                  <th className="py-3 px-4 text-right">Workload</th>
                  <th className="py-3 px-4">Availability</th>
                  {canManage && <th className="py-3 px-4 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">{s.staffCode}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#0F2942]">{s.fullName}</div>
                      <div className="text-xs text-slate-500">{s.specialty} · {s.email}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{s.designation}</td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{s.departmentName}</td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{s.shift}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      <span className={s.workloadPct >= 85 ? 'text-[#B91C1C] font-semibold' : 'text-[#0F2942]'}>
                        {s.workloadPct}%
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusText
                        label={s.availability}
                        tone={
                          s.availability === 'On Leave'
                            ? 'warning'
                            : s.availability === 'Available'
                              ? 'nominal'
                              : 'navy'
                        }
                      />
                    </td>
                    {canManage && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(s)}
                            className="p-1.5 text-slate-500 hover:text-[#0F2942] hover:bg-slate-100 rounded-md cursor-pointer"
                            title="Edit staff"
                            aria-label={`Edit ${s.fullName}`}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          {user?.role === 'admin' && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(s)}
                              className="p-1.5 text-slate-400 hover:text-[#B91C1C] hover:bg-red-50 rounded-md cursor-pointer"
                              title="Remove staff"
                              aria-label={`Remove ${s.fullName}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={modalOpen}
        title={editing ? `Edit Staff — ${editing.staffCode}` : 'Add Staff Member'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Full Name" required>
              <input type="text" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className={inputCls} required />
            </FormField>
            <FormField label="Designation" required>
              <select value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value as StaffMember['designation'] })} className={inputCls}>
                <option value="Doctor">Doctor</option>
                <option value="Nurse">Nurse</option>
                <option value="Technician">Technician</option>
                <option value="Administrative">Administrative</option>
              </select>
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Specialty" required>
              <input type="text" value={form.specialty} onChange={(e) => setForm({ ...form, specialty: e.target.value })} className={inputCls} required />
            </FormField>
            <FormField label="Department" required>
              <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className={inputCls}>
                {departments.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.name}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Phone" required>
              <input type="text" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputCls} required />
            </FormField>
            <FormField label="Email" required>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputCls} required />
            </FormField>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <FormField label="Shift">
              <select value={form.shift} onChange={(e) => setForm({ ...form, shift: e.target.value as StaffMember['shift'] })} className={inputCls}>
                <option value="Morning">Morning</option>
                <option value="Evening">Evening</option>
                <option value="Night">Night</option>
              </select>
            </FormField>
            <FormField label="Availability">
              <select value={form.availability} onChange={(e) => setForm({ ...form, availability: e.target.value as StaffMember['availability'] })} className={inputCls}>
                <option value="On Duty">On Duty</option>
                <option value="Available">Available</option>
                <option value="On Leave">On Leave</option>
              </select>
            </FormField>
            <FormField label="Workload %">
              <input type="number" min={0} max={100} value={form.workloadPct} onChange={(e) => setForm({ ...form, workloadPct: e.target.value })} className={inputCls} />
            </FormField>
            <FormField label="Patients">
              <input type="number" min={0} max={40} value={form.patientsAssigned} onChange={(e) => setForm({ ...form, patientsAssigned: e.target.value })} className={inputCls} />
            </FormField>
          </div>
          <div className="pt-3 flex justify-end gap-2.5 border-t border-slate-100">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={submitting} className={btnPrimaryCls}>{submitting ? 'Saving...' : 'Save Staff'}</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Staff Member"
        description={`Remove ${deleteTarget?.fullName ?? ''} from the roster? Department staffing alerts will automatically recalculate.`}
        confirmLabel="Remove"
        danger
        loading={submitting}
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
