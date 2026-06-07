import { useCallback, useEffect, useState } from 'react';

import { OwnerLayout } from '../../components/OwnerLayout';
import { supabase } from '../../lib/supabase';

type Product = {
  id: string | number;
  name: string;
  category?: string | null;
  cost_price?: number | null;
  stock_quantity?: number | null;
};

const inputClass =
  'h-10 w-full min-w-[80px] rounded-lg border border-gray-700 bg-gray-800 px-3 text-base text-white focus:border-blue-500 focus:outline-none';

function variancePercent(expected: number, variance: number) {
  if (expected === 0) return variance === 0 ? 0 : 100;
  return Math.abs((variance / expected) * 100);
}

async function insertStockMovement(
  payload: Record<string, unknown>,
): Promise<{ error: { message: string } | null }> {
  let result = await supabase.from('stock_movements').insert(payload);
  if (result.error?.message?.includes('movement_type')) {
    const { movement_type, ...rest } = payload;
    result = await supabase.from('stock_movements').insert({
      ...rest,
      type: movement_type,
    });
  }
  return result;
}

export default function StockCount() {
  const businessId = localStorage.getItem('business_id');

  const [products, setProducts] = useState<Product[]>([]);
  const [actualById, setActualById] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const fetchProducts = useCallback(async () => {
    if (!businessId) {
      setError('No business_id found. Please log in first.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    const { data, error: fetchError } = await supabase
      .from('products')
      .select('id, name, category, cost_price, stock_quantity')
      .eq('business_id', businessId)
      .order('name', { ascending: true });

    if (fetchError) {
      setError(fetchError.message);
      setProducts([]);
      setActualById({});
    } else {
      const list = (data as Product[]) || [];
      setProducts(list);
      const initial: Record<string, string> = {};
      for (const p of list) {
        initial[String(p.id)] = String(p.stock_quantity ?? 0);
      }
      setActualById(initial);
    }

    setLoading(false);
  }, [businessId]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  function setActual(id: string | number, value: string) {
    setActualById((prev) => ({ ...prev, [String(id)]: value }));
  }

  async function handleSaveAll() {
    if (!businessId) return;

    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      for (const product of products) {
        const id = String(product.id);
        const expected = Number(product.stock_quantity ?? 0);
        const actualRaw = actualById[id];
        const actual =
          actualRaw === '' || actualRaw === undefined
            ? expected
            : Number(actualRaw);

        if (Number.isNaN(actual)) {
          throw new Error(`Invalid actual quantity for ${product.name}.`);
        }

        const variance = actual - expected;
        const cost = Number(product.cost_price ?? 0);

        const { error: updateError } = await supabase
          .from('products')
          .update({ stock_quantity: actual })
          .eq('business_id', businessId)
          .eq('id', product.id);

        if (updateError) throw new Error(updateError.message);

        const movementPayload = {
          business_id: businessId,
          product_id: product.id,
          movement_type: 'ADJUSTMENT',
          quantity: variance,
          reason: 'Stock Count',
          recorded_by: 'owner',
        };

        const { error: movementError } = await insertStockMovement(
          movementPayload,
        );
        if (movementError) throw new Error(movementError.message);

        const pct = variancePercent(expected, variance);
        if (pct > 5) {
          const message = `${product.name} stock mismatch. Expected: ${expected} Actual: ${actual} Variance: ${variance}`;
          const { error: alertError } = await supabase.from('alerts').insert({
            business_id: businessId,
            product_id: product.id,
            type: 'TRUST',
            severity: 'critical',
            message,
            financial_impact: variance * cost,
            resolved: false,
          });

          if (alertError) throw new Error(alertError.message);
        }
      }

      setSuccess('Stock count saved successfully.');
      await fetchProducts();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save stock count.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <OwnerLayout>
      <div className="mb-6">
        <p className="text-sm font-semibold tracking-[0.2em] text-gray-400">
          INVENTORY
        </p>
        <h1 className="mt-2 text-2xl font-black text-white md:text-3xl">
          Stock Count
        </h1>
      </div>

      {error ? (
        <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-base text-red-200">
          {error}
        </div>
      ) : null}

      {success ? (
        <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-base text-emerald-200">
          {success}
        </div>
      ) : null}

      <section className="rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
        {loading ? (
          <p className="text-base text-gray-400">Loading products…</p>
        ) : products.length === 0 ? (
          <p className="text-base text-gray-400">
            No products found. Add products first.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-gray-800">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="bg-gray-800/80 text-xs uppercase text-gray-400">
                  <tr>
                    <th className="px-4 py-3">Product Name</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Expected Quantity</th>
                    <th className="px-4 py-3">Actual Quantity</th>
                    <th className="px-4 py-3">Variance</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((p) => {
                    const id = String(p.id);
                    const expected = Number(p.stock_quantity ?? 0);
                    const actualStr = actualById[id] ?? String(expected);
                    const actual =
                      actualStr === '' ? expected : Number(actualStr);
                    const variance = Number.isNaN(actual)
                      ? 0
                      : actual - expected;
                    const varianceClass =
                      variance < 0
                        ? 'text-red-400 font-semibold'
                        : variance > 0
                          ? 'text-green-400 font-semibold'
                          : 'text-gray-400';

                    return (
                      <tr key={id} className="border-t border-gray-800">
                        <td className="px-4 py-3 font-medium text-white">
                          {p.name}
                        </td>
                        <td className="px-4 py-3 text-gray-300">
                          {p.category || '—'}
                        </td>
                        <td className="px-4 py-3 text-gray-300">{expected}</td>
                        <td className="px-4 py-3">
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={actualStr}
                            onChange={(e) => setActual(p.id, e.target.value)}
                            className={inputClass}
                          />
                        </td>
                        <td className={`px-4 py-3 ${varianceClass}`}>
                          {Number.isNaN(actual) ? '—' : variance}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-6">
              <button
                type="button"
                onClick={handleSaveAll}
                disabled={saving}
                className="h-12 w-full rounded-xl bg-blue-600 text-base font-bold text-white transition hover:bg-blue-500 disabled:opacity-60 md:w-auto md:px-8"
              >
                {saving ? 'Saving…' : 'Save Stock Count'}
              </button>
            </div>
          </>
        )}
      </section>
    </OwnerLayout>
  );
}
