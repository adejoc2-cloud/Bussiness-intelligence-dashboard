import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';

import { OwnerLayout } from '../../components/OwnerLayout';
import { supabase } from '../../lib/supabase';

type Product = {
  id: string | number;
  name: string;
  cost_price: number | null;
  stock_quantity?: number | null;
  barcode?: string | null;
};

type StockInCsvRow = {
  product_name: string;
  quantity_received: number;
  cost_price: number;
  supplier_name?: string;
  date?: string;
};

type StockMovement = {
  id: string | number;
  product_id: string | number;
  quantity: number | null;
  movement_type?: string | null;
  type?: string | null;
  created_at?: string | null;
  supplier_name?: string | null;
  reason?: string | null;
  products?: { name: string } | null;
};

const inputClass =
  'h-12 w-full rounded-xl border border-gray-700 bg-gray-800 px-4 text-base text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none';

const labelClass = 'mb-1 block text-sm text-gray-400';

function todayDateInputValue() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getStock(p: Product) {
  return Number(p.stock_quantity ?? 0);
}

function parseSupplier(movement: StockMovement) {
  if (movement.supplier_name?.trim()) return movement.supplier_name;
  const reason = movement.reason ?? '';
  const match = reason.match(/Supplier:\s*(.+)$/i);
  return match?.[1]?.trim() || '—';
}

function parseStockInCsv(text: string): StockInCsvRow[] {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];

  const header = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const idx = {
    product_name: header.indexOf('product_name'),
    quantity_received: header.indexOf('quantity_received'),
    cost_price: header.indexOf('cost_price'),
    supplier_name: header.indexOf('supplier_name'),
    date: header.indexOf('date'),
  };

  if (idx.product_name === -1 || idx.quantity_received === -1 || idx.cost_price === -1) {
    throw new Error(
      'CSV must include headers: product_name, quantity_received, cost_price',
    );
  }

  const rows: StockInCsvRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const productName = cols[idx.product_name];
    if (!productName) continue;

    const qty = Number(cols[idx.quantity_received]);
    const cost = Number(cols[idx.cost_price]);

    if (!productName || Number.isNaN(qty) || Number.isNaN(cost)) {
      continue;
    }

    rows.push({
      product_name: productName,
      quantity_received: qty,
      cost_price: cost,
      supplier_name: idx.supplier_name !== -1 ? cols[idx.supplier_name] || undefined : undefined,
      date: idx.date !== -1 ? cols[idx.date] || undefined : undefined,
    });
  }
  return rows;
}


function parseStockInExcel(file: File): Promise<StockInCsvRow[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const sheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 }) as any[][];
        
        if (jsonData.length < 2) {
          resolve([]);
          return;
        }

        const header = jsonData[0].map((h: any) => String(h).trim().toLowerCase());
        const idx = {
          product_name: header.indexOf('product_name'),
          quantity_received: header.indexOf('quantity_received'),
          cost_price: header.indexOf('cost_price'),
          supplier_name: header.indexOf('supplier_name'),
          date: header.indexOf('date'),
        };

        if (idx.product_name === -1 || idx.quantity_received === -1 || idx.cost_price === -1) {
          reject(new Error(
            'Excel must include headers: product_name, quantity_received, cost_price',
          ));
          return;
        }

        const rows: StockInCsvRow[] = [];
        for (let i = 1; i < jsonData.length; i++) {
          const cols = jsonData[i];
          const productName = cols[idx.product_name];
          if (!productName) continue;

          const qty = Number(cols[idx.quantity_received]);
          const cost = Number(cols[idx.cost_price]);

          if (!productName || Number.isNaN(qty) || Number.isNaN(cost)) {
            continue;
          }

          rows.push({
            product_name: String(productName),
            quantity_received: qty,
            cost_price: cost,
            supplier_name: idx.supplier_name !== -1 && cols[idx.supplier_name] ? String(cols[idx.supplier_name]) : undefined,
            date: idx.date !== -1 && cols[idx.date] ? String(cols[idx.date]) : undefined,
          });
        }
        resolve(rows);
      } catch (error) {
        reject(error);
      }
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

