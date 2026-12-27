import { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '../context/AuthContext.tsx';
import type { Department } from '../lib/types.ts';
import {
  Card,
  EmptyState,
  InlineBanner,
  PageHeader,
  TableSkeleton,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
} from '../components/UiPrimitives.tsx';

type ReportType = 'admissions' | 'occupancy' | 'staff' | 'equipment' | 'inventory' | 'shortages';

const REPORT_TABS: Array<{ id: ReportType; label: string }> = [
  { id: 'admissions', label: 'Patient Admissions' },
  { id: 'occupancy', label: 'Bed Occupancy' },
  { id: 'staff', label: 'Staff Utilization' },
  { id: 'equipment', label: 'Equipment' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'shortages', label: 'Resource Shortages' },
];

export function ReportsPage() {
  const { apiFetch } = useAuth();
  const [type, setType] = useState<ReportType>('admissions');
  const [departments, setDepartments] = useState<Department[]>([]);
  const [deptId, setDeptId] = useState('0');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [rows, setRows] = useState<Array<Record<string, string | number>>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ departments: Department[] }>('/api/departments')
      .then((res) => setDepartments(res.departments))
      .catch(() => {});
  }, []);

  const fetchReport = async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ type });
      if (deptId !== '0') qs.set('departmentId', deptId);
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      const res = await apiFetch<{ rows: Array<Record<string, string | number>> }>(`/api/reports?${qs.toString()}`);
      setRows(res.rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate report.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, [type, deptId, fromDate, toDate]);

  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

  const formatHeader = (key: string) =>
    key.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase());

  const exportCsv = () => {
    if (rows.length === 0) return;
    const escape = (val: string | number) => {
      let str = String(val ?? '');
      if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
      }
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };
    const header = columns.map(formatHeader).join(',');
    const body = rows.map((r) => columns.map((c) => escape(r[c])).join(',')).join('\n');
    const blob = new Blob([`${header}\n${body}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `meridian-care-${type}-report.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Build quick summary chart grouped by department or status
  const chartData = (() => {
    const counts = new Map<string, number>();
    for (const r of rows) {
      const groupKey = String(r['department'] ?? r['category'] ?? r['status'] ?? 'Other');
      counts.set(groupKey, (counts.get(groupKey) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  })();

  return (
    <div>
      <PageHeader
        title="Reports & Analytics"
        subtitle="Generate downloadable CSV exports and printable operational reports directly from live PostgreSQL records."
        actions={
          <div className="flex items-center gap-2 no-print">
            <button type="button" onClick={() => window.print()} className={btnSecondaryCls}>
              <Printer className="w-4 h-4" />
              Print Report
            </button>
            <button type="button" onClick={exportCsv} disabled={rows.length === 0} className={btnPrimaryCls}>
              <Download className="w-4 h-4" />
              Download CSV
            </button>
          </div>
        }
      />

      {error && (
        <div className="mb-4">
          <InlineBanner tone="error" message={error} />
        </div>
      )}

      {/* Report Selector & Filters */}
      <Card className="p-4 mb-6 space-y-4 no-print">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
          {REPORT_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setType(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                type === tab.id ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-[#0F2942]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select value={deptId} onChange={(e) => setDeptId(e.target.value)} className={inputCls}>
            <option value="0">All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={String(d.id)}>
                {d.name}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className={inputCls}
            aria-label="Filter start date"
            disabled={type !== 'admissions'}
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className={inputCls}
            aria-label="Filter end date"
            disabled={type !== 'admissions'}
          />
        </div>
      </Card>

      {/* Summary Chart */}
      {!loading && chartData.length > 0 && (
        <Card className="p-6 mb-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-[#0F2942]">
              {REPORT_TABS.find((t) => t.id === type)?.label} — Distribution Summary
            </h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">{rows.length} records</span>
          </div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip contentStyle={{ borderRadius: 10, borderColor: '#CBD5E1', fontSize: 12 }} />
                <Bar dataKey="count" name="Records" fill="#0F2942" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}

      {/* Report Data Table */}
      <Card className="overflow-hidden">
        {loading ? (
          <TableSkeleton rows={6} cols={5} />
        ) : rows.length === 0 ? (
          <EmptyState title="No report records found" description="Adjust department or date range filters to inspect matching records." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-xs font-medium text-slate-600">
                  {columns.map((c) => (
                    <th key={c} className="py-3 px-4 whitespace-nowrap">
                      {formatHeader(c)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    {columns.map((c) => {
                      const val = r[c];
                      const isNum = typeof val === 'number';
                      return (
                        <td
                          key={c}
                          className={`py-3 px-4 whitespace-nowrap ${
                            isNum ? 'font-mono tabular-nums text-[#0F2942]' : 'text-slate-700'
                          }`}
                        >
                          {val}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
