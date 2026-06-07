import { useCallback, useEffect, useState } from 'react';

import { OwnerLayout } from '../../components/OwnerLayout';
import { supabase } from '../../lib/supabase';

const CURRENCIES = [
  'NGN',
  'USD',
  'GBP',
  'EUR',
  'GHS',
  'KES',
  'ZAR',
  'UGX',
  'TZS',
  'XOF',
  'EGP',
  'MAD',
  'ETB',
] as const;
type Currency = (typeof CURRENCIES)[number];

const CURRENCY_SYMBOLS: Record<Currency, string> = {
  NGN: '₦',
  USD: '$',
  GBP: '£',
  EUR: '€',
  GHS: '₵',
  KES: 'KSh',
  ZAR: 'R',
  UGX: 'USh',
  TZS: 'TSh',
  XOF: 'CFA',
  EGP: 'E£',
  MAD: 'MAD',
  ETB: 'Br',
};

type Business = {
  id: string | number;
  name?: string | null;
  owner_email?: string | null;
  currency?: string | null;
  business_code?: string | null;
  created_at?: string | null;
};

const inputClass =
  'h-12 w-full rounded-xl border border-gray-700 bg-gray-800 px-4 text-base text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none';

const labelClass = 'mb-1 block text-sm text-gray-400';

export default function Settings() {
  const businessId = localStorage.getItem('business_id');

  const [business, setBusiness] = useState<Business | null>(null);
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState<Currency>(
    (localStorage.getItem('currency') as Currency) || 'USD',
  );
  const [ownerEmail, setOwnerEmail] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const copyBusinessCode = () => {
    if (business?.business_code) {
      navigator.clipboard.writeText(business.business_code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const loadSettings = useCallback(async () => {
    if (!businessId) {
      setError('No business_id found. Please log in first.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    const [{ data, error: bizError }, authRes] = await Promise.all([
      supabase.from('businesses').select('*').eq('id', businessId).maybeSingle(),
      supabase.auth.getUser(),
    ]);

    if (bizError) {
      setError(bizError.message);
      setLoading(false);
      return;
    }

    const b = data as Business | null;
    setBusiness(b);
    setName(b?.name ?? '');
    const cur = (b?.currency as Currency) || localStorage.getItem('currency') || 'USD';
    setCurrency(CURRENCIES.includes(cur as Currency) ? (cur as Currency) : 'USD');
    localStorage.setItem('currencySymbol', CURRENCY_SYMBOLS[CURRENCIES.includes(cur as Currency) ? (cur as Currency) : 'USD']);
    setOwnerEmail(b?.owner_email ?? authRes.data.user?.email ?? '—');

    setLoading(false);
  }, [businessId]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  async function handleCurrencyChange(value: Currency) {
    setCurrency(value);
    localStorage.setItem('currency', value);
    localStorage.setItem('currencySymbol', CURRENCY_SYMBOLS[value]);
    if (!businessId) return;

    await supabase
      .from('businesses')
      .update({ currency: value })
      .eq('id', businessId);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!businessId) return;

    setSaving(true);
    setError(null);
    setSuccess(null);

    const { error: updateError } = await supabase
      .from('businesses')
      .update({ name: name.trim(), currency })
      .eq('id', businessId);

    setSaving(false);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    localStorage.setItem('currency', currency);
    localStorage.setItem('currencySymbol', CURRENCY_SYMBOLS[currency]);
    setSuccess('Settings saved');
    await loadSettings();
  }

  return (
    <OwnerLayout>
      <div className="mb-6">
        <p className="text-sm font-semibold tracking-[0.2em] text-gray-400">
          SYSTEM
        </p>
        <h1 className="mt-2 text-2xl font-black text-white md:text-3xl">
          Settings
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
        <h2 className="mb-4 text-lg font-bold text-white">Business Settings</h2>

        {loading ? (
          <p className="text-base text-gray-400">Loading…</p>
        ) : (
          <form onSubmit={handleSave} className="max-w-xl space-y-4">
            <div>
              <label className={labelClass}>Business Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
                required
              />
            </div>
            <div>
              <label className={labelClass}>Currency</label>
              <select
                value={currency}
                onChange={(e) =>
                  handleCurrencyChange(e.target.value as Currency)
                }
                className={inputClass}
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c} ({CURRENCY_SYMBOLS[c]})
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="h-12 rounded-xl bg-blue-600 px-8 text-base font-bold text-white transition hover:bg-blue-500 disabled:opacity-60"
            >
              {saving ? 'Saving…' : 'Save Settings'}
            </button>
          </form>
        )}
      </section>

      <section className="rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
        <h2 className="mb-4 text-lg font-bold text-white">Account Info</h2>
        <dl className="space-y-3 text-base">
          <div className="flex flex-col gap-1 sm:flex-row sm:gap-4">
            <dt className="text-gray-500 sm:w-40">Owner email</dt>
            <dd className="text-white">{ownerEmail}</dd>
          </div>
          <div className="flex flex-col gap-1 sm:flex-row sm:gap-4">
            <dt className="text-gray-500 sm:w-40">Business ID</dt>
            <dd className="break-all text-white">{businessId ?? '—'}</dd>
          </div>
          <div className="flex flex-col gap-1 sm:flex-row sm:gap-4">
            <dt className="text-gray-500 sm:w-40">Created</dt>
            <dd className="text-white">
              {business?.created_at
                ? new Date(business.created_at).toLocaleString()
                : '—'}
            </dd>
          </div>
        </dl>
      </section>

      <section className="rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
        <h2 className="mb-4 text-lg font-bold text-white">Business Code</h2>
        <div className="flex items-center gap-3">
          <div className="flex-1">
            <div className="mb-2 text-sm text-gray-400">
              Share this code with your staff so they can log in
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={business?.business_code || 'Generating...'}
                readOnly
                className="h-12 flex-1 rounded-xl border border-gray-700 bg-gray-800 px-4 text-2xl font-mono text-white uppercase tracking-widest"
              />
              <button
                onClick={copyBusinessCode}
                disabled={!business?.business_code}
                className="h-12 rounded-xl bg-blue-600 px-4 text-base font-semibold text-white transition hover:bg-blue-500 disabled:opacity-60"
              >
                {copied ? 'Copied!' : 'Copy'}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
        <h2 className="mb-4 text-lg font-bold text-white">Billing</h2>
        <button
          onClick={() => window.location.href = '/owner/billing'}
          className="h-12 w-full rounded-xl bg-blue-600 px-8 text-base font-bold text-white transition hover:bg-blue-500"
        >
          Manage Subscription
        </button>
      </section>
    </OwnerLayout>
  );
}
