import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';

import { OwnerLayout } from '../../components/OwnerLayout';
import { supabase } from '../../lib/supabase';
import { categorizeExpense } from '../../lib/groq';

const CATEGORIES = [
  'Rent',
  'Electricity',
  'Salary',
  'Supplier Payment',
  'Transport',
  'Equipment',
  'Repairs',
  'Other',
  'General',
] as const;

type Category = (typeof CATEGORIES)[number];

type Expense = {
  id: string | number;
  business_id?: string | number;
  category: string;
  amount: number;
  description?: string | null;
  created_at?: string | null;
};

type CsvExpenseRow = {
  category: string;
  amount: number;
  description: string;
  date: string;
  created_at: string;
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

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function startOfMonth() {
  const d = new Date();
  d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatMoney(currency: string, value: number) {
  const v = Number.isFinite(value) ? value : 0;
  const symbol = currency === 'USD' ? '$' : `${currency} `;
  return `${symbol}${v.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function normalizeCategory(value: string): Category {
  const match = CATEGORIES.find(
    (c) => c.toLowerCase() === value.trim().toLowerCase(),
  );
  return match ?? 'Other';
}

function parseExpenseDate(dateStr: string) {
  const trimmed = dateStr.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T12:00:00`).toISOString();
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString();
  }
  return new Date(`${todayDateInputValue()}T12:00:00`).toISOString();
}

function parseExpenseCsv(text: string): CsvExpenseRow[] {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];

  const header = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const idx = {
    category: header.indexOf('category'),
    amount: header.indexOf('amount'),
    description: header.indexOf('description'),
    date: header.indexOf('date'),
  };

  if (Object.values(idx).some((i) => i === -1)) {
    throw new Error(
      'CSV must include headers: category, amount, description, date',
    );
  }

  const rows: CsvExpenseRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const amount = Number(cols[idx.amount]);
    if (Number.isNaN(amount) || amount <= 0) continue;

    const dateRaw = cols[idx.date] || todayDateInputValue();
    rows.push({
      category: normalizeCategory(cols[idx.category] || 'General'),
      amount,
      description: cols[idx.description] || '',
      date: dateRaw,
      created_at: parseExpenseDate(dateRaw),
    });
  }
  return rows;
}


