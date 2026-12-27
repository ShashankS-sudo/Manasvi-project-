import { useEffect, useState, type FormEvent } from 'react';
import { Eye, LogOut, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import type { Bed, Department, Patient } from '../lib/types.ts';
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

export function PatientsPage({ onNotificationsChanged }: { onNotificationsChanged: () => void }) {
  const { apiFetch, user } = useAuth();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [beds, setBeds] = useState<Bed[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('0');
  const [statusFilter, setStatusFilter] = useState('All');
  const [banner, setBanner] = useState<{ tone: 'error' | 'success'; message: string } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Patient | null>(null);
  const [viewing, setViewing] = useState<Patient | null>(null);
  const [confirmDischarge, setConfirmDischarge] = useState<Patient | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Patient | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    fullName: '',
    age: '40',
    gender: 'Female' as Patient['gender'],
    contactPhone: '',
    contactEmail: '',
    diagnosis: '',
    departmentId: '',
    bedId: '',
    admissionDate: new Date().toISOString().slice(0, 10),
    status: 'Admitted' as Patient['status'],
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (deptFilter !== '0') qs.set('departmentId', deptFilter);
      if (statusFilter !== 'All') qs.set('status', statusFilter);

      const [pRes, dRes, bRes] = await Promise.all([
        apiFetch<{ patients: Patient[] }>(`/api/patients?${qs.toString()}`),
        apiFetch<{ departments: Department[] }>('/api/departments'),
        apiFetch<{ beds: Bed[] }>('/api/beds'),
      ]);
      setPatients(pRes.patients);
      setDepartments(dRes.departments);
      setBeds(bRes.beds);
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to load patients.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [deptFilter, statusFilter]);

  const openAdd = () => {
    setEditing(null);
    setForm({
      fullName: '',
      age: '40',
      gender: 'Female',
      contactPhone: '',
      contactEmail: '',
      diagnosis: '',
      departmentId: String(departments[0]?.id ?? ''),
      bedId: '',
      admissionDate: new Date().toISOString().slice(0, 10),
      status: 'Admitted',
    });
    setModalOpen(true);
  };

  const openEdit = (p: Patient) => {
    setEditing(p);
    setForm({
      fullName: p.fullName,
      age: String(p.age),
      gender: p.gender,
      contactPhone: p.contactPhone,
      contactEmail: p.contactEmail ?? '',
      diagnosis: p.diagnosis,
      departmentId: String(p.departmentId),
      bedId: p.bedId ? String(p.bedId) : '',
      admissionDate: p.admissionDate,
      status: p.status,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (form.fullName.trim().length < 2 || !form.contactPhone.trim() || !form.diagnosis.trim()) {
      setBanner({ tone: 'error', message: 'Please complete all required patient fields.' });
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        fullName: form.fullName.trim(),
        age: Number(form.age),
        gender: form.gender,
        contactPhone: form.contactPhone.trim(),
        contactEmail: form.contactEmail.trim(),
        diagnosis: form.diagnosis.trim(),
        departmentId: Number(form.departmentId),
        bedId: form.bedId ? Number(form.bedId) : null,
        admissionDate: form.admissionDate,
        status: form.status,
      };
      if (editing) {
        await apiFetch(`/api/patients/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setBanner({ tone: 'success', message: `Updated patient record for ${payload.fullName}.` });
      } else {
        await apiFetch('/api/patients', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setBanner({ tone: 'success', message: `Admitted ${payload.fullName} successfully.` });
      }
      setModalOpen(false);
      onNotificationsChanged();
      loadData();
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Unable to save patient.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDischarge = async () => {
    if (!confirmDischarge) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/patients/${confirmDischarge.id}/discharge`, { method: 'POST' });
      setBanner({
        tone: 'success',
        message: `Discharged ${confirmDischarge.fullName} and released any assigned bed.`,
      });
      setConfirmDischarge(null);
      onNotificationsChanged();
      loadData();
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Discharge failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/patients/${confirmDelete.id}`, { method: 'DELETE' });
      setBanner({ tone: 'success', message: `Deleted record ${confirmDelete.patientCode}.` });
      setConfirmDelete(null);
      loadData();
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const selectableBeds = beds.filter(
    (b) =>
      b.status === 'Available' ||
      b.status === 'Reserved' ||
      (editing && editing.bedId === b.id),
  );

  const toneForStatus = (status: Patient['status']) =>
    status === 'Critical'
      ? 'critical'
      : status === 'Under Observation'
        ? 'warning'
        : status === 'Discharged'
          ? 'neutral'
          : 'nominal';

  return (
    <div>
      <PageHeader
        title="Patient Management"
        subtitle="Manage admissions, department assignments, bed allocations, and discharges. Discharging a patient automatically releases their assigned bed."
        actions={
          <button type="button" onClick={openAdd} className={btnPrimaryCls}>
            <Plus className="w-4 h-4" />
            Admit Patient
          </button>
        }
      />

      {banner && (
        <div className="mb-4">
          <InlineBanner tone={banner.tone} message={banner.message} onDismiss={() => setBanner(null)} />
        </div>
      )}

      <Card className="overflow-hidden">
        {/* Filters */}
        <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadData()}
              placeholder="Search by patient ID, name, diagnosis, or bed..."
              className={`${inputCls} pl-9`}
            />
          </div>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className={`${inputCls} md:w-52`}
            aria-label="Filter by department"
          >
            <option value="0">All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={String(d.id)}>
                {d.name}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className={`${inputCls} md:w-48`}
            aria-label="Filter by status"
          >
            <option value="All">All Statuses</option>
            <option value="Admitted">Admitted</option>
            <option value="Critical">Critical</option>
            <option value="Under Observation">Under Observation</option>
            <option value="Discharged">Discharged</option>
          </select>
          <button type="button" onClick={loadData} className={btnSecondaryCls}>
            Apply
          </button>
        </div>

        {loading ? (
          <TableSkeleton rows={7} cols={7} />
        ) : patients.length === 0 ? (
          <EmptyState
            title="No patients match your filter"
            description="Adjust your search criteria or admit a new patient to start tracking department occupancy."
            action={
              <button type="button" onClick={openAdd} className={btnPrimaryCls}>
                <Plus className="w-4 h-4" />
                Admit Patient
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Patient ID</th>
                  <th className="py-3 px-4">Name</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Bed</th>
                  <th className="py-3 px-4">Admitted</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {patients.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">{p.patientCode}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#0F2942]">{p.fullName}</div>
                      <div className="text-xs text-slate-500">
                        {p.age} yrs · {p.gender} · {p.diagnosis}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{p.departmentName}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {p.bedCode ?? 'Unassigned'}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {p.admissionDate}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusText label={p.status} tone={toneForStatus(p.status)} />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setViewing(p)}
                          className="p-1.5 text-slate-500 hover:text-[#0F2942] hover:bg-slate-100 rounded-md cursor-pointer"
                          title="View profile"
                          aria-label={`View ${p.fullName}`}
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(p)}
                          className="p-1.5 text-slate-500 hover:text-[#0F2942] hover:bg-slate-100 rounded-md cursor-pointer"
                          title="Edit patient"
                          aria-label={`Edit ${p.fullName}`}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {p.status !== 'Discharged' && (
                          <button
                            type="button"
                            onClick={() => setConfirmDischarge(p)}
                            className="p-1.5 text-slate-500 hover:text-[#0D9488] hover:bg-teal-50 rounded-md cursor-pointer"
                            title="Discharge patient"
                            aria-label={`Discharge ${p.fullName}`}
                          >
                            <LogOut className="w-4 h-4" />
                          </button>
                        )}
                        {user?.role === 'admin' && (
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(p)}
                            className="p-1.5 text-slate-400 hover:text-[#B91C1C] hover:bg-red-50 rounded-md cursor-pointer"
                            title="Delete record"
                            aria-label={`Delete ${p.fullName}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Add / Edit Modal */}
      <Modal
        open={modalOpen}
        title={editing ? `Edit Patient — ${editing.patientCode}` : 'Admit New Patient'}
        subtitle="Synthetic demonstration records only. Assigning a bed marks it Occupied automatically."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Full Name" required>
              <input
                type="text"
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className={inputCls}
                required
              />
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Age" required>
                <input
                  type="number"
                  min={0}
                  max={125}
                  value={form.age}
                  onChange={(e) => setForm({ ...form, age: e.target.value })}
                  className={inputCls}
                  required
                />
              </FormField>
              <FormField label="Gender" required>
                <select
                  value={form.gender}
                  onChange={(e) => setForm({ ...form, gender: e.target.value as Patient['gender'] })}
                  className={inputCls}
                >
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                  <option value="Other">Other</option>
                </select>
              </FormField>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Contact Phone" required>
              <input
                type="text"
                value={form.contactPhone}
                onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                placeholder="555-0142"
                className={inputCls}
                required
              />
            </FormField>
            <FormField label="Contact Email">
              <input
                type="email"
                value={form.contactEmail}
                onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                placeholder="patient@example.org"
                className={inputCls}
              />
            </FormField>
          </div>

          <FormField label="Primary Diagnosis / Reason" required>
            <input
              type="text"
              value={form.diagnosis}
              onChange={(e) => setForm({ ...form, diagnosis: e.target.value })}
              placeholder="e.g. Community-acquired pneumonia"
              className={inputCls}
              required
            />
          </FormField>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Department" required>
              <select
                value={form.departmentId}
                onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
                className={inputCls}
                required
              >
                {departments.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Assign Bed (Optional)">
              <select
                value={form.bedId}
                onChange={(e) => setForm({ ...form, bedId: e.target.value })}
                className={inputCls}
              >
                <option value="">No bed assigned yet</option>
                {selectableBeds.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.bedCode} · {b.ward} ({b.departmentName})
                  </option>
                ))}
              </select>
            </FormField>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Admission Date" required>
              <input
                type="date"
                value={form.admissionDate}
                onChange={(e) => setForm({ ...form, admissionDate: e.target.value })}
                className={inputCls}
                required
              />
            </FormField>
            <FormField label="Admission Status" required>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as Patient['status'] })}
                className={inputCls}
              >
                <option value="Admitted">Admitted</option>
                <option value="Under Observation">Under Observation</option>
                <option value="Critical">Critical</option>
                <option value="Discharged">Discharged</option>
              </select>
            </FormField>
          </div>

          <div className="pt-3 flex items-center justify-end gap-2.5 border-t border-slate-100">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={submitting} className={btnPrimaryCls}>
              {submitting ? 'Saving...' : editing ? 'Save Changes' : 'Admit Patient'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Profile Drawer/Modal */}
      <Modal
        open={Boolean(viewing)}
        title={viewing ? viewing.fullName : ''}
        subtitle={viewing ? `${viewing.patientCode} · ${viewing.departmentName}` : ''}
        onClose={() => setViewing(null)}
        maxWidth="max-w-md"
      >
        {viewing && (
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between py-2 border-b border-slate-100">
              <dt className="text-slate-500">Status</dt>
              <dd>
                <StatusText label={viewing.status} tone={toneForStatus(viewing.status)} />
              </dd>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100">
              <dt className="text-slate-500">Age / Gender</dt>
              <dd className="font-medium text-[#0F2942] tabular-nums">
                {viewing.age} yrs · {viewing.gender}
              </dd>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100">
              <dt className="text-slate-500">Assigned Bed</dt>
              <dd className="font-mono text-[#0F2942]">
                {viewing.bedCode ? `${viewing.bedCode} (${viewing.ward})` : 'Unassigned'}
              </dd>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100">
              <dt className="text-slate-500">Diagnosis</dt>
              <dd className="font-medium text-[#0F2942] text-right max-w-[60%]">{viewing.diagnosis}</dd>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100">
              <dt className="text-slate-500">Admission Date</dt>
              <dd className="font-mono text-slate-700">{viewing.admissionDate}</dd>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100">
              <dt className="text-slate-500">Discharge Date</dt>
              <dd className="font-mono text-slate-700">{viewing.dischargeDate ?? '—'}</dd>
            </div>
            <div className="flex justify-between py-2 border-b border-slate-100">
              <dt className="text-slate-500">Phone</dt>
              <dd className="font-mono text-slate-700">{viewing.contactPhone}</dd>
            </div>
            <div className="flex justify-between py-2">
              <dt className="text-slate-500">Email</dt>
              <dd className="text-slate-700">{viewing.contactEmail ?? '—'}</dd>
            </div>
          </dl>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDischarge)}
        title="Discharge Patient"
        description={`Confirm discharge for ${confirmDischarge?.fullName ?? ''}?${
          confirmDischarge?.bedCode ? ` Bed ${confirmDischarge.bedCode} will be released and marked Available.` : ''
        }`}
        confirmLabel="Confirm Discharge"
        loading={submitting}
        onConfirm={handleDischarge}
        onClose={() => setConfirmDischarge(null)}
      />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="Delete Patient Record"
        description={`Permanently delete ${confirmDelete?.patientCode ?? ''} (${confirmDelete?.fullName ?? ''})? This action cannot be undone.`}
        confirmLabel="Delete Record"
        danger
        loading={submitting}
        onConfirm={handleDelete}
        onClose={() => setConfirmDelete(null)}
      />
    </div>
  );
}
