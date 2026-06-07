import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { OwnerLayout } from '../../components/OwnerLayout';
import { supabase } from '../../lib/supabase';

type Period = 'daily' | 'weekly' | 'monthly';

type SaleRow = {
  id?: string | number;
  created_at?: string | null;
  quantity?: number | null;
  product_id?: string | number | null;
  staff_id?: string | number | null;
  products?:
    | {
        name?: string | null;
        selling_price?: number | null;
        cost_price?: number | null;
      }
    | null;
  staff?: { name?: string | null } | null;
};

type ProductRow = {
  id: string | number;
  selling_price?: number | null;
  cost_price?: number | null;
};

const CHART_COLORS = {
  line: '#3b82f6',
  bar: '#6366f1',
  grid: '#374151',
  tick: '#9ca3af',
};

function clampScore(n: number) {
  if (Number.isNaN(n)) return 50;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function avg(values: number[]) {
  if (values.length === 0) return 50;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function saleRevenue(s: SaleRow) {
  const qty = Number(s.quantity ?? 1);
  const sell = Number(s.products?.selling_price ?? 0);
  return qty * sell;
}

function saleProfit(s: SaleRow) {
  const qty = Number(s.quantity ?? 1);
  const sell = Number(s.products?.selling_price ?? 0);
  const cost = Number(s.products?.cost_price ?? 0);
  return qty * (sell - cost);
}

function formatAxisDate(isoKey: string, period: Period) {
  const d = new Date(isoKey);
  if (period === 'monthly') {
    return d.toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
  }
  if (period === 'weekly') {
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function periodKey(date: Date, period: Period) {
  if (period === 'monthly') {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`;
  }
  if (period === 'weekly') {
    const d = new Date(date);
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    d.setDate(diff);
    d.setHours(0, 0, 0, 0);
    return d.toISOString().slice(0, 10);
  }
  return date.toISOString().slice(0, 10);
}

function groupTimeSeries(
  sales: SaleRow[],
  period: Period,
  valueFn: (s: SaleRow) => number,
  daysBack: number,
) {
  const start = new Date();
  start.setDate(start.getDate() - daysBack);
  start.setHours(0, 0, 0, 0);

  const buckets = new Map<string, number>();

  for (const s of sales) {
    if (!s.created_at) continue;
    const d = new Date(s.created_at);
    if (d < start) continue;
    const key = periodKey(d, period);
    buckets.set(key, (buckets.get(key) ?? 0) + valueFn(s));
  }

  return Array.from(buckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => ({
      date: key,
      label: formatAxisDate(key, period),
      value: Math.round(value * 100) / 100,
    }));
}

function computeDayHealthScore(daySales: SaleRow[], products: ProductRow[]) {
  if (daySales.length === 0) return 50;

  const totalRevenue = daySales.reduce((sum, s) => sum + saleRevenue(s), 0);
  const totalProfit = daySales.reduce((sum, s) => sum + saleProfit(s), 0);

  const profitPerformance = clampScore(
    (totalProfit / Math.max(1, totalRevenue)) * 100 * 2,
  );
  const revenueStability = clampScore(Math.min(100, 40 + daySales.length * 6));

  const margins = daySales
    .map((s) => {
      const sell = Number(s.products?.selling_price ?? 0);
      const cost = Number(s.products?.cost_price ?? 0);
      if (sell <= 0) return null;
      return ((sell - cost) / sell) * 100;
    })
    .filter((x): x is number => x !== null);

  const marginHealth = margins.length ? clampScore(avg(margins)) : 50;
  const hasInventory = products.length > 0;
  const inventoryAccuracy = clampScore(hasInventory ? 70 : 50);

  return clampScore(
    avg([profitPerformance, revenueStability, marginHealth, inventoryAccuracy]),
  );
}

function ChartCard({
  title,
  children,
  empty,
}: {
  title: string;
  children: React.ReactNode;
  empty: boolean;
}) {
  return (
    <section className="rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
      <h2 className="mb-4 text-lg font-bold text-white">{title}</h2>
      {empty ? (
        <p className="flex h-64 items-center justify-center text-base text-gray-400">
          No data yet
        </p>
      ) : (
        <div className="h-64 w-full min-w-0">{children}</div>
      )}
    </section>
  );
}

function TogglePeriod({
  value,
  onChange,
}: {
  value: Period;
  onChange: (p: Period) => void;
}) {
  const options: Period[] = ['daily', 'weekly', 'monthly'];
  return (
    <div className="mb-4 flex flex-wrap gap-2">
      {options.map((p) => (
        <button
          key={p}
          type="button"
          onClick={() => onChange(p)}
          className={`rounded-lg px-4 py-2 text-sm font-semibold capitalize transition ${
            value === p
              ? 'bg-blue-600 text-white'
              : 'bg-gray-800 text-gray-400 hover:bg-gray-700 hover:text-white'
          }`}
        >
          {p}
        </button>
      ))}
    </div>
  );
}

export default function Analytics() {
  const businessId = localStorage.getItem('business_id');

  const [sales, setSales] = useState<SaleRow[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revenuePeriod, setRevenuePeriod] = useState<Period>('daily');

  const fetchData = useCallback(async () => {
    if (!businessId) {
      setError('No business_id found. Please log in first.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    const since = new Date();
    since.setDate(since.getDate() - 30);
    since.setHours(0, 0, 0, 0);

    const [salesRes, productsRes] = await Promise.all([
      supabase
        .from('sales')
        .select(
          'id, created_at, quantity, product_id, staff_id, products(name, selling_price, cost_price), staff(name)',
        )
        .eq('business_id', businessId)
        .gte('created_at', since.toISOString())
        .order('created_at', { ascending: true }),
      supabase
        .from('products')
        .select('id, selling_price, cost_price')
        .eq('business_id', businessId),
    ]);

    if (salesRes.error) setError(salesRes.error.message);
    else setSales((salesRes.data as SaleRow[]) || []);

    if (productsRes.error && !salesRes.error) {
      setError(productsRes.error.message);
    } else {
      setProducts((productsRes.data as ProductRow[]) || []);
    }

    setLoading(false);
  }, [businessId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const revenueData = useMemo(
    () => groupTimeSeries(sales, revenuePeriod, saleRevenue, 30),
    [sales, revenuePeriod],
  );

  const profitData = useMemo(
    () => groupTimeSeries(sales, 'daily', saleProfit, 30),
    [sales],
  );

  const topRevenueProducts = useMemo(() => {
    const map = new Map<string, { name: string; revenue: number }>();

    for (const s of sales) {
      const name = s.products?.name ?? 'Unknown';
      const key = String(s.product_id ?? name);
      const prev = map.get(key) ?? { name, revenue: 0 };
      prev.revenue += saleRevenue(s);
      map.set(key, prev);
    }

    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5)
      .map((p) => ({ name: p.name, value: Math.round(p.revenue * 100) / 100 }));
  }, [sales]);

  const topMarginProducts = useMemo(() => {
    const map = new Map<
      string,
      { name: string; margin: number; sell: number; cost: number }
    >();

    for (const p of products) {
      const sell = Number(p.selling_price ?? 0);
      const cost = Number(p.cost_price ?? 0);
      if (sell <= 0) continue;
      const margin = ((sell - cost) / sell) * 100;
      map.set(String(p.id), {
        name: 'Product',
        margin,
        sell,
        cost,
      });
    }

    for (const s of sales) {
      const name = s.products?.name ?? 'Unknown';
      const sell = Number(s.products?.selling_price ?? 0);
      const cost = Number(s.products?.cost_price ?? 0);
      if (sell <= 0) continue;
      const key = String(s.product_id ?? name);
      map.set(key, {
        name,
        margin: ((sell - cost) / sell) * 100,
        sell,
        cost,
      });
    }

    return Array.from(map.values())
      .sort((a, b) => b.margin - a.margin)
      .slice(0, 5)
      .map((p) => ({
        name: p.name,
        value: Math.round(p.margin * 10) / 10,
      }));
  }, [sales, products]);

  const staffSalesData = useMemo(() => {
    const map = new Map<string, { name: string; value: number }>();

    for (const s of sales) {
      const name = s.staff?.name ?? 'Unassigned';
      const key = String(s.staff_id ?? name);
      const prev = map.get(key) ?? { name, value: 0 };
      prev.value += saleRevenue(s);
      map.set(key, prev);
    }

    return Array.from(map.values())
      .sort((a, b) => b.value - a.value)
      .map((x) => ({ name: x.name, value: Math.round(x.value * 100) / 100 }));
  }, [sales]);

  const healthTrend = useMemo(() => {
    const days: { date: string; label: string; score: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      d.setHours(0, 0, 0, 0);
      const next = new Date(d);
      next.setDate(next.getDate() + 1);

      const daySales = sales.filter((s) => {
        if (!s.created_at) return false;
        const t = new Date(s.created_at);
        return t >= d && t < next;
      });

      days.push({
        date: d.toISOString().slice(0, 10),
        label: d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
        score: computeDayHealthScore(daySales, products),
      });
    }
    return days;
  }, [sales, products]);

  const tooltipStyle = {
    contentStyle: {
      backgroundColor: '#111827',
      border: '1px solid #374151',
      borderRadius: '8px',
    },
    labelStyle: { color: '#e5e7eb' },
    itemStyle: { color: '#93c5fd' },
  };

  if (loading) {
    return (
      <OwnerLayout>
        <p className="text-base text-gray-400">Loading analytics…</p>
      </OwnerLayout>
    );
  }

  return (
    <OwnerLayout>
      <div className="mb-6">
        <p className="text-sm font-semibold tracking-[0.2em] text-gray-400">
          INSIGHTS
        </p>
        <h1 className="mt-2 text-2xl font-black text-white md:text-3xl">
          Analytics
        </h1>
      </div>

      {error ? (
        <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-base text-red-200">
          {error}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <ChartCard title="Revenue" empty={revenueData.length === 0}>
          <>
            <TogglePeriod value={revenuePeriod} onChange={setRevenuePeriod} />
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={revenueData}>
                <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={{ fill: CHART_COLORS.tick, fontSize: 11 }} />
                <YAxis tick={{ fill: CHART_COLORS.tick, fontSize: 11 }} />
                <Tooltip {...tooltipStyle} />
                <Line
                  type="monotone"
                  dataKey="value"
                  stroke={CHART_COLORS.line}
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </>
        </ChartCard>

        <ChartCard title="Profit (Last 30 Days)" empty={profitData.length === 0}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={profitData}>
              <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fill: CHART_COLORS.tick, fontSize: 11 }} />
              <YAxis tick={{ fill: CHART_COLORS.tick, fontSize: 11 }} />
              <Tooltip {...tooltipStyle} />
              <Line
                type="monotone"
                dataKey="value"
                stroke="#22c55e"
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Top 5 Products by Revenue"
          empty={topRevenueProducts.length === 0}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={topRevenueProducts} layout="vertical" margin={{ left: 8 }}>
              <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
              <XAxis type="number" tick={{ fill: CHART_COLORS.tick, fontSize: 11 }} />
              <YAxis
                type="category"
                dataKey="name"
                width={90}
                tick={{ fill: CHART_COLORS.tick, fontSize: 11 }}
              />
              <Tooltip {...tooltipStyle} />
              <Bar dataKey="value" fill={CHART_COLORS.bar} radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Top 5 Products by Profit Margin %"
          empty={topMarginProducts.length === 0}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={topMarginProducts} layout="vertical" margin={{ left: 8 }}>
              <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
              <XAxis type="number" tick={{ fill: CHART_COLORS.tick, fontSize: 11 }} />
              <YAxis
                type="category"
                dataKey="name"
                width={90}
                tick={{ fill: CHART_COLORS.tick, fontSize: 11 }}
              />
              <Tooltip {...tooltipStyle} />
              <Bar dataKey="value" fill="#a855f7" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Staff Sales Comparison"
          empty={staffSalesData.length === 0}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={staffSalesData}>
              <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
              <XAxis dataKey="name" tick={{ fill: CHART_COLORS.tick, fontSize: 11 }} />
              <YAxis tick={{ fill: CHART_COLORS.tick, fontSize: 11 }} />
              <Tooltip {...tooltipStyle} />
              <Bar dataKey="value" fill={CHART_COLORS.bar} radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Business Health Score Trend (7 Days)"
          empty={sales.length === 0}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={healthTrend}>
              <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fill: CHART_COLORS.tick, fontSize: 11 }} />
              <YAxis domain={[0, 100]} tick={{ fill: CHART_COLORS.tick, fontSize: 11 }} />
              <Tooltip {...tooltipStyle} />
              <Line
                type="monotone"
                dataKey="score"
                stroke="#f59e0b"
                strokeWidth={2}
                dot={{ fill: '#f59e0b', r: 4 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </OwnerLayout>
  );
}