function downloadStockInTemplate() {
  const headers =
    'product_name,quantity_received,cost_price,supplier_name,date\n';
  const sample =
    'Rice,50,500,ABC Supplier,2024-01-15\nBeans,30,400,XYZ Supplier,2024-01-15\n';
  const blob = new Blob([headers + sample], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'opsiq-stockin-template.csv';
  a.click();
  URL.revokeObjectURL(url);
}

function downloadStockInTemplateAsExcel() {
  const data = [
    ['product_name', 'quantity_received', 'cost_price', 'supplier_name', 'date'],
    ['Rice', 50, 500, 'ABC Supplier', '2024-01-15'],
    ['Beans', 30, 400, 'XYZ Supplier', '2024-01-15'],
  ];
  const worksheet = XLSX.utils.aoa_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Stock In');
  XLSX.writeFile(workbook, 'opsiq-stockin-template.xlsx');
}

export default function StockIn() {
  const businessId = localStorage.getItem('business_id');

  const [products, setProducts] = useState<Product[]>([]);
  const [recent, setRecent] = useState<StockMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [date, setDate] = useState(todayDateInputValue());
  const [barcode, setBarcode] = useState('');
  const [csvPreview, setCsvPreview] = useState<StockInCsvRow[]>([]);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const selectedProduct = useMemo(
    () => products.find((p) => String(p.id) === productId),
    [products, productId],
  );

  const fetchProducts = useCallback(async () => {
    if (!businessId) return;
    const { data, error: err } = await supabase
      .from('products')
      .select('id, name, cost_price, stock_quantity, barcode')
      .eq('business_id', businessId)
      .order('name', { ascending: true });

    if (err) {
      setError(err.message);
      setProducts([]);
    } else {
      setProducts((data as Product[]) || []);
    }
  }, [businessId]);

  const fetchRecent = useCallback(async () => {
    if (!businessId) return;

    const { data, error: err } = await supabase
      .from('stock_movements')
      .select('id, product_id, quantity, movement_type, type, created_at, supplier_name, reason, products(name)')
      .eq('business_id', businessId)
      .eq('movement_type', 'IN')
      .order('created_at', { ascending: false })
      .limit(20);

    if (err) {
      const fallback = await supabase
        .from('stock_movements')
        .select('id, product_id, quantity, movement_type, type, created_at, supplier_name, reason, products(name)')
        .eq('business_id', businessId)
        .eq('type', 'IN')
        .order('created_at', { ascending: false })
        .limit(20);

      if (fallback.error) {
        setRecent([]);
        return;
      }
      setRecent((fallback.data as unknown as StockMovement[]) || []);
      return;
    }

    setRecent((data as unknown as StockMovement[]) || []);
  }, [businessId]);

  const loadAll = useCallback(async () => {
    if (!businessId) {
      setError('No business_id found. Please log in first.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    await Promise.all([fetchProducts(), fetchRecent()]);
    setLoading(false);
  }, [businessId, fetchProducts, fetchRecent]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (selectedProduct) {
      setCostPrice(String(selectedProduct.cost_price ?? ''));
    }
  }, [selectedProduct]);

  function resetForm() {
    setProductId('');
    setQuantity('');
    setCostPrice('');
    setSupplierName('');
    setDate(todayDateInputValue());
    setBarcode('');
  }

  function handleBarcodeScan(e: React.ChangeEvent<HTMLInputElement>) {
    const scannedBarcode = e.target.value.trim();
    setBarcode(scannedBarcode);
    
    if (!scannedBarcode || !products.length) return;
    
    // Look up product by barcode
    const product = products.find((p) => p.barcode === scannedBarcode);
    if (product) {
      setProductId(String(product.id));
      setCostPrice(String(product.cost_price ?? ''));
      setSuccess(`Found product: ${product.name}`);
      setTimeout(() => setSuccess(null), 2000);
    }
  }

  async function handleCsvFile(file: File) {
    const fileExtension = file.name.split('.').pop()?.toLowerCase();
    
    try {
      let rows: StockInCsvRow[];
      if (fileExtension === 'xlsx' || fileExtension === 'xls') {
        rows = await parseStockInExcel(file);
      } else {
        const reader = new FileReader();
        rows = await new Promise((resolve, reject) => {
          reader.onload = () => {
            try {
              resolve(parseStockInCsv(String(reader.result ?? '')));
            } catch (err) {
              reject(err);
            }
          };
          reader.onerror = reject;
          reader.readAsText(file);
        });
      }
      setCsvPreview(rows);
      setError(null);
      if (rows.length === 0) {
        setError('No valid rows found in file.');
      }
    } catch (err) {
      setCsvPreview([]);
      setError(err instanceof Error ? err.message : 'Invalid file.');
    }
  }

  async function confirmImport() {
    if (!businessId || csvPreview.length === 0) return;

    setImporting(true);
    setError(null);

    const productNameToId = new Map<string, string>();
    products.forEach((p) => {
      productNameToId.set(p.name.trim().toLowerCase(), String(p.id));
    });

    const validRows: StockInCsvRow[] = [];
    const invalidRows: string[] = [];

    for (const row of csvPreview) {
      const productId = productNameToId.get(row.product_name.trim().toLowerCase());
      if (productId) {
        validRows.push({ ...row, product_name: productId });
      } else {
        invalidRows.push(row.product_name);
      }
    }

    if (validRows.length === 0) {
      setError('No valid products found. Check product names in CSV.');
      setImporting(false);
      return;
    }

    if (invalidRows.length > 0) {
      setError(`Skipping ${invalidRows.length} invalid products: ${invalidRows.join(', ')}`);
    }

    for (const row of validRows) {
      const productId = row.product_name as string;
      const qty = row.quantity_received;
      const cost = row.cost_price;
      const supplier = row.supplier_name || '';

      const product = products.find((p) => String(p.id) === productId);
      if (!product) continue;

      const currentStock = getStock(product);
      const newStock = currentStock + qty;
      const movementCreatedAt = new Date().toISOString();

      await supabase
        .from('products')
        .update({ stock_quantity: newStock })
        .eq('business_id', businessId)
        .eq('id', productId);

      const movementPayload: Record<string, unknown> = {
        business_id: businessId,
        product_id: productId,
        movement_type: 'IN',
        quantity: qty,
        reason: supplier.trim()
          ? `Stock Purchase | Supplier: ${supplier.trim()}`
          : 'Stock Purchase',
        recorded_by: 'owner',
        created_at: movementCreatedAt,
      };

      if (supplier.trim()) {
        movementPayload.supplier_name = supplier.trim();
      }

      await supabase.from('stock_movements').insert(movementPayload);

      const amount = qty * cost;
      await supabase.from('expenses').insert({
        business_id: businessId,
        description: `Stock Purchase - ${product.name}`,
        amount,
        category: 'General',
        created_at: new Date().toISOString(),
      });
    }

    setImporting(false);
    setSuccess(`Successfully imported ${validRows.length} stock in entries.`);
    setCsvPreview([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
    await Promise.all([fetchProducts(), fetchRecent()]);
    setTimeout(() => setSuccess(null), 3000);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!businessId) return;

    const qty = Number(quantity);
    const cost = Number(costPrice);

    if (!productId) {
      setError('Please select a product.');
      return;
    }
    if (!quantity || Number.isNaN(qty) || qty <= 0) {
      setError('Quantity received is required and must be greater than 0.');
      return;
    }
    if (Number.isNaN(cost) || cost < 0) {
      setError('Cost price must be a valid number.');
      return;
    }

    const product = products.find((p) => String(p.id) === productId);
    if (!product) {
      setError('Product not found.');
      return;
    }

    setSaving(true);
    setError(null);
    setSuccess(null);

    const currentStock = getStock(product);
    const newStock = currentStock + qty;
    const productName = product.name;
    const amount = qty * cost;

    const movementCreatedAt = new Date().toISOString();

    console.log('[Stock In] Saving stock in entry:', {
      productId,
      productName,
      quantity: qty,
      cost,
      supplierName,
      currentStock,
      newStock,
      movementCreatedAt,
    });

    // 1. Increase stock
    const { error: stockError } = await supabase
      .from('products')
      .update({ stock_quantity: newStock })
      .eq('business_id', businessId)
      .eq('id', productId);

    console.log('[Stock In] Product update result:', { stockError });

    if (stockError) {
      console.error('[Stock In] Product update failed:', stockError);
      setSaving(false);
      setError(stockError.message);
      return;
    }

    // 2. Stock movement
    const movementPayload: Record<string, unknown> = {
      business_id: businessId,
      product_id: productId,
      movement_type: 'IN',
      quantity: qty,
      reason: supplierName.trim()
        ? `Stock Purchase | Supplier: ${supplierName.trim()}`
        : 'Stock Purchase',
      recorded_by: 'owner',
      created_at: movementCreatedAt,
    };

    if (supplierName.trim()) {
      movementPayload.supplier_name = supplierName.trim();
    }

    console.log('[Stock In] Inserting stock movement:', movementPayload);

    let movementError = (
      await supabase.from('stock_movements').insert(movementPayload)
    ).error;

    console.log('[Stock In] Stock movement insert result (attempt 1):', { movementError });

    if (movementError?.message?.includes('supplier_name')) {
      const { supplier_name: _removed, ...withoutSupplier } = movementPayload;
      console.log('[Stock In] Retrying without supplier_name');
      movementError = (
        await supabase.from('stock_movements').insert(withoutSupplier)
      ).error;
      console.log('[Stock In] Stock movement insert result (attempt 2):', { movementError });
    }

    if (movementError?.message?.includes('movement_type')) {
      const { movement_type, ...withType } = movementPayload;
      console.log('[Stock In] Retrying with type instead of movement_type');
      movementError = (
        await supabase.from('stock_movements').insert({
          ...withType,
          type: 'IN',
        })
      ).error;
      console.log('[Stock In] Stock movement insert result (attempt 3):', { movementError });
    }

    if (movementError) {
      console.error('[Stock In] Stock movement insert failed:', movementError);
      setSaving(false);
      setError(movementError.message);
      return;
    }

    console.log('[Stock In] Stock movement inserted successfully');

    // 3. Expense
    console.log('[Stock In] Inserting expense:', {
      business_id: businessId,
      description: `Stock Purchase - ${productName}`,
      amount,
    });
    const { error: expenseError } = await supabase.from('expenses').insert({
      business_id: businessId,
      description: `Stock Purchase - ${productName}`,
      amount,
      category: 'General',
      created_at: new Date().toISOString(),
    });

    console.log('[Stock In] Expense insert result:', { expenseError });

    if (expenseError) {
      console.error('[Stock In] Expense insert failed:', expenseError);
      setSaving(false);
      setError(expenseError.message);
      return;
    }

    console.log('[Stock In] All operations successful, refreshing data...');
    setSaving(false);
    setSuccess('Stock received successfully');
    resetForm();
    setBarcode('');
    await Promise.all([fetchProducts(), fetchRecent()]);
    console.log('[Stock In] Data refresh complete');
  }

  return (
    <OwnerLayout>
      <div className="mb-6">
        <p className="text-sm font-semibold tracking-[0.2em] text-gray-400">
          INVENTORY
        </p>
        <h1 className="mt-2 text-2xl font-black text-white md:text-3xl">
          Stock In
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

      <section className="mb-8 rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
        <h2 className="mb-4 text-lg font-bold text-white">Receive Stock</h2>

        {loading ? (
          <p className="text-base text-gray-400">Loading…</p>
        ) : products.length === 0 ? (
          <p className="text-base text-gray-400">
            No products found. Add products first.
          </p>
        ) : (
          <form
            onSubmit={handleSave}
            className="grid grid-cols-1 gap-4 md:grid-cols-2"
          >
            <div className="md:col-span-2">
              <label className={labelClass}>Barcode (Scan or Type)</label>
              <input
                type="text"
                value={barcode}
                onChange={handleBarcodeScan}
                className={inputClass}
                placeholder="Scan barcode or type..."
                autoFocus
              />
            </div>

            <div className="md:col-span-2">
              <label className={labelClass}>Product *</label>
              <select
                required
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                className={inputClass}
              >
                <option value="">Select product…</option>
                {products.map((p) => (
                  <option key={String(p.id)} value={String(p.id)}>
                    {p.name} — stock: {getStock(p)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelClass}>Quantity Received *</label>
              <input
                type="number"
                required
                min="1"
                step="1"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className={inputClass}
                placeholder="0"
              />
            </div>

            <div>
              <label className={labelClass}>Cost Price</label>
              <input
                type="number"
                required
                min="0"
                step="0.01"
                value={costPrice}
                onChange={(e) => setCostPrice(e.target.value)}
                className={inputClass}
                placeholder="0.00"
              />
            </div>

            <div>
              <label className={labelClass}>Supplier Name</label>
              <input
                type="text"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                className={inputClass}
                placeholder="Supplier"
              />
            </div>

            <div>
              <label className={labelClass}>Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={inputClass}
              />
            </div>

            <div className="flex items-end md:col-span-2">
              <button
                type="submit"
                disabled={saving}
                className="h-12 w-full rounded-xl bg-blue-600 text-base font-bold text-white transition hover:bg-blue-500 disabled:opacity-60 md:w-auto md:px-8"
              >
                {saving ? 'Saving…' : 'Save Stock In'}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* CSV Bulk Upload */}
      <section className="mb-8 rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
        <h2 className="mb-4 text-lg font-bold text-white">CSV Bulk Upload</h2>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <button
            type="button"
            onClick={downloadStockInTemplate}
            className="h-12 rounded-xl bg-gray-700 px-6 text-base font-semibold text-white transition hover:bg-gray-600"
          >
            Download CSV Template
          </button>
          <button
            type="button"
            onClick={downloadStockInTemplateAsExcel}
            className="h-12 rounded-xl bg-gray-700 px-6 text-base font-semibold text-white transition hover:bg-gray-600"
          >
            Download Excel Template
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="h-12 rounded-xl bg-gray-700 px-6 text-base font-semibold text-white transition hover:bg-gray-600"
          >
            Upload CSV or Excel
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.xls,.xlsx"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleCsvFile(file);
            }}
          />
          {csvPreview.length > 0 ? (
            <button
              type="button"
              onClick={confirmImport}
              disabled={importing}
              className="h-12 rounded-xl bg-blue-600 px-6 text-base font-semibold text-white transition hover:bg-blue-500 disabled:opacity-60"
            >
              {importing ? 'Importing...' : `Import ${csvPreview.length} Rows`}
            </button>
          ) : null}
        </div>

        {csvPreview.length > 0 ? (
          <div className="mt-4 overflow-x-auto rounded-xl border border-gray-800">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-gray-800/80 text-xs uppercase text-gray-400">
                <tr>
                  <th className="px-4 py-3">Product Name</th>
                  <th className="px-4 py-3">Quantity</th>
                  <th className="px-4 py-3">Cost Price</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {csvPreview.map((row: StockInCsvRow, i: number) => {
                  const productNameToId = new Map<string, string>();
                  products.forEach((p) => {
                    productNameToId.set(p.name.trim().toLowerCase(), String(p.id));
                  });
                  const valid = productNameToId.has(row.product_name.trim().toLowerCase());
                  return (
                    <tr key={`${row.product_name}-${i}`} className="border-t border-gray-800">
                      <td className="px-4 py-3 text-white">{row.product_name}</td>
                      <td className="px-4 py-3 text-gray-300">{row.quantity_received}</td>
                      <td className="px-4 py-3 text-gray-300">{row.cost_price}</td>
                      <td className="px-4 py-3 text-gray-300">{row.supplier_name || '—'}</td>
                      <td className="px-4 py-3">
                        {valid ? (
                          <span className="text-green-400">Ready</span>
                        ) : (
                          <span className="text-red-400">Product not found</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <section className="rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
        <h2 className="mb-4 text-lg font-bold text-white">Recent Stock In</h2>

        {recent.length === 0 ? (
          <p className="text-base text-gray-400">No stock in records yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-gray-800">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="bg-gray-800/80 text-xs uppercase text-gray-400">
                <tr>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-4 py-3">Quantity</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Supplier</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((row) => (
                  <tr key={String(row.id)} className="border-t border-gray-800">
                    <td className="px-4 py-3 font-medium text-white">
                      {row.products?.name ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-green-400 font-semibold">
                      +{row.quantity ?? 0}
                    </td>
                    <td className="px-4 py-3 text-gray-300">
                      {row.created_at
                        ? new Date(row.created_at).toLocaleDateString()
                        : '—'}
                    </td>
                    <td className="px-4 py-3 text-gray-300">
                      {parseSupplier(row)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </OwnerLayout>
  );
}
