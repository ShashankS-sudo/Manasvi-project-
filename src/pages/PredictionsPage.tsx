import { useEffect, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Info, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import type { PredictionRecord } from '../lib/types.ts';
import {
  Card,
  EmptyState,
  InlineBanner,
  PageHeader,
  StatusText,
  btnPrimaryCls,
  btnSecondaryCls,
} from '../components/UiPrimitives.tsx';

const CATEGORIES: Array<{ id: PredictionRecord['category']; label: string }> = [
  { id: 'bed', label: 'Bed Demand' },
  { id: 'staff', label: 'Staff Requirements' },
  { id: 'inventory', label: 'Medical Inventory' },
  { id: 'equipment', label: 'Equipment Demand' },
];

export function PredictionsPage({ onNotificationsChanged }: { onNotificationsChanged: () => void }) {
  const { apiFetch } = useAuth();
  const [horizonDays, setHorizonDays] = useState<7 | 14 | 30>(14);
  const [category, setCategory] = useState<PredictionRecord['category']>('bed');
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [briefing, setBriefing] = useState<{ summary: string; source: string } | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [banner, setBanner] = useState<{ tone: 'error' | 'success'; message: string } | null>(null);

  const loadPredictions = async (h = horizonDays) => {
    setLoading(true);
    try {
      const res = await apiFetch<{ predictions: PredictionRecord[] }>(`/api/predictions?horizonDays=${h}`);
      setPredictions(res.predictions);
      const firstInCat = res.predictions.find((p) => p.category === category) ?? res.predictions[0];
      setSelectedId(firstInCat?.id ?? null);
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to load predictions.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPredictions(horizonDays);
    setBriefing(null);
  }, [horizonDays]);

  const catPredictions = predictions.filter((p) => p.category === category);
  const selected =
    catPredictions.find((p) => p.id === selectedId) ?? catPredictions[0] ?? null;

  const rerunForecast = async () => {
    setRunning(true);
    setBanner(null);
    try {
      const res = await apiFetch<{ count: number }>('/api/predictions/run', {
        method: 'POST',
        body: JSON.stringify({ horizonDays }),
      });
      await loadPredictions(horizonDays);
      onNotificationsChanged();
      setBanner({
        tone: 'success',
        message: `Recalculated ${res.count} forecast series from live database history (${horizonDays}-day horizon).`,
      });
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Failed to run forecasts.' });
    } finally {
      setRunning(false);
    }
  };

  const generateBriefing = async () => {
    setBriefingLoading(true);
    try {
      const res = await apiFetch<{ summary: string; source: string }>('/api/predictions/briefing', {
        method: 'POST',
        body: JSON.stringify({ horizonDays }),
      });
      setBriefing(res);
    } catch (err) {
      setBanner({ tone: 'error', message: err instanceof Error ? err.message : 'Unable to generate summary.' });
    } finally {
      setBriefingLoading(false);
    }
  };

  const shortageCount = predictions.filter((p) => p.shortageWarning).length;
  const avgConfidence = predictions.length
    ? (predictions.reduce((a, b) => a + b.confidencePct, 0) / predictions.length).toFixed(1)
    : '0';

  return (
    <div>
      <PageHeader
        title="AI Resource Demand Predictions"
        subtitle="Transparent time-series forecasting built on live PostgreSQL historical admissions, staffing ratios, burn rates, and equipment usage."
        actions={
          <>
            <button type="button" onClick={generateBriefing} disabled={briefingLoading} className={btnSecondaryCls}>
              {briefingLoading ? 'Summarizing...' : 'Generate Executive Summary'}
            </button>
            <button type="button" onClick={rerunForecast} disabled={running} className={btnPrimaryCls}>
              <RefreshCw className={`w-4 h-4 ${running ? 'animate-spin' : ''}`} />
              {running ? 'Forecasting...' : 'Re-run Forecast'}
            </button>
          </>
        }
      />

      {banner && (
        <div className="mb-4">
          <InlineBanner tone={banner.tone} message={banner.message} onDismiss={() => setBanner(null)} />
        </div>
      )}

      {briefing && (
        <Card className="p-5 mb-6 bg-[#F0FDFA]/60 border-[#99F6E4]">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-xs font-semibold text-[#0F766E]">Executive Forecast Summary</span>
            <span className="text-xs text-slate-500">
              {briefing.source === 'gemini' ? 'AI Narrative Synthesis' : 'Local Statistical Summary'}
            </span>
          </div>
          <p className="text-sm text-[#0F2942] leading-relaxed">{briefing.summary}</p>
        </Card>
      )}

      {/* Summary & Horizon Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Card className="p-5">
          <div className="text-xs font-medium text-slate-500">Forecast Horizon</div>
          <div className="mt-2 inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {([7, 14, 30] as const).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHorizonDays(h)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  horizonDays === h ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-[#0F2942]'
                }`}
              >
                {h} Days
              </button>
            ))}
          </div>
        </Card>
        <Card className="p-5">
          <div className="text-xs font-medium text-slate-500">Active Forecast Models</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#0F2942]">
            {predictions.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">across 4 resource categories</div>
        </Card>
        <Card className="p-5">
          <div className="text-xs font-medium text-slate-500">Mean Model Confidence</div>
          <div className="mt-2 text-2xl font-semibold font-mono tabular-nums text-[#0F766E]">
            {avgConfidence}%
          </div>
          <div className="mt-1 text-xs text-slate-500">derived from hold-out MAPE &amp; R²</div>
        </Card>
        <Card className="p-5">
          <div className="text-xs font-medium text-slate-500">Shortage Warnings</div>
          <div className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${shortageCount > 0 ? 'text-[#B91C1C]' : 'text-[#0F766E]'}`}>
            {shortageCount}
          </div>
          <div className="mt-1 text-xs text-slate-500">series projected near/past limits</div>
        </Card>
      </div>

      {/* Category tabs */}
      <div className="mb-5 inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto max-w-full">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => {
              setCategory(c.id);
              const first = predictions.find((p) => p.category === c.id);
              setSelectedId(first?.id ?? null);
            }}
            className={`px-4 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
              category === c.id ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600 hover:text-[#0F2942]'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {loading ? (
        <Card className="p-12 text-center text-sm text-slate-500">Running statistical forecast query...</Card>
      ) : !selected ? (
        <Card>
          <EmptyState title="No forecasts available" description="Run the forecasting engine to generate projections from live database records." />
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
          {/* Forecast list */}
          <Card className="lg:col-span-4 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 text-xs font-semibold text-slate-600">
              {CATEGORIES.find((c) => c.id === category)?.label} Series ({catPredictions.length})
            </div>
            <div className="divide-y divide-slate-100 max-h-[460px] overflow-y-auto">
              {catPredictions.map((p) => {
                const isSelected = p.id === selected.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedId(p.id)}
                    className={`w-full text-left px-5 py-3.5 transition-colors cursor-pointer ${
                      isSelected ? 'bg-[#F0FDFA]' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium text-[#0F2942]">{p.targetEntity}</span>
                      <StatusText
                        label={p.shortageWarning ? 'Risk' : 'Normal'}
                        tone={p.shortageWarning ? 'critical' : 'nominal'}
                      />
                    </div>
                    <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                      <span>Now: {p.currentValue}</span>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#0F2942] font-medium">
                        {horizonDays}d: {p.predictedValue}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{p.confidencePct}% conf.</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </Card>

          {/* Detail Chart */}
          <Card className="lg:col-span-8 p-6 flex flex-col">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 mb-5">
              <div>
                <h2 className="text-lg font-semibold text-[#0F2942]">{selected.targetEntity}</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Model: {selected.modelName} · Horizon: {selected.horizonDays} days · 95% prediction interval shaded
                </p>
              </div>
              <StatusText
                label={selected.shortageWarning ? 'Shortage Warning' : 'Within Buffer'}
                tone={selected.shortageWarning ? 'critical' : 'nominal'}
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-5 mb-5 border-b border-slate-100">
              <div>
                <span className="text-xs text-slate-500">Current</span>
                <div className="text-xl font-semibold font-mono tabular-nums text-[#0F2942]">{selected.currentValue}</div>
              </div>
              <div>
                <span className="text-xs text-slate-500">Predicted ({selected.horizonDays}d)</span>
                <div className="text-xl font-semibold font-mono tabular-nums text-[#0D9488]">{selected.predictedValue}</div>
              </div>
              <div>
                <span className="text-xs text-slate-500">95% Range</span>
                <div className="text-base font-medium font-mono tabular-nums text-slate-700 mt-0.5">
                  {selected.lowerBound} – {selected.upperBound}
                </div>
              </div>
              <div>
                <span className="text-xs text-slate-500">Confidence</span>
                <div className="text-xl font-semibold font-mono tabular-nums text-[#0F2942]">{selected.confidencePct}%</div>
              </div>
            </div>

            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={selected.series} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    tickFormatter={(v: string) => v.slice(5)}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ borderRadius: 10, borderColor: '#CBD5E1', fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Area
                    type="monotone"
                    dataKey="upper"
                    name="Upper 95% Bound"
                    stroke="transparent"
                    fill="#0D9488"
                    fillOpacity={0.14}
                    connectNulls
                  />
                  <Area
                    type="monotone"
                    dataKey="lower"
                    name="Lower 95% Bound"
                    stroke="transparent"
                    fill="#FFFFFF"
                    fillOpacity={0.9}
                    connectNulls
                  />
                  <Line
                    type="monotone"
                    dataKey="actual"
                    name="Historical Actual"
                    stroke="#0F2942"
                    strokeWidth={2.2}
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="predicted"
                    name="Forecast"
                    stroke="#0D9488"
                    strokeWidth={2.2}
                    strokeDasharray="6 4"
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            <div className="mt-5 pt-4 border-t border-slate-100">
              <div className="text-xs font-semibold text-[#0F2942] mb-1">Recommended Action</div>
              <p className="text-sm text-slate-600 leading-relaxed">{selected.recommendedAction}</p>
            </div>
          </Card>
        </div>
      )}

      {/* Methodology & Limitations transparency card */}
      <Card className="p-6">
        <div className="flex items-start gap-3">
          <Info className="w-5 h-5 text-[#0F2942] shrink-0 mt-0.5" />
          <div>
            <h3 className="text-sm font-semibold text-[#0F2942]">Forecasting Methodology &amp; Limitations</h3>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed max-w-4xl">
              Bed and equipment projections combine <strong>Holt&apos;s Double Exponential Smoothing</strong> (α = 0.35, β = 0.15 with horizon damping) and <strong>Ordinary Least Squares (OLS) linear regression</strong> computed live over the last 90 days of hospital metrics in PostgreSQL. Staffing requirements scale projected bed demand against historical clinician-to-bed ratios, while inventory forecasts apply live daily burn rates. Admitting or discharging patients and recording stock transactions directly alter subsequent forecast runs.
            </p>
            <p className="mt-2 text-xs text-slate-500">
              Limitation: As a transparent statistical baseline, this model does not account for unscheduled mass-casualty surges, regional outbreaks, or holiday staffing anomalies. Administrator review is always required before executing resource shifts.
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}
