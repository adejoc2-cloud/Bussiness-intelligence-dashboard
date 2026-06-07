import { useCallback, useEffect, useState } from 'react';

import { OwnerLayout } from '../../components/OwnerLayout';
import { supabase } from '../../lib/supabase';
import { getDaysRemaining, isTrialActive, getPlanForStaffCount, PLANS, calculateTotalPrice, type PlanType } from '../../lib/subscription';

type Payment = {
  id: string | number;
  amount: number;
  currency: string;
  status: string;
  created_at: string;
  plan?: string | null;
};

export default function Billing() {
  const businessId = localStorage.getItem('business_id');
  const currency = localStorage.getItem('currency') || 'USD';

  const [trialEndDate, setTrialEndDate] = useState<string | null>(null);
  const [staffCount, setStaffCount] = useState(0);
  const [currentPlan, setCurrentPlan] = useState<PlanType>('starter');
  const [payments, setPayments] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const fetchBillingData = useCallback(async () => {
    if (!businessId) return;

    try {
      const [businessRes, staffRes, paymentsRes] = await Promise.all([
        supabase.from('businesses').select('trial_end_date').eq('id', businessId).single(),
        supabase.from('staff').select('id').eq('business_id', businessId),
        supabase.from('payments').select('*').eq('business_id', businessId).order('created_at', { ascending: false }).limit(10),
      ]);

      if (businessRes.data) {
        setTrialEndDate(businessRes.data.trial_end_date);
      }

      if (staffRes.data) {
        setStaffCount(staffRes.data.length);
        const plan = getPlanForStaffCount(staffRes.data.length);
        setCurrentPlan(plan.id);
      }

      if (paymentsRes.data) {
        setPayments(paymentsRes.data as Payment[]);
      }
    } catch (e) {
      console.error('Failed to fetch billing data:', e);
    } finally {
      setLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    fetchBillingData();
  }, [fetchBillingData]);

  const handleSubscribe = async () => {
    if (!businessId) return;

    setProcessing(true);
    setError(null);
    setSuccess(null);

    try {
      const plan = PLANS[currentPlan];
      const total = calculateTotalPrice(plan);

      // Initialize Flutterwave payment
      const FlutterwaveCheckout = (window as any).FlutterwaveCheckout;
      if (!FlutterwaveCheckout) {
        setError('Payment gateway not loaded. Please refresh the page.');
        setProcessing(false);
        return;
      }

      FlutterwaveCheckout({
        public_key: import.meta.env.VITE_FLUTTERWAVE_PUBLIC_KEY,
        tx_ref: `opsiq-${businessId}-${Date.now()}`,
        amount: total,
        currency: currency,
        payment_options: 'card, banktransfer, ussd',
        customer: {
          email: localStorage.getItem('owner_email') || '',
          name: 'OpsIQ Business',
        },
        customizations: {
          title: 'OpsIQ Subscription',
          description: `${plan.name} Plan - ${plan.monthlyPrice}/${currency}/month`,
          logo: '',
        },
        callback: async (response: any) => {
          if (response.status === 'successful') {
            // Record payment
            await supabase.from('payments').insert({
              business_id: businessId,
              amount: total,
              currency: currency,
              status: 'successful',
              transaction_id: response.transaction_id,
              plan: plan.id,
              created_at: new Date().toISOString(),
            });

            // Extend subscription by 30 days
            const newEndDate = new Date();
            newEndDate.setDate(newEndDate.getDate() + 30);
            
            await supabase
              .from('businesses')
              .update({ trial_end_date: newEndDate.toISOString() })
              .eq('id', businessId);

            setSuccess('Payment successful! Subscription extended by 30 days.');
            await fetchBillingData();
          } else {
            setError('Payment failed. Please try again.');
          }
          setProcessing(false);
        },
        onclose: () => {
          setProcessing(false);
        },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Payment processing failed');
      setProcessing(false);
    }
  };

  if (loading) {
    return (
      <OwnerLayout>
        <div className="flex items-center justify-center min-h-[400px]">
          <div className="text-gray-400">Loading billing information...</div>
        </div>
      </OwnerLayout>
    );
  }

  const plan = PLANS[currentPlan];
  const daysRemaining = trialEndDate ? getDaysRemaining(trialEndDate) : 0;
  const trialActive = trialEndDate && isTrialActive(trialEndDate);

  return (
    <OwnerLayout>
      <div className="mb-6">
        <p className="text-sm font-semibold tracking-[0.2em] text-gray-400">
          SETTINGS
        </p>
        <h1 className="mt-2 text-2xl font-black text-white md:text-3xl">
          Billing
        </h1>
      </div>

      {error ? (
        <div className="mb-4 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          {error}
        </div>
      ) : null}

      {success ? (
        <div className="mb-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm text-emerald-200">
          {success}
        </div>
      ) : null}

      {/* Current Plan */}
      <section className="mb-8 rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
        <h2 className="mb-4 text-lg font-bold text-white">Current Plan</h2>
        
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {Object.values(PLANS).map((p) => (
            <div
              key={p.id}
              className={`rounded-xl border p-4 ${
                p.id === currentPlan
                  ? 'border-blue-500 bg-blue-500/10'
                  : 'border-gray-800 bg-gray-800'
              }`}
            >
              <div className="mb-2">
                <span className="text-sm font-semibold text-gray-400">Plan</span>
                <div className="text-xl font-bold text-white">{p.name}</div>
              </div>
              <div className="mb-2">
                <span className="text-sm font-semibold text-gray-400">Monthly Price</span>
                <div className="text-xl font-bold text-white">
                  {currency}{p.monthlyPrice}
                </div>
              </div>
              <div className="mb-2">
                <span className="text-sm font-semibold text-gray-400">Staff Range</span>
                <div className="text-sm text-gray-300">
                  {p.staffMin} - {p.staffMax === Infinity ? '∞' : p.staffMax} staff
                </div>
              </div>
              {p.id === currentPlan && (
                <div className="mt-3 text-xs font-semibold text-blue-400">
                  Current Plan
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Subscription Status */}
      <section className="mb-8 rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
        <h2 className="mb-4 text-lg font-bold text-white">Subscription Status</h2>
        
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <span className="text-sm text-gray-400">Staff Count</span>
            <span className="text-base font-semibold text-white">{staffCount}</span>
          </div>
          
          <div className="flex justify-between items-center">
            <span className="text-sm text-gray-400">Recommended Plan</span>
            <span className="text-base font-semibold text-white">{plan.name}</span>
          </div>
          
          <div className="flex justify-between items-center">
            <span className="text-sm text-gray-400">Trial Status</span>
            <span className={`text-base font-semibold ${trialActive ? 'text-green-400' : 'text-orange-400'}`}>
              {trialActive ? `Active (${daysRemaining} days remaining)` : 'Expired'}
            </span>
          </div>
          
          <div className="flex justify-between items-center">
            <span className="text-sm text-gray-400">Monthly Cost</span>
            <span className="text-base font-semibold text-white">
              {currency}{plan.monthlyPrice}
            </span>
          </div>
          
          <div className="flex justify-between items-center">
            <span className="text-sm text-gray-400">Setup Fee (one-time)</span>
            <span className="text-base font-semibold text-white">{currency}20</span>
          </div>
          
          <div className="flex justify-between items-center border-t border-gray-800 pt-4">
            <span className="text-sm font-semibold text-gray-300">Total (first payment)</span>
            <span className="text-xl font-bold text-white">
              {currency}{calculateTotalPrice(plan)}
            </span>
          </div>
        </div>

        {!trialActive && (
          <button
            onClick={handleSubscribe}
            disabled={processing}
            className="mt-6 h-12 w-full rounded-xl bg-blue-600 px-8 text-base font-bold text-white transition hover:bg-blue-500 disabled:opacity-60"
          >
            {processing ? 'Processing...' : `Subscribe to ${plan.name} Plan`}
          </button>
        )}
      </section>

      {/* Payment History */}
      <section className="rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
        <h2 className="mb-4 text-lg font-bold text-white">Payment History</h2>
        
        {payments.length === 0 ? (
          <p className="text-base text-gray-400">No payments yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-gray-800">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="bg-gray-800/80 text-xs uppercase text-gray-400">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Plan</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((payment) => (
                  <tr key={String(payment.id)} className="border-t border-gray-800">
                    <td className="px-4 py-3 text-gray-300">
                      {payment.created_at
                        ? new Date(payment.created_at).toLocaleDateString()
                        : '—'}
                    </td>
                    <td className="px-4 py-3 text-white capitalize">
                      {payment.plan || '—'}
                    </td>
                    <td className="px-4 py-3 text-white font-semibold">
                      {payment.currency}{payment.amount}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-1 rounded-full text-xs font-semibold ${
                          payment.status === 'successful'
                            ? 'bg-green-500/20 text-green-400'
                            : 'bg-red-500/20 text-red-400'
                        }`}
                      >
                        {payment.status}
                      </span>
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
