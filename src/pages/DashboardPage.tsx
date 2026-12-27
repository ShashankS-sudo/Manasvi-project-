import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, ArrowRight, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import type { DashboardData, NavSection } from '../lib/types.ts';
import { Card, InlineBanner, PageHeader, StatusText, btnSecondaryCls } from '../components/UiPrimitives.tsx';

export function DashboardPage({
  onNavigate,
  onNotificationsChanged,
}: {
  onNavigate: (section: NavSection) => void;
  onNotificationsChanged: () => void;
}) {
  const { apiFetch } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [trendMode, setTrendMode] = useState<'daily' | 'monthly'>('daily');

  const fetchDashboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const payload = await apiFetch<DashboardData>('/api/dashboard');
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboard();
  }, []);

  const dismissAlert = async (id: number) => {
    try {
      await apiFetch(`/api/notifications/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isRead: true }),
      });
      onNotificationsChanged();
      fetchDashboard();
    } catch {
      // ignore
    }
  };

  const kpis = data
    ? [
        {
          label: 'Total Patients',
          value: data.stats.totalPatients,
          sub: `${data.stats.admittedPatients} currently admitted`,
          nav: 'patients' as NavSection,
        },
        {
          label: 'Available Beds',
          value: data.stats.availableBeds,
          sub: `of ${data.stats.totalBeds} total capacity`,
          nav: 'beds' as NavSection,
        },
        {
          label: 'Occupied Beds',
          value: data.stats.occupiedBeds,
          sub: `${data.stats.occupancyRate}% hospital occupancy`,
          nav: 'beds' as NavSection,
        },
        {
          label: 'Total Medical Staff',
          value: data.stats.totalStaff,
          sub: `${data.stats.onDutyStaff} active / available`,
          nav: 'staff' as NavSection,
        },
        {
          label: 'Available Equipment',
          value: data.stats.availableEquipment,
          sub: `of ${data.stats.totalEquipment} fleet units`,
          nav: 'equipment' as NavSection,
        },
        {
          label: 'Pending Alerts',
          value: data.stats.pendingAlerts,
          sub: `${data.stats.lowStockCount} low-stock items`,
          nav: 'allocations' as NavSection,
          alert: data.stats.pendingAlerts > 0,
        },
      ]
    : [];

  return (
    <div>
      <PageHeader
        title="Hospital Operations Dashboard"
        subtitle="Real-time inpatient capacity, resource utilization, admission flow, and active clinical alerts computed directly from PostgreSQL."
        actions={
          <button type="button" onClick={fetchDashboard} className={btnSecondaryCls} disabled={loading}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      {error && (
        <div className="mb-6">
          <InlineBanner tone="error" message={error} />
        </div>
      )}

      {/* 6 Top Statistic Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4 mb-6">
        {loading && !data
          ? Array.from({ length: 6 }).map((_, idx) => (
              <Card key={idx} className="p-5">
                <div className="h-3 w-24 bg-slate-100 rounded mb-3" />
                <div className="h-8 w-16 bg-slate-100 rounded mb-2" />
                <div className="h-3 w-28 bg-slate-100 rounded" />
              </Card>
            ))
          : kpis.map((kpi) => (
              <button
                key={kpi.label}
                type="button"
                onClick={() => onNavigate(kpi.nav)}
                className="text-left bg-white border border-slate-200/90 hover:border-[#0D9488]/60 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,41,66,0.04)] transition-colors cursor-pointer"
              >
                <div className="text-xs font-medium text-slate-500">{kpi.label}</div>
                <div
                  className={`mt-2 text-3xl font-semibold tabular-nums font-mono tracking-tight ${
                    kpi.alert ? 'text-[#B91C1C]' : 'text-[#0F2942]'
                  }`}
                >
                  {kpi.value}
                </div>
                <div className="mt-1.5 text-xs text-slate-500 truncate">{kpi.sub}</div>
              </button>
            ))}
      </div>

      {/* Primary Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
        {/* A. Hospital Occupancy Chart */}
        <Card className="lg:col-span-7 p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-5">
            <div>
              <h2 className="text-base font-semibold text-[#0F2942]">Hospital Occupancy Trend</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Daily bed occupancy rate and occupied bed counts across the last 30 days
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-[#0F766E] font-medium">
              Current: {data?.stats.occupancyRate ?? 0}%
            </span>
          </div>
          <div className="h-72">
            {data && (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.occupancyTrend} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="occFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0D9488" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#0D9488" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    tickFormatter={(v: string) => v.slice(5)}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                    domain={[0, 100]}
                    unit="%"
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 10,
                      borderColor: '#CBD5E1',
                      fontSize: 12,
                      boxShadow: '0 4px 12px rgba(15,41,66,0.08)',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="occupancyRate"
                    name="Occupancy %"
                    stroke="#0D9488"
                    strokeWidth={2}
                    fill="url(#occFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        {/* B. Department-wise Resource Distribution */}
        <Card className="lg:col-span-5 p-6">
          <div className="mb-5">
            <h2 className="text-base font-semibold text-[#0F2942]">Department Resource Distribution</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Occupied beds, available beds, and active staff by department
            </p>
          </div>
          <div className="h-72">
            {data && (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.departmentDistribution} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="code" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 10,
                      borderColor: '#CBD5E1',
                      fontSize: 12,
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="occupiedBeds" name="Occupied Beds" fill="#0F2942" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="availableBeds" name="Available Beds" fill="#0D9488" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="staffCount" name="Active Staff" fill="#94A3B8" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      {/* Secondary Analytics Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
        {/* C. Patient Admission Trends */}
        <Card className="lg:col-span-7 p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
            <div>
              <h2 className="text-base font-semibold text-[#0F2942]">Patient Admission &amp; Discharge Trends</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Compare incoming admissions against completed discharges
              </p>
            </div>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
              <button
                type="button"
                onClick={() => setTrendMode('daily')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  trendMode === 'daily' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-[#0F2942]'
                }`}
              >
                Daily (30d)
              </button>
              <button
                type="button"
                onClick={() => setTrendMode('monthly')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  trendMode === 'monthly' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-[#0F2942]'
                }`}
              >
                Monthly
              </button>
            </div>
          </div>
          <div className="h-64">
            {data && (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={
                    trendMode === 'daily'
                      ? data.occupancyTrend.slice(-14).map((d) => ({
                          label: d.date.slice(5),
                          admissions: d.admissions,
                          discharges: d.discharges,
                        }))
                      : data.monthlyAdmissions.map((m) => ({
                          label: m.month,
                          admissions: m.admissions,
                          discharges: m.discharges,
                        }))
                  }
                  margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 10, borderColor: '#CBD5E1', fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="admissions" name="Admissions" fill="#0F2942" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="discharges" name="Discharges" fill="#14B8A6" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        {/* D. Resource Utilization */}
        <Card className="lg:col-span-5 p-6">
          <div className="mb-5">
            <h2 className="text-base font-semibold text-[#0F2942]">Resource Utilization Efficiency</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Live efficiency indices across hospital operational pillars
            </p>
          </div>
          <div className="space-y-5">
            {data?.resourceUtilization.map((item) => {
              const highPressure = item.resource !== 'Stock Readiness' && item.utilizationPct >= 85;
              const lowStockReady = item.resource === 'Stock Readiness' && item.utilizationPct < 80;
              const barColor = highPressure || lowStockReady ? 'bg-[#B45309]' : 'bg-[#0D9488]';
              return (
                <div key={item.resource}>
                  <div className="flex items-center justify-between text-sm mb-1.5">
                    <span className="font-medium text-[#0F2942]">{item.resource}</span>
                    <span className="font-mono tabular-nums font-semibold text-[#0F2942]">
                      {item.utilizationPct}%
                    </span>
                  </div>
                  <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                      style={{ width: `${Math.min(100, Math.max(0, item.utilizationPct))}%` }}
                    />
                  </div>
                  <p className="text-xs text-slate-500 mt-1">{item.detail}</p>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Bottom Operational Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* E. Recent Activities */}
        <Card className="lg:col-span-7 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-[#0F2942]">Recent Hospital Activity</h2>
              <p className="text-xs text-slate-500 mt-0.5">Admissions, discharges, stock changes, and allocations</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-[#0D9488] hover:text-[#0F766E] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              View reports
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">Action</th>
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Details</th>
                  <th className="py-3 px-6 text-right">Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data?.recentActivities.map((act) => (
                  <tr key={act.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-6 font-medium text-[#0F2942] whitespace-nowrap">{act.action}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">{act.entityRef}</td>
                    <td className="py-3 px-4 text-slate-600 max-w-xs truncate">{act.details}</td>
                    <td className="py-3 px-6 text-right text-xs text-slate-500 whitespace-nowrap">{act.actorName}</td>
                  </tr>
                ))}
                {data && data.recentActivities.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-sm text-slate-500">
                      No recent activity recorded.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        {/* F. Critical Alerts */}
        <Card className="lg:col-span-5 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-[#0F2942]">Critical Alerts</h2>
              <p className="text-xs text-slate-500 mt-0.5">Active warnings across capacity, staff, and supplies</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('allocations')}
              className="text-xs font-medium text-[#0D9488] hover:text-[#0F766E] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              Optimize
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {data?.criticalAlerts.map((alert) => (
              <div key={alert.id} className="px-6 py-4 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs">
                    <StatusText
                      label={alert.severity}
                      tone={alert.severity === 'Critical' ? 'critical' : alert.severity === 'Warning' ? 'warning' : 'nominal'}
                    />
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="text-slate-500">{alert.category}</span>
                  </div>
                  <p className="mt-1 text-sm font-medium text-[#0F2942]">{alert.title}</p>
                  <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">{alert.message}</p>
                </div>
                <button
                  type="button"
                  onClick={() => dismissAlert(alert.id)}
                  className="text-xs text-slate-500 hover:text-[#0F2942] underline underline-offset-2 shrink-0 cursor-pointer"
                >
                  Acknowledge
                </button>
              </div>
            ))}
            {data && data.criticalAlerts.length === 0 && (
              <div className="py-12 px-6 text-center">
                <AlertTriangle className="w-6 h-6 text-[#0D9488] mx-auto mb-2" />
                <p className="text-sm font-medium text-[#0F2942]">All alerts acknowledged</p>
                <p className="text-xs text-slate-500 mt-1">Hospital operations are currently within configured thresholds.</p>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
