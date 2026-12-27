import { useEffect, useState, type FormEvent } from 'react';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import type { Department, EquipmentItem } from '../lib/types.ts';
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

export function EquipmentPage({ onNotificationsChanged }: { onNotificationsChanged: () => void }) {
  const { apiFetch, user } = useAuth();
  const [items, setItems] = useState<EquipmentItem[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [banner, setBanner] = useState<{ tone: 'error' | 'success'; message: string } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<EquipmentItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EquipmentItem | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const today = new Date().toISOString().slice(0, 10);
  const nextMonth = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

  const [form, setForm] = useState({
    name: '',
    category: 'Diagnostic',
    departmentId: '',
    quantity: '4',
    availableQty: '2',
    status: 'Available' as EquipmentItem['status'],
    utilizationPct: '50',
    lastMaintenanceDate: today,
    nextMaintenanceDate: nextMonth,
    notes: '',
  });

  const canManage = user?.role === 'admin' || user?.role === 'manager';

  const loadData = async () => {
    setLoading(true);
    try {
      const [eRes, dRes] = await Promise.all([
        apiFetch<{ equipment: EquipmentItem[] }>('/api/equipment'),
        apiFetch<{ departments: Department[] }>('/api/departments'),
      ]);
      setItems(eRes.equipment);
      setDepartments(dRes.departments);
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to load equipment.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filtered = items.filter((e) => {
    if (statusFilter !== 'All' && e.status !== statusFilter) return false;
    if (search.trim() && !`${e.equipmentCode} ${e.name} ${e.category} ${e.departmentName}`.toLowerCase().includes(search.toLowerCase())) {
      return false;
    }
    return true;
  });

  const totalUnits = items.reduce((a, b) => a + b.quantity, 0);
  const availUnits = items.reduce((a, b) => a + b.availableQty, 0);
  const maintenanceCount = items.filter((e) => e.status === 'Maintenance').length;

  const openAdd = () => {
    setEditing(null);
    setForm({
      name: '',
      category: 'Diagnostic',
      departmentId: String(departments[0]?.id ?? ''),
      quantity: '4',
      availableQty: '4',
      status: 'Available',
      utilizationPct: '45',
      lastMaintenanceDate: today,
      nextMaintenanceDate: nextMonth,
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (e: EquipmentItem) => {
    setEditing(e);
    setForm({
      name: e.name,
      category: e.category,
      departmentId: String(e.departmentId),
      quantity: String(e.quantity),
      availableQty: String(e.availableQty),
      status: e.status,
      utilizationPct: String(e.utilizationPct),
      lastMaintenanceDate: e.lastMaintenanceDate,
      nextMaintenanceDate: e.nextMaintenanceDate,
      notes: e.notes ?? '',
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        name: form.name.trim(),
        category: form.category,
        departmentId: Number(form.departmentId),
        quantity: Number(form.quantity),
        availableQty: Number(form.availableQty),
        status: form.status,
        utilizationPct: Number(form.utilizationPct),
        lastMaintenanceDate: form.lastMaintenanceDate,
        nextMaintenanceDate: form.nextMaintenanceDate,
        notes: form.notes.trim(),
      };
      if (editing) {
        await apiFetch(`/api/equipment/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        setBanner({ tone: 'success', message: `Updated ${payload.name}.` });
      } else {
        await apiFetch('/api/equipment', { method: 'POST', body: JSON.stringify(payload) });
        setBanner({ tone: 'success', message: `Added ${payload.name} to equipment fleet.` });
      }
      setModalOpen(false);
      onNotificationsChanged();
      loadData();
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Unable to save equipment.' });
    } finally {
      setSubmitting(false);
    }
  };

  const quickStatus = async (item: EquipmentItem, status: EquipmentItem['status']) => {
    try {
      await apiFetch(`/api/equipment/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setBanner({ tone: 'success', message: `${item.name} marked ${status}.` });
      onNotificationsChanged();
      loadData();
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Status update failed.' });
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/equipment/${deleteTarget.id}`, { method: 'DELETE' });
      setBanner({ tone: 'success', message: `Removed ${deleteTarget.name}.` });
      setDeleteTarget(null);
      loadData();
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Medical Equipment Management"
        subtitle="Track diagnostic, monitoring, surgical, and life-support assets with utilization metrics and maintenance schedules."
        actions={
          canManage && (
            <button type="button" onClick={openAdd} className={btnPrimaryCls}>
              <Plus className="w-4 h-4" />
              Add Equipment
            </button>
          )
        }
      />

      {banner && (
        <div className="mb-4">
          <InlineBanner tone={banner.tone} message={banner.message} onDismiss={() => setBanner(null)} />
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <Card className="p-5">
          <div className="text-xs font-medium text-slate-500">Total Fleet Units</div>
          <div className="mt-2 text-2xl font-semibold tabular-nums font-mono text-[#0F2942]">{totalUnits}</div>
          <div className="mt-1 text-xs text-slate-500">across {items.length} asset groups</div>
        </Card>
        <Card className="p-5">
          <div className="text-xs font-medium text-slate-500">Available for Deployment</div>
          <div className="mt-2 text-2xl font-semibold tabular-nums font-mono text-[#0F766E]">{availUnits}</div>
          <div className="mt-1 text-xs text-slate-500">
            {totalUnits > 0 ? Math.round(((totalUnits - availUnits) / totalUnits) * 100) : 0}% currently deployed
          </div>
        </Card>
        <Card className="p-5">
          <div className="text-xs font-medium text-slate-500">Under Maintenance</div>
          <div className={`mt-2 text-2xl font-semibold tabular-nums font-mono ${maintenanceCount > 0 ? 'text-[#B91C1C]' : 'text-[#0F2942]'}`}>
            {maintenanceCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">asset groups requiring servicing</div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search equipment ID, name, or category..."
              className={`${inputCls} pl-9`}
            />
          </div>
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['All', 'Available', 'In Use', 'Maintenance'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                  statusFilter === st ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-[#0F2942]'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <TableSkeleton rows={6} cols={7} />
        ) : filtered.length === 0 ? (
          <EmptyState title="No equipment matched" description="Try another status tab or search term." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Asset ID</th>
                  <th className="py-3 px-4">Equipment</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4 text-right">Available / Total</th>
                  <th className="py-3 px-4 text-right">Utilization</th>
                  <th className="py-3 px-4">Next Maintenance</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">{item.equipmentCode}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#0F2942]">{item.name}</div>
                      <div className="text-xs text-slate-500">{item.category}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{item.departmentName}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#0F2942] whitespace-nowrap">
                      {item.availableQty} / {item.quantity}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {item.utilizationPct}%
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {item.nextMaintenanceDate}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusText
                        label={item.status}
                        tone={item.status === 'Available' ? 'nominal' : item.status === 'In Use' ? 'navy' : 'critical'}
                      />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <select
                          value={item.status}
                          onChange={(e) => quickStatus(item, e.target.value as EquipmentItem['status'])}
                          className="text-xs border border-slate-200 rounded-md px-2 py-1 bg-white text-slate-700"
                          aria-label={`Set status for ${item.name}`}
                        >
                          <option value="Available">Available</option>
                          <option value="In Use">In Use</option>
                          <option value="Maintenance">Maintenance</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          className="p-1.5 text-slate-500 hover:text-[#0F2942] hover:bg-slate-100 rounded-md cursor-pointer"
                          title="Edit equipment"
                          aria-label={`Edit ${item.name}`}
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        {user?.role === 'admin' && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(item)}
                            className="p-1.5 text-slate-400 hover:text-[#B91C1C] hover:bg-red-50 rounded-md cursor-pointer"
                            title="Delete equipment"
                            aria-label={`Delete ${item.name}`}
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

      <Modal open={modalOpen} title={editing ? `Edit Equipment — ${editing.equipmentCode}` : 'Add Medical Equipment'} onClose={() => setModalOpen(false)}>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Equipment Name" required>
              <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} required />
            </FormField>
            <FormField label="Category" required>
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={inputCls}>
                <option value="Life Support">Life Support</option>
                <option value="Diagnostic">Diagnostic</option>
                <option value="Monitoring">Monitoring</option>
                <option value="Surgical">Surgical</option>
                <option value="Mobility">Mobility</option>
              </select>
            </FormField>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <FormField label="Department" required>
              <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className={inputCls}>
                {departments.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Quantity" required>
              <input type="number" min={1} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className={inputCls} required />
            </FormField>
            <FormField label="Available" required>
              <input type="number" min={0} value={form.availableQty} onChange={(e) => setForm({ ...form, availableQty: e.target.value })} className={inputCls} required />
            </FormField>
            <FormField label="Util %">
              <input type="number" min={0} max={100} value={form.utilizationPct} onChange={(e) => setForm({ ...form, utilizationPct: e.target.value })} className={inputCls} />
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <FormField label="Status">
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as EquipmentItem['status'] })} className={inputCls}>
                <option value="Available">Available</option>
                <option value="In Use">In Use</option>
                <option value="Maintenance">Maintenance</option>
              </select>
            </FormField>
            <FormField label="Last Maintenance" required>
              <input type="date" value={form.lastMaintenanceDate} onChange={(e) => setForm({ ...form, lastMaintenanceDate: e.target.value })} className={inputCls} required />
            </FormField>
            <FormField label="Next Maintenance" required>
              <input type="date" value={form.nextMaintenanceDate} onChange={(e) => setForm({ ...form, nextMaintenanceDate: e.target.value })} className={inputCls} required />
            </FormField>
          </div>
          <FormField label="Notes">
            <input type="text" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={inputCls} />
          </FormField>
          <div className="pt-3 flex justify-end gap-2.5 border-t border-slate-100">
            <button type="button" onClick={() => setModalOpen(false)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={submitting} className={btnPrimaryCls}>{submitting ? 'Saving...' : 'Save Equipment'}</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Equipment"
        description={`Remove ${deleteTarget?.name ?? ''} from the equipment registry?`}
        confirmLabel="Delete"
        danger
        loading={submitting}
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
