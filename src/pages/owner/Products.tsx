import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';

import { OwnerLayout } from '../../components/OwnerLayout';
import { supabase } from '../../lib/supabase';
import { categorizeProduct } from '../../lib/groq';

const CATEGORIES = [
  'Food',
  'Beverage',
  'Pharmacy/Medicine',
  'Stationery',
  'Electronics',
  'Clothing',
  'Toiletries',
  'Cleaning',
  'General',
] as const;

type Category = (typeof CATEGORIES)[number];

type Product = {
  id: string | number;
  business_id?: string | number;
  name: string;
  category: string;
  cost_price: number;
  selling_price: number;
  stock?: number | null;
  stock_quantity?: number | null;
  barcode?: string | null;
};

type CsvRow = {
  name: string;
  category: string;
  cost_price: number;
  selling_price: number;
  stock_quantity: number;
  barcode?: string;
};

const inputClass =
  'h-12 w-full rounded-xl border border-gray-700 bg-gray-800 px-4 text-base text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none';

const labelClass = 'mb-1 block text-sm text-gray-400';

function stockClass(stock: number) {
  if (stock < 10) return 'text-red-400 font-semibold';
  if (stock < 20) return 'text-yellow-400 font-semibold';
  return 'text-green-400 font-semibold';
}

function getStock(p: Product) {
  return Number(p.stock ?? p.stock_quantity ?? 0);
}

function parseCsv(text: string): CsvRow[] {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];

  const header = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const idx = {
    name: header.indexOf('name'),
    category: header.indexOf('category'),
    cost_price: header.indexOf('cost_price'),
    selling_price: header.indexOf('selling_price'),
    stock_quantity: header.indexOf('stock_quantity'),
    barcode: header.indexOf('barcode'),
  };

  if (idx.name === -1 || idx.cost_price === -1 || idx.selling_price === -1 || idx.stock_quantity === -1) {
    throw new Error(
      'CSV must include headers: name, category, cost_price, selling_price, stock_quantity, barcode',
    );
  }

  const rows: CsvRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const name = cols[idx.name];
    if (!name) continue;

    const cost = Number(cols[idx.cost_price]);
    const sell = Number(cols[idx.selling_price]);
    const stock = Number(cols[idx.stock_quantity]);

    if (!name || Number.isNaN(cost) || Number.isNaN(sell) || Number.isNaN(stock)) {
      continue;
    }

    rows.push({
      name,
      category: cols[idx.category] || 'General',
      cost_price: cost,
      selling_price: sell,
      stock_quantity: stock,
      barcode: idx.barcode !== -1 ? cols[idx.barcode] || undefined : undefined,
    });
  }
  return rows;
}


