import { useEffect, useState } from 'react';
import { Check, CheckCheck, RefreshCw, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import type { ResourceAllocationRec } from '../lib/types.ts';
import {
  Card,
  ConfirmDialog,
  EmptyState,
  InlineBanner,
  PageHeader,
  StatusText,
  TableSkeleton,
  btnPrimaryCls,
} from '../components/UiPrimitives.tsx';

export function AllocationPage({ onNotificationsChanged }: { onNotificationsChanged: () => void }) {
  const { apiFetch, user } = useAuth();
  const [recs, setRecs] = useState<ResourceAllocationRec[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [statusFilter, setStatusFilter] = useState('All');
  const [catFilter, setCatFilter] = useState('All');
  const [banner, setBanner] = useState<{ tone: 'error' | 'success'; message: string } | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    rec: ResourceAllocationRec;
    nextStatus: 'Accepted' | 'Rejected' | 'Completed';
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const canApprove = user?.role === 'admin' || user?.role === 'manager';

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ allocations: ResourceAllocationRec[] }>('/api/allocations');
      setRecs(res.allocations);
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to load recommendations.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const rerunAnalysis = async () => {
    setRunning(true);
    try {
      const res = await apiFetch<{ count: number }>('/api/allocations/run', { method: 'POST' });
      await loadData();
      onNotificationsChanged();
      setBanner({
        tone: 'success',
        message: `Analysis complete. ${res.count} pending recommendation(s) generated from live hospital data.`,
      });
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to run analysis.' });
    } finally {
      setRunning(false);
    }
  };

  const executeDecision = async () => {
    if (!confirmAction) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/allocations/${confirmAction.rec.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: confirmAction.nextStatus }),
      });
      setBanner({
        tone: 'success',
        message: `Recommendation "${confirmAction.rec.title}" marked ${confirmAction.nextStatus}.`,
      });
      setConfirmAction(null);
      loadData();
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to update recommendation.' });
    } finally {
      setSubmitting(false);
    }
  };

  const filtered = recs.filter((r) => {
    if (statusFilter !== 'All' && r.status !== statusFilter) return false;
    if (catFilter !== 'All' && r.category !== catFilter) return false;
    return true;
  });

  const pendingCount = recs.filter((r) => r.status === 'Pending').length;
  const acceptedCount = recs.filter((r) => r.status === 'Accepted').length;
  const completedCount = recs.filter((r) => r.status === 'Completed').length;

  const priorityTone = (p: ResourceAllocationRec['priority']) =>
    p === 'Critical' ? 'critical' : p === 'High' ? 'warning' : p === 'Medium' ? 'navy' : 'neutral';

  return (
    <div>
      <PageHeader
        title="Intelligent Resource Allocation"
        subtitle="Data-driven recommendations balancing beds, staff, inventory, and equipment. No critical change executes without explicit administrator confirmation."
        actions={
          canApprove && (
            <button type="button" onClick={rerunAnalysis} disabled={running} className={btnPrimaryCls}>
              <RefreshCw className={`w-4 h-4 ${running ? 'animate-spin' : ''}`} />
              {running ? 'Analyzing...' : 'Run Optimization Analysis'}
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
          <div className="text-xs font-medium text-slate-500">Pending Review</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#B45309]">{pendingCount}</div>
          <div className="mt-1 text-xs text-slate-500">awaiting administrator action</div>
        </Card>
        <Card className="p-5">
          <div className="text-xs font-medium text-slate-500">Accepted / In Progress</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#0F2942]">{acceptedCount}</div>
          <div className="mt-1 text-xs text-slate-500">approved for execution</div>
        </Card>
        <Card className="p-5">
          <div className="text-xs font-medium text-slate-500">Completed</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#0F766E]">{completedCount}</div>
          <div className="mt-1 text-xs text-slate-500">verified operational updates</div>
        </Card>
      </div>

      {/* Filters */}
      <Card className="p-4 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {(['All', 'Pending', 'Accepted', 'Completed', 'Rejected'] as const).map((st) => (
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
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          {(['All', 'Bed', 'Staff', 'Inventory', 'Equipment'] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCatFilter(c)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                catFilter === c ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-[#0F2942]'
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      </Card>

      {loading ? (
        <Card>
          <TableSkeleton rows={5} cols={4} />
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            title="No recommendations in this view"
            description="Run optimization analysis to scan live occupancy, staffing, inventory, and equipment availability."
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {filtered.map((rec) => (
            <Card key={rec.id} className="p-6">
              <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <StatusText label={`${rec.priority} Priority`} tone={priorityTone(rec.priority)} />
                    <span aria-hidden="true">·</span>
                    <span>{rec.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>{rec.departmentName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-[#0F2942]">Status: {rec.status}</span>
                  </div>
                  <h3 className="mt-2 text-base font-semibold text-[#0F2942]">{rec.title}</h3>
                  <p className="mt-1 text-sm text-slate-600">{rec.reason}</p>

                  <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 border-t border-slate-100 text-sm">
                    <div>
                      <span className="text-xs font-medium text-slate-500">Current Distribution</span>
                      <p className="mt-1 text-slate-800">{rec.currentDistribution}</p>
                    </div>
                    <div>
                      <span className="text-xs font-medium text-[#0F766E]">Recommended Allocation</span>
                      <p className="mt-1 text-[#0F2942] font-medium">{rec.recommendedAllocation}</p>
                    </div>
                  </div>

                  {rec.reviewedBy && (
                    <p className="mt-3 text-xs text-slate-500">
                      Reviewed by {rec.reviewedBy}
                      {rec.reviewedAt ? ` · ${new Date(rec.reviewedAt).toLocaleString()}` : ''}
                    </p>
                  )}
                </div>

                {canApprove && (
                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {rec.status === 'Pending' && (
                      <>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ rec, nextStatus: 'Accepted' })}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0D9488] hover:bg-[#0F766E] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAction({ rec, nextStatus: 'Rejected' })}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#B91C1C] bg-white border border-red-200 hover:bg-red-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </>
                    )}
                    {rec.status === 'Accepted' && (
                      <button
                        type="button"
                        onClick={() => setConfirmAction({ rec, nextStatus: 'Completed' })}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F2942] hover:bg-[#163A5C] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        Mark Completed
                      </button>
                    )}
                  </div>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        title={`Confirm Action: ${confirmAction?.nextStatus ?? ''}`}
        description={`Are you sure you want to mark "${confirmAction?.rec.title ?? ''}" as ${confirmAction?.nextStatus ?? ''}? This decision will be recorded in the hospital activity log.`}
        confirmLabel={`Confirm ${confirmAction?.nextStatus ?? ''}`}
        danger={confirmAction?.nextStatus === 'Rejected'}
        loading={submitting}
        onConfirm={executeDecision}
        onClose={() => setConfirmAction(null)}
      />
    </div>
  );
}
