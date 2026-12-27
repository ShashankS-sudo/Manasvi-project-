import { useEffect, useState, type FormEvent } from 'react';
import { ArrowDownLeft, ArrowUpRight, History, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import type { Department, InventoryItem, InventoryTransaction } from '../lib/types.ts';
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

export function InventoryPage({ onNotificationsChanged }: { onNotificationsChanged: () => void }) {
  const { apiFetch, user } = useAuth();
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [transactions, setTransactions] = useState<InventoryTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [banner, setBanner] = useState<{ tone: 'error' | 'success'; message: string } | null>(null);

  const [itemModal, setItemModal] = useState(false);
  const [editing, setEditing] = useState<InventoryItem | null>(null);
  const [txTarget, setTxTarget] = useState<{ item: InventoryItem; type: 'IN' | 'OUT' } | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<InventoryItem | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    name: '',
    category: 'Medical Supplies',
    departmentId: '',
    unit: 'boxes',
    quantity: '50',
    minThreshold: '30',
    unitCost: '15',
    supplier: '',
    dailyUsageAvg: '5',
  });
  const [txQty, setTxQty] = useState('10');
  const [txReason, setTxReason] = useState('');

  const canManage = user?.role === 'admin' || user?.role === 'manager';

  const loadData = async () => {
    setLoading(true);
    try {
      const [iRes, dRes, tRes] = await Promise.all([
        apiFetch<{ items: InventoryItem[] }>('/api/inventory'),
        apiFetch<{ departments: Department[] }>('/api/departments'),
        apiFetch<{ transactions: InventoryTransaction[] }>('/api/inventory/transactions'),
      ]);
      setItems(iRes.items);
      setDepartments(dRes.departments);
      setTransactions(tRes.transactions);
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to load inventory.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filtered = items.filter((i) => {
    if (categoryFilter !== 'All' && i.category !== categoryFilter) return false;
    if (lowStockOnly && !i.isLowStock) return false;
    if (search.trim() && !`${i.itemCode} ${i.name} ${i.supplier} ${i.category}`.toLowerCase().includes(search.toLowerCase())) {
      return false;
    }
    return true;
  });

  const lowCount = items.filter((i) => i.isLowStock).length;
  const totalValue = items.reduce((acc, i) => acc + i.quantity * i.unitCost, 0);

  const openAdd = () => {
    setEditing(null);
    setForm({
      name: '',
      category: 'Medical Supplies',
      departmentId: String(departments[0]?.id ?? ''),
      unit: 'boxes',
      quantity: '50',
      minThreshold: '30',
      unitCost: '15',
      supplier: '',
      dailyUsageAvg: '5',
    });
    setItemModal(true);
  };

  const openEdit = (i: InventoryItem) => {
    setEditing(i);
    setForm({
      name: i.name,
      category: i.category,
      departmentId: String(i.departmentId),
      unit: i.unit,
      quantity: String(i.quantity),
      minThreshold: String(i.minThreshold),
      unitCost: String(i.unitCost),
      supplier: i.supplier,
      dailyUsageAvg: String(i.dailyUsageAvg),
    });
    setItemModal(true);
  };

  const saveItem = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        name: form.name.trim(),
        category: form.category,
        departmentId: Number(form.departmentId),
        unit: form.unit.trim(),
        quantity: Number(form.quantity),
        minThreshold: Number(form.minThreshold),
        unitCost: Number(form.unitCost),
        supplier: form.supplier.trim(),
        dailyUsageAvg: Number(form.dailyUsageAvg),
      };
      if (editing) {
        await apiFetch(`/api/inventory/${editing.id}`, { method: 'PATCH', body: JSON.stringify(payload) });
        setBanner({ tone: 'success', message: `Updated ${payload.name}.` });
      } else {
        await apiFetch('/api/inventory', { method: 'POST', body: JSON.stringify(payload) });
        setBanner({ tone: 'success', message: `Added ${payload.name} to inventory.` });
      }
      setItemModal(false);
      onNotificationsChanged();
      loadData();
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Unable to save inventory item.' });
    } finally {
      setSubmitting(false);
    }
  };

  const submitTransaction = async (e: FormEvent) => {
    e.preventDefault();
    if (!txTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/inventory/${txTarget.item.id}/transaction`, {
        method: 'POST',
        body: JSON.stringify({
          transactionType: txTarget.type,
          quantity: Number(txQty),
          reason: txReason.trim(),
        }),
      });
      setBanner({
        tone: 'success',
        message: `Recorded stock ${txTarget.type === 'IN' ? 'in' : 'out'} (${txQty} ${txTarget.item.unit}) for ${txTarget.item.name}.`,
      });
      setTxTarget(null);
      setTxQty('10');
      setTxReason('');
      onNotificationsChanged();
      loadData();
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Transaction failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/inventory/${deleteTarget.id}`, { method: 'DELETE' });
      setBanner({ tone: 'success', message: `Deleted ${deleteTarget.name}.` });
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
        title="Inventory Management"
        subtitle="Track medical supplies, PPE, surgical items, and consumables. Items below configured thresholds are automatically flagged."
        actions={
          <>
            <button type="button" onClick={() => setHistoryOpen(true)} className={btnSecondaryCls}>
              <History className="w-4 h-4" />
              Stock History
            </button>
            {canManage && (
              <button type="button" onClick={openAdd} className={btnPrimaryCls}>
                <Plus className="w-4 h-4" />
                Add Item
              </button>
            )}
          </>
        }
      />

      {banner && (
        <div className="mb-4">
          <InlineBanner tone={banner.tone} message={banner.message} onDismiss={() => setBanner(null)} />
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <Card className="p-5">
          <div className="text-xs font-medium text-slate-500">Tracked Line Items</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#0F2942]">{items.length}</div>
          <div className="mt-1 text-xs text-slate-500">across 5 supply categories</div>
        </Card>
        <Card className="p-5">
          <div className="text-xs font-medium text-slate-500">Below Minimum Threshold</div>
          <div className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${lowCount > 0 ? 'text-[#B91C1C]' : 'text-[#0F766E]'}`}>
            {lowCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">items flagged for replenishment</div>
        </Card>
        <Card className="p-5">
          <div className="text-xs font-medium text-slate-500">Estimated Stock Value</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#0F2942]">
            ${Math.round(totalValue).toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-slate-500">current on-hand valuation</div>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row gap-3 items-stretch md:items-center">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search item code, name, or supplier..."
              className={`${inputCls} pl-9`}
            />
          </div>
          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className={`${inputCls} md:w-48`}>
            <option value="All">All Categories</option>
            <option value="Medical Supplies">Medical Supplies</option>
            <option value="PPE">PPE</option>
            <option value="Surgical Supplies">Surgical Supplies</option>
            <option value="Consumables">Consumables</option>
            <option value="General Inventory">General Inventory</option>
          </select>
          <button
            type="button"
            onClick={() => setLowStockOnly((v) => !v)}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
              lowStockOnly
                ? 'bg-[#B91C1C] text-white border-[#B91C1C]'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {lowStockOnly ? 'Showing Low Stock' : 'Low Stock Only'}
          </button>
        </div>

        {loading ? (
          <TableSkeleton rows={6} cols={7} />
        ) : filtered.length === 0 ? (
          <EmptyState title="No inventory items match" description="Try clearing the category or low-stock filter." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Item Code</th>
                  <th className="py-3 px-4">Supply Item</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4 text-right">On Hand</th>
                  <th className="py-3 px-4 text-right">Min Threshold</th>
                  <th className="py-3 px-4 text-right">Days Left</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Stock Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">{item.itemCode}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#0F2942]">{item.name}</div>
                      <div className="text-xs text-slate-500">
                        {item.category} · {item.supplier}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{item.departmentName}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium whitespace-nowrap">
                      <span className={item.isLowStock ? 'text-[#B91C1C]' : 'text-[#0F2942]'}>
                        {item.quantity}
                      </span>{' '}
                      <span className="text-xs font-sans text-slate-500">{item.unit}</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {item.minThreshold}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {item.daysRemaining}d
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusText
                        label={item.isLowStock ? 'Low Stock' : 'Optimal'}
                        tone={item.isLowStock ? 'critical' : 'nominal'}
                      />
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setTxTarget({ item, type: 'IN' });
                            setTxQty('25');
                            setTxReason('');
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#0F766E] hover:bg-teal-50 rounded cursor-pointer"
                          title="Record incoming stock"
                        >
                          <ArrowDownLeft className="w-3.5 h-3.5" />
                          In
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTxTarget({ item, type: 'OUT' });
                            setTxQty('5');
                            setTxReason('');
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#B45309] hover:bg-amber-50 rounded cursor-pointer"
                          title="Record outgoing stock"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                          Out
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() => openEdit(item)}
                            className="p-1.5 text-slate-400 hover:text-[#0F2942] rounded cursor-pointer"
                            title="Edit item"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {user?.role === 'admin' && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(item)}
                            className="p-1.5 text-slate-400 hover:text-[#B91C1C] rounded cursor-pointer"
                            title="Delete item"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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
      <Modal open={itemModal} title={editing ? `Edit Item — ${editing.itemCode}` : 'Add Inventory Item'} onClose={() => setItemModal(false)}>
        <form onSubmit={saveItem} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Item Name" required>
              <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} required />
            </FormField>
            <FormField label="Category" required>
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={inputCls}>
                <option value="Medical Supplies">Medical Supplies</option>
                <option value="PPE">PPE</option>
                <option value="Surgical Supplies">Surgical Supplies</option>
                <option value="Consumables">Consumables</option>
                <option value="General Inventory">General Inventory</option>
              </select>
            </FormField>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormField label="Department" required>
              <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className={inputCls}>
                {departments.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    {d.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Supplier" required>
              <input type="text" value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} className={inputCls} required />
            </FormField>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <FormField label="Quantity" required>
              <input type="number" min={0} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className={inputCls} required />
            </FormField>
            <FormField label="Min Threshold" required>
              <input type="number" min={0} value={form.minThreshold} onChange={(e) => setForm({ ...form, minThreshold: e.target.value })} className={inputCls} required />
            </FormField>
            <FormField label="Unit" required>
              <input type="text" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} className={inputCls} required />
            </FormField>
            <FormField label="Unit Cost ($)" required>
              <input type="number" min={0} step="0.01" value={form.unitCost} onChange={(e) => setForm({ ...form, unitCost: e.target.value })} className={inputCls} required />
            </FormField>
          </div>
          <FormField label="Avg Daily Usage" required hint="Used by the AI Forecasting engine to predict stockout dates.">
            <input type="number" min={0.1} step="0.1" value={form.dailyUsageAvg} onChange={(e) => setForm({ ...form, dailyUsageAvg: e.target.value })} className={inputCls} required />
          </FormField>
          <div className="pt-3 flex justify-end gap-2.5 border-t border-slate-100">
            <button type="button" onClick={() => setItemModal(false)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={submitting} className={btnPrimaryCls}>{submitting ? 'Saving...' : 'Save Item'}</button>
          </div>
        </form>
      </Modal>

      {/* Stock In / Out Modal */}
      <Modal
        open={Boolean(txTarget)}
        title={txTarget ? `Record Stock ${txTarget.type === 'IN' ? 'Incoming' : 'Outgoing'} — ${txTarget.item.name}` : ''}
        subtitle={txTarget ? `Current balance: ${txTarget.item.quantity} ${txTarget.item.unit}` : ''}
        onClose={() => setTxTarget(null)}
        maxWidth="max-w-md"
      >
        <form onSubmit={submitTransaction} className="space-y-4">
          <FormField label={`Quantity (${txTarget?.item.unit ?? 'units'})`} required>
            <input
              type="number"
              min={1}
              value={txQty}
              onChange={(e) => setTxQty(e.target.value)}
              className={inputCls}
              required
            />
          </FormField>
          <FormField label="Reason / Reference" required>
            <input
              type="text"
              value={txReason}
              onChange={(e) => setTxReason(e.target.value)}
              placeholder={txTarget?.type === 'IN' ? 'e.g. Vendor delivery PO-904' : 'e.g. ICU morning ward draw'}
              className={inputCls}
              required
            />
          </FormField>
          <div className="pt-3 flex justify-end gap-2.5 border-t border-slate-100">
            <button type="button" onClick={() => setTxTarget(null)} className={btnSecondaryCls}>Cancel</button>
            <button type="submit" disabled={submitting} className={txTarget?.type === 'IN' ? btnTealCls : btnPrimaryCls}>
              {submitting ? 'Recording...' : 'Confirm Transaction'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Stock History Modal */}
      <Modal open={historyOpen} title="Stock Transaction History" subtitle="Most recent 50 incoming and outgoing inventory movements" onClose={() => setHistoryOpen(false)} maxWidth="max-w-3xl">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                <th className="py-2.5 px-3">Item</th>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3 text-right">Qty</th>
                <th className="py-2.5 px-3 text-right">Balance After</th>
                <th className="py-2.5 px-3">Reason</th>
                <th className="py-2.5 px-3 text-right">By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {transactions.map((t) => (
                <tr key={t.id}>
                  <td className="py-2.5 px-3">
                    <div className="font-medium text-[#0F2942]">{t.itemName}</div>
                    <div className="text-xs font-mono text-slate-500">{t.itemCode}</div>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <StatusText label={t.transactionType === 'IN' ? 'Stock In' : 'Stock Out'} tone={t.transactionType === 'IN' ? 'nominal' : 'warning'} />
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {t.transactionType === 'IN' ? '+' : '-'}{t.quantity}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">{t.balanceAfter}</td>
                  <td className="py-2.5 px-3 text-slate-600">{t.reason}</td>
                  <td className="py-2.5 px-3 text-right text-xs text-slate-500 whitespace-nowrap">{t.performedBy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Inventory Item"
        description={`Permanently delete ${deleteTarget?.name ?? ''} and its transaction log?`}
        confirmLabel="Delete"
        danger
        loading={submitting}
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