function parseExcel(file: File): Promise<CsvRow[]> {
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
          name: header.indexOf('name'),
          category: header.indexOf('category'),
          cost_price: header.indexOf('cost_price'),
          selling_price: header.indexOf('selling_price'),
          stock_quantity: header.indexOf('stock_quantity'),
          barcode: header.indexOf('barcode'),
        };

        if (idx.name === -1 || idx.cost_price === -1 || idx.selling_price === -1 || idx.stock_quantity === -1) {
          reject(new Error(
            'Excel must include headers: name, category, cost_price, selling_price, stock_quantity, barcode',
          ));
          return;
        }

        const rows: CsvRow[] = [];
        for (let i = 1; i < jsonData.length; i++) {
          const cols = jsonData[i];
          const name = cols[idx.name];
          if (!name) continue;

          const cost = Number(cols[idx.cost_price]);
          const sell = Number(cols[idx.selling_price]);
          const stock = Number(cols[idx.stock_quantity]);

          if (!name || Number.isNaN(cost) || Number.isNaN(sell) || Number.isNaN(stock)) {
            continue;
          }

          rows.push({
            name: String(name),
            category: cols[idx.category] ? String(cols[idx.category]) : 'General',
            cost_price: cost,
            selling_price: sell,
            stock_quantity: stock,
            barcode: idx.barcode !== -1 && cols[idx.barcode] ? String(cols[idx.barcode]) : undefined,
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

function downloadTemplate() {
  const headers =
    'name,category,cost_price,selling_price,stock_quantity,barcode\n';
  const sample =
    'Rice,Food,500,800,50,6009876543210\nBeans,Food,400,700,30,6001234567890\n';
  const blob = new Blob([headers + sample], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'opsiq-products-template.csv';
  a.click();
  URL.revokeObjectURL(url);
}

function downloadTemplateAsExcel() {
  const data = [
    ['name', 'category', 'cost_price', 'selling_price', 'stock_quantity', 'barcode'],
    ['Rice', 'Food', 500, 800, 50, '6009876543210'],
    ['Beans', 'Food', 400, 700, 30, '6001234567890'],
  ];
  const worksheet = XLSX.utils.aoa_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Products');
  XLSX.writeFile(workbook, 'opsiq-products-template.xlsx');
}

export default function Products() {
  const businessId = localStorage.getItem('business_id');

  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<Category>('General');
  const [barcode, setBarcode] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [openingStock, setOpeningStock] = useState('');

  const [editingId, setEditingId] = useState<string | number | null>(null);
  const [editName, setEditName] = useState('');
  const [editCategory, setEditCategory] = useState<Category>('General');
  const [editBarcode, setEditBarcode] = useState('');
  const [editCost, setEditCost] = useState('');
  const [editSell, setEditSell] = useState('');
  const [editStock, setEditStock] = useState('');

  const [csvPreview, setCsvPreview] = useState<CsvRow[]>([]);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const currency = useMemo(
    () => localStorage.getItem('currency') || 'USD',
    [],
  );

  const existingNames = useMemo(
    () => new Set(products.map((p) => p.name.trim().toLowerCase())),
    [products],
  );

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
      .select('*')
      .eq('business_id', businessId)
      .order('name', { ascending: true });

    if (fetchError) {
      setError(fetchError.message);
      setProducts([]);
    } else {
      setProducts((data as Product[]) || []);
    }
    setLoading(false);
  }, [businessId]);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  async function handleAddProduct(e: React.FormEvent) {
    e.preventDefault();
    if (!businessId) return;

    if (!name.trim()) {
      setError('Product name is required.');
      return;
    }

    const cost = Number(costPrice);
    const sell = Number(sellingPrice);
    const stock = Number(openingStock);

    if (Number.isNaN(cost) || Number.isNaN(sell) || Number.isNaN(stock)) {
      setError('Cost price, selling price, and opening stock must be valid numbers.');
      return;
    }

    setSubmitting(true);
    setError(null);

    const { error: insertError } = await supabase.from('products').insert({
      business_id: businessId,
      name: name.trim(),
      category,
      barcode: barcode.trim() || null,
      cost_price: cost,
      selling_price: sell,
      stock_quantity: stock,
    });

    setSubmitting(false);

    if (insertError) {
      setError(insertError.message);
      return;
    }

    setName('');
    setCategory('General');
    setBarcode('');
    setCostPrice('');
    setSellingPrice('');
    setOpeningStock('');
    await fetchProducts();
  }

  function startEdit(p: Product) {
    setEditingId(p.id);
    setEditName(p.name);
    setEditCategory(
      CATEGORIES.includes(p.category as Category)
        ? (p.category as Category)
        : p.category as Category,
    );
    setEditBarcode(p.barcode ?? '');
    setEditCost(String(p.cost_price ?? ''));
    setEditSell(String(p.selling_price ?? ''));
    setEditStock(String(getStock(p)));
  }

  async function saveEdit() {
    if (!businessId || editingId == null) return;

    const cost = Number(editCost);
    const sell = Number(editSell);
    const stock = Number(editStock);

    if (!editName.trim() || Number.isNaN(cost) || Number.isNaN(sell) || Number.isNaN(stock)) {
      setError('Please fill all edit fields with valid values.');
      return;
    }

    const { error: updateError } = await supabase
      .from('products')
      .update({
        name: editName.trim(),
        category: editCategory,
        barcode: editBarcode.trim() || null,
        cost_price: cost,
        selling_price: sell,
        stock_quantity: stock,
      })
      .eq('business_id', businessId)
      .eq('id', editingId);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    setEditingId(null);
    await fetchProducts();
  }

  async function deleteProduct(id: string | number) {
    if (!businessId) return;
    if (!window.confirm('Delete this product?')) return;

    const { error: deleteError } = await supabase
      .from('products')
      .delete()
      .eq('business_id', businessId)
      .eq('id', id);

    if (deleteError) {
      setError(deleteError.message);
      return;
    }
    await fetchProducts();
  }

  async function handleCsvFile(file: File) {
    const fileExtension = file.name.split('.').pop()?.toLowerCase();
    
    try {
      let rows: CsvRow[];
      if (fileExtension === 'xlsx' || fileExtension === 'xls') {
        rows = await parseExcel(file);
      } else {
        const reader = new FileReader();
        rows = await new Promise((resolve, reject) => {
          reader.onload = () => {
            try {
              resolve(parseCsv(String(reader.result ?? '')));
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

    const toInsert = csvPreview.filter(
      (row) => !existingNames.has(row.name.trim().toLowerCase()),
    );

    if (toInsert.length === 0) {
      setError('All rows are duplicates or invalid. Nothing to import.');
      setImporting(false);
      return;
    }

    // Use Groq AI to categorize products with missing or unrecognized categories
    const categorizedRows = await Promise.all(
      toInsert.map(async (row) => {
        const hasCategory = row.category && row.category.trim() !== '';
        const isRecognizedCategory = CATEGORIES.includes(row.category as Category);
        
        if (!hasCategory || !isRecognizedCategory) {
          const aiCategory = await categorizeProduct(row.name);
          return { ...row, category: aiCategory };
        }
        return row;
      })
    );

    const payload = categorizedRows.map((row) => ({
      business_id: businessId,
      name: row.name.trim(),
      category: row.category,
      barcode: row.barcode?.trim() || null,
      cost_price: row.cost_price,
      selling_price: row.selling_price,
      stock_quantity: row.stock_quantity,
    }));

    const { error: insertError } = await supabase.from('products').insert(payload);

    setImporting(false);

    if (insertError) {
      setError(insertError.message);
      return;
    }

    setCsvPreview([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
    await fetchProducts();
  }

  const previewNewCount = csvPreview.filter(
    (r) => !existingNames.has(r.name.trim().toLowerCase()),
  ).length;

  return (
    <OwnerLayout>
      <div className="mb-6">
        <p className="text-sm font-semibold tracking-[0.2em] text-gray-400">
          INVENTORY
        </p>
        <h1 className="mt-2 text-2xl font-black text-white md:text-3xl">
          Products
        </h1>
      </div>

      {error ? (
        <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-base text-red-200">
          {error}
        </div>
      ) : null}

      {/* Add Product */}
      <section className="mb-8 rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
        <h2 className="mb-4 text-lg font-bold text-white">Add Product</h2>
        <form
          onSubmit={handleAddProduct}
          className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3"
        >
          <div className="md:col-span-2 lg:col-span-1">
            <label className={labelClass}>Product name *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
              placeholder="Product name"
            />
          </div>
          <div>
            <label className={labelClass}>Category</label>
            <input
              list="category-list"
              value={category}
              onChange={(e) => setCategory(e.target.value as Category)}
              className={inputClass}
              placeholder="Select or type category"
            />
            <datalist id="category-list">
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </datalist>
          </div>
          <div>
            <label className={labelClass}>Barcode</label>
            <input
              type="text"
              placeholder="Barcode number (optional)"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className={labelClass}>Cost Price *</label>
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
            <label className={labelClass}>Selling Price *</label>
            <input
              type="number"
              required
              min="0"
              step="0.01"
              value={sellingPrice}
              onChange={(e) => setSellingPrice(e.target.value)}
              className={inputClass}
              placeholder="0.00"
            />
          </div>
          <div>
            <label className={labelClass}>Opening Stock Quantity *</label>
            <input
              type="number"
              required
              min="0"
              step="1"
              value={openingStock}
              onChange={(e) => setOpeningStock(e.target.value)}
              className={inputClass}
              placeholder="0"
            />
          </div>
          <div className="flex items-end md:col-span-2 lg:col-span-3">
            <button
              type="submit"
              disabled={submitting}
              className="h-12 w-full rounded-xl bg-blue-600 text-base font-bold text-white transition hover:bg-blue-500 disabled:opacity-60 md:w-auto md:px-8"
            >
              {submitting ? 'Saving…' : 'Add Product'}
            </button>
          </div>
        </form>
      </section>

      {/* CSV Bulk Upload */}
      <section className="mb-8 rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
        <h2 className="mb-4 text-lg font-bold text-white">CSV Bulk Upload</h2>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <button
            type="button"
            onClick={downloadTemplate}
            className="h-12 rounded-xl border border-gray-700 bg-gray-800 px-6 text-base font-semibold text-white transition hover:bg-gray-700"
          >
            Download CSV Template
          </button>
          <button
            type="button"
            onClick={downloadTemplateAsExcel}
            className="h-12 rounded-xl border border-gray-700 bg-gray-800 px-6 text-base font-semibold text-white transition hover:bg-gray-700"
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
              disabled={importing || previewNewCount === 0}
              className="h-12 rounded-xl bg-blue-600 px-6 text-base font-bold text-white transition hover:bg-blue-500 disabled:opacity-60"
            >
              {importing
                ? 'Importing…'
                : `Confirm Import (${previewNewCount} new)`}
            </button>
          ) : null}
        </div>

        {csvPreview.length > 0 ? (
          <div className="mt-4 overflow-x-auto rounded-xl border border-gray-800">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-gray-800/80 text-xs uppercase text-gray-400">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Cost</th>
                  <th className="px-4 py-3">Sell</th>
                  <th className="px-4 py-3">Stock</th>
                  <th className="px-4 py-3">Barcode</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {csvPreview.map((row, i) => {
                  const dup = existingNames.has(row.name.trim().toLowerCase());
                  return (
                    <tr key={`${row.name}-${i}`} className="border-t border-gray-800">
                      <td className="px-4 py-3 text-white">{row.name}</td>
                      <td className="px-4 py-3 text-gray-300">{row.category}</td>
                      <td className="px-4 py-3 text-gray-300">{row.cost_price}</td>
                      <td className="px-4 py-3 text-gray-300">{row.selling_price}</td>
                      <td className="px-4 py-3 text-gray-300">{row.stock_quantity}</td>
                      <td className="px-4 py-3 text-gray-300">{row.barcode || '—'}</td>
                      <td className="px-4 py-3">
                        {dup ? (
                          <span className="text-yellow-400">Duplicate — skip</span>
                        ) : (
                          <span className="text-green-400">Ready</span>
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

      {/* Products List */}
      <section className="rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
        <h2 className="mb-4 text-lg font-bold text-white">Products List</h2>

        {loading ? (
          <p className="text-base text-gray-400">Loading products…</p>
        ) : products.length === 0 ? (
          <p className="text-base text-gray-400">
            No products yet. Add your first product above.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-gray-800">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="bg-gray-800/80 text-xs uppercase text-gray-400">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Barcode</th>
                  <th className="px-4 py-3">Cost Price</th>
                  <th className="px-4 py-3">Selling Price</th>
                  <th className="px-4 py-3">Stock</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => {
                  const stock = getStock(p);
                  const isEditing = editingId === p.id;

                  if (isEditing) {
                    return (
                      <tr key={String(p.id)} className="border-t border-gray-800 bg-gray-800/30">
                        <td className="px-2 py-2">
                          <input
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="h-10 w-full min-w-[120px] rounded-lg border border-gray-700 bg-gray-900 px-2 text-base text-white"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <select
                            value={editCategory}
                            onChange={(e) =>
                              setEditCategory(e.target.value as Category)
                            }
                            className="h-10 w-full min-w-[100px] rounded-lg border border-gray-700 bg-gray-900 px-2 text-base text-white"
                          >
                            {CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-2">
                          <input
                            value={editBarcode}
                            onChange={(e) => setEditBarcode(e.target.value)}
                            className="h-10 w-full min-w-[100px] rounded-lg border border-gray-700 bg-gray-900 px-2 text-base text-white"
                            placeholder="Barcode"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            value={editCost}
                            onChange={(e) => setEditCost(e.target.value)}
                            className="h-10 w-full min-w-[80px] rounded-lg border border-gray-700 bg-gray-900 px-2 text-base text-white"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            value={editSell}
                            onChange={(e) => setEditSell(e.target.value)}
                            className="h-10 w-full min-w-[80px] rounded-lg border border-gray-700 bg-gray-900 px-2 text-base text-white"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="number"
                            value={editStock}
                            onChange={(e) => setEditStock(e.target.value)}
                            className="h-10 w-full min-w-[70px] rounded-lg border border-gray-700 bg-gray-900 px-2 text-base text-white"
                          />
                        </td>
                        <td className="px-2 py-2">
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <button
                              type="button"
                              onClick={saveEdit}
                              className="h-10 rounded-lg bg-blue-600 px-3 text-sm font-bold text-white hover:bg-blue-500"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="h-10 rounded-lg bg-gray-700 px-3 text-sm text-white hover:bg-gray-600"
                            >
                              Cancel
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr key={String(p.id)} className="border-t border-gray-800">
                      <td className="px-4 py-3 font-medium text-white">{p.name}</td>
                      <td className="px-4 py-3 text-gray-300">{p.category || '—'}</td>
                      <td className="px-4 py-3 text-gray-300">{p.barcode || '—'}</td>
                      <td className="px-4 py-3 text-gray-300">
                        {currency}{' '}
                        {Number(p.cost_price).toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                        })}
                      </td>
                      <td className="px-4 py-3 text-gray-300">
                        {currency}{' '}
                        {Number(p.selling_price).toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                        })}
                      </td>
                      <td className={`px-4 py-3 ${stockClass(stock)}`}>{stock}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <button
                            type="button"
                            onClick={() => startEdit(p)}
                            className="h-10 rounded-lg bg-gray-700 px-3 text-sm font-semibold text-white hover:bg-gray-600"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteProduct(p.id)}
                            className="h-10 rounded-lg bg-red-600/80 px-3 text-sm font-semibold text-white hover:bg-red-600"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </OwnerLayout>
  );
}