function parseExpenseExcel(file: File): Promise<CsvExpenseRow[]> {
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
          category: header.indexOf('category'),
          amount: header.indexOf('amount'),
          description: header.indexOf('description'),
          date: header.indexOf('date'),
        };

        if (Object.values(idx).some((i) => i === -1)) {
          reject(new Error(
            'Excel must include headers: category, amount, description, date',
          ));
          return;
        }

        const rows: CsvExpenseRow[] = [];
        for (let i = 1; i < jsonData.length; i++) {
          const cols = jsonData[i];
          const amount = Number(cols[idx.amount]);
          if (Number.isNaN(amount) || amount <= 0) continue;

          const dateRaw = cols[idx.date] ? String(cols[idx.date]) : todayDateInputValue();
          rows.push({
            category: normalizeCategory(cols[idx.category] ? String(cols[idx.category]) : 'General'),
            amount,
            description: cols[idx.description] ? String(cols[idx.description]) : '',
            date: dateRaw,
            created_at: parseExpenseDate(dateRaw),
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

function downloadExpenseTemplate() {
  const content = [
    'category,amount,description,date',
    'Rent,1500.00,Monthly shop rent,2026-06-01',
    'Utilities,85.50,Electricity bill,2026-06-02',
  ].join('\n');
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'opsiq-expenses-template.csv';
  a.click();
  URL.revokeObjectURL(url);
}

function downloadExpenseTemplateAsExcel() {
  const data = [
    ['category', 'amount', 'description', 'date'],
    ['Rent', 1500.00, 'Monthly shop rent', '2026-06-01'],
    ['Utilities', 85.50, 'Electricity bill', '2026-06-02'],
  ];
  const worksheet = XLSX.utils.aoa_to_sheet(data);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Expenses');
  XLSX.writeFile(workbook, 'opsiq-expenses-template.xlsx');
}

export default function Expenses() {
  const businessId = localStorage.getItem('business_id');
  const currency = useMemo(
    () => localStorage.getItem('currency') || 'USD',
    [],
  );

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [csvPreview, setCsvPreview] = useState<CsvExpenseRow[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [category, setCategory] = useState<Category>('General');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(todayDateInputValue());

  const fetchExpenses = useCallback(async () => {
    if (!businessId) {
      setError('No business_id found. Please log in first.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    const { data, error: fetchError } = await supabase
      .from('expenses')
      .select('id, category, amount, description, created_at')
      .eq('business_id', businessId)
      .order('created_at', { ascending: false });

    if (fetchError) {
      setError(fetchError.message);
      setExpenses([]);
    } else {
      setExpenses((data as Expense[]) || []);
    }

    setLoading(false);
  }, [businessId]);

  useEffect(() => {
    fetchExpenses();
  }, [fetchExpenses]);

  const { todayTotal, monthTotal } = useMemo(() => {
    const todayStart = startOfToday().getTime();
    const monthStart = startOfMonth().getTime();

    let today = 0;
    let month = 0;

    for (const e of expenses) {
      const amt = Number(e.amount) || 0;
      const ts = e.created_at ? new Date(e.created_at).getTime() : 0;
      if (ts >= monthStart) month += amt;
      if (ts >= todayStart) today += amt;
    }

    return { todayTotal: today, monthTotal: month };
  }, [expenses]);

  async function handleAddExpense(e: React.FormEvent) {
    e.preventDefault();
    if (!businessId) return;

    const amt = Number(amount);
    if (!amount || Number.isNaN(amt) || amt <= 0) {
      setError('Amount is required and must be greater than 0.');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccess(null);

    const createdAt = new Date(`${date}T12:00:00`).toISOString();

    const { error: insertError } = await supabase.from('expenses').insert({
      business_id: businessId,
      category,
      amount: amt,
      description: description.trim() || null,
      created_at: createdAt,
    });

    setSubmitting(false);

    if (insertError) {
      setError(insertError.message);
      return;
    }

    setCategory('General');
    setAmount('');
    setDescription('');
    setDate(todayDateInputValue());
    setSuccess('Expense added successfully.');
    await fetchExpenses();
  }

  async function handleCsvFile(file: File) {
    const fileExtension = file.name.split('.').pop()?.toLowerCase();
    
    try {
      let rows: CsvExpenseRow[];
      if (fileExtension === 'xlsx' || fileExtension === 'xls') {
        rows = await parseExpenseExcel(file);
      } else {
        const reader = new FileReader();
        rows = await new Promise((resolve, reject) => {
          reader.onload = () => {
            try {
              resolve(parseExpenseCsv(String(reader.result ?? '')));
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
        setError('No valid expense rows found in file.');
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
    setSuccess(null);

    // Use Groq AI to categorize expenses with missing or unrecognized categories
    const categorizedRows = await Promise.all(
      csvPreview.map(async (row) => {
        const hasCategory = row.category && row.category.trim() !== '';
        const isRecognizedCategory = CATEGORIES.includes(row.category as Category);
        
        if (!hasCategory || !isRecognizedCategory) {
          const aiCategory = await categorizeExpense(row.description);
          return { ...row, category: aiCategory };
        }
        return row;
      })
    );

    const payload = categorizedRows.map((row) => ({
      business_id: businessId,
      category: row.category,
      amount: row.amount,
      description: row.description.trim() || null,
      created_at: row.created_at,
    }));

    const { error: insertError } = await supabase
      .from('expenses')
      .insert(payload);

    setImporting(false);

    if (insertError) {
      setError(insertError.message);
      return;
    }

    setSuccess(`Successfully imported ${payload.length} expense(s).`);
    setCsvPreview([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
    await fetchExpenses();
  }

  async function deleteExpense(id: string | number) {
    if (!businessId) return;
    if (!window.confirm('Delete this expense?')) return;

    const { error: deleteError } = await supabase
      .from('expenses')
      .delete()
      .eq('business_id', businessId)
      .eq('id', id);

    if (deleteError) {
      setError(deleteError.message);
      return;
    }

    await fetchExpenses();
  }

  return (
    <OwnerLayout>
      <div className="mb-6">
        <p className="text-sm font-semibold tracking-[0.2em] text-gray-400">
          FINANCE
        </p>
        <h1 className="mt-2 text-2xl font-black text-white md:text-3xl">
          Expenses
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

      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-gray-800 bg-gray-900 p-5">
          <p className="text-xs uppercase tracking-wider text-gray-500">
            Today&apos;s Total
          </p>
          <p className="mt-2 text-2xl font-bold text-white">
            {formatMoney(currency, todayTotal)}
          </p>
        </div>
        <div className="rounded-2xl border border-gray-800 bg-gray-900 p-5">
          <p className="text-xs uppercase tracking-wider text-gray-500">
            This Month&apos;s Total
          </p>
          <p className="mt-2 text-2xl font-bold text-white">
            {formatMoney(currency, monthTotal)}
          </p>
        </div>
      </div>

      <section className="mb-8 rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
        <h2 className="mb-4 text-lg font-bold text-white">Add Expense</h2>
        <form
          onSubmit={handleAddExpense}
          className="grid grid-cols-1 gap-4 md:grid-cols-2"
        >
          <div>
            <label className={labelClass}>Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as Category)}
              className={inputClass}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Amount *</label>
            <input
              type="number"
              required
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={inputClass}
              placeholder="0.00"
            />
          </div>
          <div className="md:col-span-2">
            <label className={labelClass}>Description</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={inputClass}
              placeholder="What was this expense for?"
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
          <div className="flex items-end">
            <button
              type="submit"
              disabled={submitting}
              className="h-12 w-full rounded-xl bg-blue-600 text-base font-bold text-white transition hover:bg-blue-500 disabled:opacity-60 md:w-auto md:px-8"
            >
              {submitting ? 'Saving…' : 'Add Expense'}
            </button>
          </div>
        </form>
      </section>

      <section className="mb-8 rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
        <h2 className="mb-4 text-lg font-bold text-white">CSV Bulk Upload</h2>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <button
            type="button"
            onClick={downloadExpenseTemplate}
            className="h-12 rounded-xl border border-gray-700 bg-gray-800 px-6 text-base font-semibold text-white transition hover:bg-gray-700"
          >
            Download CSV Template
          </button>
          <button
            type="button"
            onClick={downloadExpenseTemplateAsExcel}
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
              disabled={importing}
              className="h-12 rounded-xl bg-blue-600 px-6 text-base font-bold text-white transition hover:bg-blue-500 disabled:opacity-60"
            >
              {importing ? 'Importing…' : `Confirm Import (${csvPreview.length})`}
            </button>
          ) : null}
        </div>

        {csvPreview.length > 0 ? (
          <div className="mt-4 overflow-x-auto rounded-xl border border-gray-800">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-gray-800/80 text-xs uppercase text-gray-400">
                <tr>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Date</th>
                </tr>
              </thead>
              <tbody>
                {csvPreview.map((row, i) => (
                  <tr key={`${row.description}-${i}`} className="border-t border-gray-800">
                    <td className="px-4 py-3 text-gray-300">{row.category}</td>
                    <td className="px-4 py-3 text-white">
                      {row.description || '—'}
                    </td>
                    <td className="px-4 py-3 text-white">
                      {formatMoney(currency, row.amount)}
                    </td>
                    <td className="px-4 py-3 text-gray-300">{row.date}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <section className="rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
        <h2 className="mb-4 text-lg font-bold text-white">Expenses List</h2>

        {loading ? (
          <p className="text-base text-gray-400">Loading expenses…</p>
        ) : expenses.length === 0 ? (
          <p className="text-base text-gray-400">No expenses recorded yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-gray-800">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="bg-gray-800/80 text-xs uppercase text-gray-400">
                <tr>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {expenses.map((e) => (
                  <tr key={String(e.id)} className="border-t border-gray-800">
                    <td className="px-4 py-3 text-gray-300">{e.category}</td>
                    <td className="px-4 py-3 text-white">
                      {e.description || '—'}
                    </td>
                    <td className="px-4 py-3 font-semibold text-white">
                      {formatMoney(currency, Number(e.amount))}
                    </td>
                    <td className="px-4 py-3 text-gray-300">
                      {e.created_at
                        ? new Date(e.created_at).toLocaleDateString()
                        : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => deleteExpense(e.id)}
                        className="h-10 rounded-lg bg-red-600/80 px-3 text-sm font-semibold text-white hover:bg-red-600"
                      >
                        Delete
                      </button>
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
