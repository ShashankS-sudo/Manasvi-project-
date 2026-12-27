import { useEffect, useState, type FormEvent } from 'react';
import { BedDouble, Pencil, Plus, Search, Trash2, UserPlus, X } from 'lucide-react';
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
  btnTealCls,
  inputCls,
} from '../components/UiPrimitives.tsx';

const WARDS: Array<'All' | Bed['ward']> = ['All', 'General Ward', 'ICU', 'Emergency', 'Private Ward'];

export function BedsPage({ onNotificationsChanged }: { onNotificationsChanged: () => void }) {
  const { apiFetch, user } = useAuth();
  const [beds, setBeds] = useState<Bed[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [activePatients, setActivePatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [wardFilter, setWardFilter] = useState<'All' | Bed['ward']>('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [banner, setBanner] = useState<{ tone: 'error' | 'success'; message: string } | null>(null);

  const [bedModal, setBedModal] = useState(false);
  const [editing, setEditing] = useState<Bed | null>(null);
  const [allocateTarget, setAllocateTarget] = useState<Bed | null>(null);
  const [selectedPatientId, setSelectedPatientId] = useState('');
  const [releaseTarget, setReleaseTarget] = useState<Bed | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Bed | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    bedCode: '',
    ward: 'General Ward' as Bed['ward'],
    departmentId: '',
    status: 'Available' as Bed['status'],
    dailyRate: '420',
    notes: '',
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const [bRes, dRes, pRes] = await Promise.all([
        apiFetch<{ beds: Bed[] }>('/api/beds'),
        apiFetch<{ departments: Department[] }>('/api/departments'),
        apiFetch<{ patients: Patient[] }>('/api/patients'),
      ]);
      setBeds(bRes.beds);
      setDepartments(dRes.departments);
      setActivePatients(pRes.patients.filter((p) => p.status !== 'Discharged'));
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to load beds.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filteredBeds = beds.filter((b) => {
    if (wardFilter !== 'All' && b.ward !== wardFilter) return false;
    if (statusFilter !== 'All' && b.status !== statusFilter) return false;
    if (search.trim() && !`${b.bedCode} ${b.departmentName} ${b.patientName ?? ''}`.toLowerCase().includes(search.toLowerCase())) {
      return false;
    }
    return true;
  });

  // Ward summary stats
  const wardSummary = (['General Ward', 'ICU', 'Emergency', 'Private Ward'] as const).map((w) => {
    const list = beds.filter((b) => b.ward === w);
    const occ = list.filter((b) => b.status === 'Occupied').length;
    const avail = list.filter((b) => b.status === 'Available').length;
    return {
      ward: w,
      total: list.length,
      occupied: occ,
      available: avail,
      rate: list.length > 0 ? Math.round((occ / list.length) * 100) : 0,
    };
  });

  const canManage = user?.role === 'admin' || user?.role === 'manager';

  const openAdd = () => {
    setEditing(null);
    setForm({
      bedCode: '',
      ward: 'General Ward',
      departmentId: String(departments[0]?.id ?? ''),
      status: 'Available',
      dailyRate: '420',
      notes: '',
    });
    setBedModal(true);
  };

  const openEdit = (b: Bed) => {
    setEditing(b);
    setForm({
      bedCode: b.bedCode,
      ward: b.ward,
      departmentId: String(b.departmentId),
      status: b.status,
      dailyRate: String(b.dailyRate),
      notes: b.notes ?? '',
    });
    setBedModal(true);
  };

  const saveBed = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        bedCode: form.bedCode.trim(),
        ward: form.ward,
        departmentId: Number(form.departmentId),
        status: form.status,
        dailyRate: Number(form.dailyRate),
        notes: form.notes.trim(),
      };
      if (editing) {
        await apiFetch(`/api/beds/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setBanner({ tone: 'success', message: `Updated bed ${payload.bedCode}.` });
      } else {
        await apiFetch('/api/beds', { method: 'POST', body: JSON.stringify(payload) });
        setBanner({ tone: 'success', message: `Added bed ${payload.bedCode}.` });
      }
      setBedModal(false);
      onNotificationsChanged();
      loadData();
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Unable to save bed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAllocate = async (e: FormEvent) => {
    e.preventDefault();
    if (!allocateTarget || !selectedPatientId) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/beds/${allocateTarget.id}/allocate`, {
        method: 'POST',
        body: JSON.stringify({ patientId: Number(selectedPatientId) }),
      });
      setBanner({ tone: 'success', message: `Allocated bed ${allocateTarget.bedCode}.` });
      setAllocateTarget(null);
      setSelectedPatientId('');
      onNotificationsChanged();
      loadData();
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Allocation failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRelease = async () => {
    if (!releaseTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/beds/${releaseTarget.id}/release`, { method: 'POST' });
      setBanner({ tone: 'success', message: `Released bed ${releaseTarget.bedCode} and marked Available.` });
      setReleaseTarget(null);
      onNotificationsChanged();
      loadData();
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Release failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/beds/${deleteTarget.id}`, { method: 'DELETE' });
      setBanner({ tone: 'success', message: `Removed bed ${deleteTarget.bedCode}.` });
      setDeleteTarget(null);
      loadData();
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const statusTone = (status: Bed['status']) =>
    status === 'Available'
      ? 'nominal'
      : status === 'Occupied'
        ? 'navy'
        : status === 'Reserved'
          ? 'warning'
          : 'critical';

  return (
    <div>
      <PageHeader
        title="Bed Management"
        subtitle="Track bed capacity across wards, allocate available beds to active patients, and release beds on turnover or discharge."
        actions={
          canManage && (
            <button type="button" onClick={openAdd} className={btnPrimaryCls}>
              <Plus className="w-4 h-4" />
              Add Bed
            </button>
          )
        }
      />

      {banner && (
        <div className="mb-4">
          <InlineBanner tone={banner.tone} message={banner.message} onDismiss={() => setBanner(null)} />
        </div>
      )}

      {/* Ward Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {wardSummary.map((ws) => (
          <Card key={ws.ward} className="p-5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="font-medium text-[#0F2942]">{ws.ward}</span>
              <span className="font-mono tabular-nums">{ws.rate}% occupied</span>
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-semibold tabular-nums font-mono text-[#0F2942]">{ws.available}</span>
              <span className="text-xs text-slate-500">available of {ws.total} beds</span>
            </div>
            <div className="mt-3 h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full ${ws.rate >= 85 ? 'bg-[#B91C1C]' : ws.rate >= 70 ? 'bg-[#B45309]' : 'bg-[#0D9488]'}`}
                style={{ width: `${ws.rate}%` }}
              />
            </div>
          </Card>
        ))}
      </div>

      {/* Filters */}
      <Card className="p-4 mb-6 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {WARDS.map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => setWardFilter(w)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                wardFilter === w ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-[#0F2942]'
              }`}
            >
              {w}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search bed ID or patient..."
              className={`${inputCls} pl-9 sm:w-56`}
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className={`${inputCls} sm:w-40`}
            aria-label="Filter by bed status"
          >
            <option value="All">All Statuses</option>
            <option value="Available">Available</option>
            <option value="Occupied">Occupied</option>
            <option value="Reserved">Reserved</option>
            <option value="Maintenance">Maintenance</option>
          </select>
        </div>
      </Card>

      {/* Interactive Bed Grid */}
      {loading ? (
        <Card>
          <TableSkeleton rows={6} cols={4} />
        </Card>
      ) : filteredBeds.length === 0 ? (
        <Card>
          <EmptyState
            title="No beds found"
            description="Adjust the ward or status filters to view matching beds."
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredBeds.map((b) => (
            <Card key={b.id} className="p-4 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <BedDouble className="w-4 h-4 text-[#0F2942] shrink-0" />
                      <span className="font-mono text-sm font-semibold text-[#0F2942]">{b.bedCode}</span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      {b.ward} · {b.departmentName}
                    </p>
                  </div>
                  <StatusText label={b.status} tone={statusTone(b.status)} />
                </div>

                <div className="mt-4 pt-3 border-t border-slate-100 text-xs">
                  {b.patientName ? (
                    <div>
                      <span className="text-slate-400">Assigned Patient</span>
                      <p className="font-medium text-[#0F2942] mt-0.5">{b.patientName}</p>
                      <p className="font-mono text-slate-500">{b.patientCode}</p>
                    </div>
                  ) : (
                    <div>
                      <span className="text-slate-400">Availability</span>
                      <p className="text-slate-600 mt-0.5">
                        {b.notes || (b.status === 'Available' ? 'Ready for admission' : b.status)}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                {(b.status === 'Available' || b.status === 'Reserved') && (
                  <button
                    type="button"
                    onClick={() => {
                      setAllocateTarget(b);
                      setSelectedPatientId(String(activePatients.find((p) => !p.bedId)?.id ?? activePatients[0]?.id ?? ''));
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0D9488] hover:text-[#0F766E] cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Allocate
                  </button>
                )}
                {b.status === 'Occupied' && (
                  <button
                    type="button"
                    onClick={() => setReleaseTarget(b)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B45309] hover:text-[#92400E] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Release
                  </button>
                )}
                {b.status === 'Maintenance' && (
                  <span className="text-xs text-slate-400">Blocked</span>
                )}

                <div className="flex items-center gap-1 ml-auto">
                  <button
                    type="button"
                    onClick={() => openEdit(b)}
                    className="p-1 text-slate-400 hover:text-[#0F2942] rounded cursor-pointer"
                    title="Edit bed"
                    aria-label={`Edit ${b.bedCode}`}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  {user?.role === 'admin' && b.status !== 'Occupied' && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(b)}
                      className="p-1 text-slate-400 hover:text-[#B91C1C] rounded cursor-pointer"
                      title="Delete bed"
                      aria-label={`Delete ${b.bedCode}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Add / Edit Bed Modal */}
      <Modal
        open={bedModal}
        title={editing ? `Edit Bed — ${editing.bedCode}` : 'Add Hospital Bed'}
        onClose={() => setBedModal(false)}
        maxWidth="max-w-md"
      >
        <form onSubmit={saveBed} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Bed ID" required>
              <input
                type="text"
                value={form.bedCode}
                onChange={(e) => setForm({ ...form, bedCode: e.target.value })}
                placeholder="GEN-310"
                className={inputCls}
                required
              />
            </FormField>
            <FormField label="Ward" required>
              <select
                value={form.ward}
                onChange={(e) => setForm({ ...form, ward: e.target.value as Bed['ward'] })}
                className={inputCls}
              >
                <option value="General Ward">General Ward</option>
                <option value="ICU">ICU</option>
                <option value="Emergency">Emergency</option>
                <option value="Private Ward">Private Ward</option>
              </select>
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="Department" required>
              <select
                value={form.departmentId}
                onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
                className={inputCls}
              >
                {departments.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Status" required>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as Bed['status'] })}
                className={inputCls}
              >
                <option value="Available">Available</option>
                <option value="Occupied">Occupied</option>
                <option value="Reserved">Reserved</option>
                <option value="Maintenance">Maintenance</option>
              </select>
            </FormField>
          </div>
          <FormField label="Daily Rate ($)" required>
            <input
              type="number"
              min={0}
              value={form.dailyRate}
              onChange={(e) => setForm({ ...form, dailyRate: e.target.value })}
              className={inputCls}
              required
            />
          </FormField>
          <FormField label="Notes">
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Telemetry ready, isolation capable..."
              className={inputCls}
            />
          </FormField>
          <div className="pt-3 flex justify-end gap-2.5 border-t border-slate-100">
            <button type="button" onClick={() => setBedModal(false)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={submitting} className={btnPrimaryCls}>
              {submitting ? 'Saving...' : 'Save Bed'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Allocate Bed Modal */}
      <Modal
        open={Boolean(allocateTarget)}
        title={`Allocate Bed ${allocateTarget?.bedCode ?? ''}`}
        subtitle={`${allocateTarget?.ward ?? ''} · ${allocateTarget?.departmentName ?? ''}`}
        onClose={() => setAllocateTarget(null)}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleAllocate} className="space-y-4">
          <FormField label="Select Active Patient" required>
            <select
              value={selectedPatientId}
              onChange={(e) => setSelectedPatientId(e.target.value)}
              className={inputCls}
              required
            >
              <option value="">Choose a patient...</option>
              {activePatients.map((p) => (
                <option key={p.id} value={String(p.id)}>
                  {p.patientCode} · {p.fullName} {p.bedCode ? `(current: ${p.bedCode})` : '(unassigned)'}
                </option>
              ))}
            </select>
          </FormField>
          <div className="pt-3 flex justify-end gap-2.5 border-t border-slate-100">
            <button type="button" onClick={() => setAllocateTarget(null)} className={btnSecondaryCls}>
              Cancel
            </button>
            <button type="submit" disabled={submitting || !selectedPatientId} className={btnTealCls}>
              {submitting ? 'Allocating...' : 'Confirm Allocation'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(releaseTarget)}
        title="Release Bed"
        description={`Release ${releaseTarget?.bedCode ?? ''} and mark it Available? Any currently assigned patient will be marked unassigned.`}
        confirmLabel="Release Bed"
        loading={submitting}
        onConfirm={handleRelease}
        onClose={() => setReleaseTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Bed"
        description={`Remove bed ${deleteTarget?.bedCode ?? ''} from inventory?`}
        confirmLabel="Delete Bed"
        danger
        loading={submitting}
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
