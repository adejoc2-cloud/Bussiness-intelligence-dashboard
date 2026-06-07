import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { supabase } from '../../lib/supabase';
import { getDaysRemaining } from '../../lib/subscription';

const ADMIN_SESSION_KEY = 'opsiq_admin_session';

type Business = {
  id: string | number;
  name: string;
  owner_email: string;
  business_code: string | null;
  active: boolean;
  subscription_status: string;
  trial_end_date: string | null;
  created_at: string;
  staff_count?: number;
  last_active?: string | null;
};

type IntelligenceSummary = {
  totalAlertsToday: number;
  suspiciousBusinesses: Array<{ name: string; alertCount: number }>;
  lowTrustStaff: Array<{ businessName: string; staffName: string; score: number }>;
};

type RevenueSummary = {
  businessesByPlan: Record<string, number>;
  totalMonthlyRevenue: number;
};

export default function AdminDashboard() {
  const navigate = useNavigate();

  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [intelligenceSummary, setIntelligenceSummary] = useState<IntelligenceSummary | null>(null);
  const [revenueSummary, setRevenueSummary] = useState<RevenueSummary | null>(null);

  // Check authentication
  useEffect(() => {
    if (localStorage.getItem(ADMIN_SESSION_KEY) !== 'authenticated') {
      navigate('/admin');
    }
  }, [navigate]);

  const fetchBusinesses = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const { data, error: fetchError } = await supabase
        .from('businesses')
        .select('*')
        .order('created_at', { ascending: false });

      if (fetchError) throw new Error(fetchError.message);

      // Get staff count and last active date for each business
      const businessesWithStats = await Promise.all(
        (data as Business[]).map(async (business) => {
          const [staffRes, salesRes] = await Promise.all([
            supabase.from('staff').select('id').eq('business_id', business.id),
            supabase.from('sales').select('created_at').eq('business_id', business.id).order('created_at', { ascending: false }).limit(1),
          ]);
          
          return {
            ...business,
            staff_count: staffRes.data?.length || 0,
            last_active: salesRes.data?.[0]?.created_at || null,
          };
        })
      );

      setBusinesses(businessesWithStats);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load businesses');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchIntelligenceSummary = useCallback(async () => {
    try {
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      // Get all alerts today
      const { data: alerts } = await supabase
        .from('alerts')
        .select('*, businesses(name)')
        .gte('created_at', todayStart.toISOString());

      // Get alerts by business
      const alertsByBusiness: Record<string, number> = {};
      alerts?.forEach((alert: any) => {
        const businessName = alert.businesses?.name || 'Unknown';
        alertsByBusiness[businessName] = (alertsByBusiness[businessName] || 0) + 1;
      });

      const suspiciousBusinesses = Object.entries(alertsByBusiness)
        .map(([name, count]) => ({ name, alertCount: count }))
        .sort((a, b) => b.alertCount - a.alertCount)
        .slice(0, 5);

      // For low trust staff, we'd need to calculate staff trust scores
      // This is a placeholder since the actual calculation would be complex
      const lowTrustStaff: Array<{ businessName: string; staffName: string; score: number }> = [];

      setIntelligenceSummary({
        totalAlertsToday: alerts?.length || 0,
        suspiciousBusinesses,
        lowTrustStaff,
      });
    } catch (e) {
      console.error('Failed to fetch intelligence summary:', e);
    }
  }, []);

  const fetchRevenueSummary = useCallback(async () => {
    try {
      const { data: businesses } = await supabase
        .from('businesses')
        .select('subscription_status');

      const businessesByPlan: Record<string, number> = {};
      businesses?.forEach((business: any) => {
        const plan = business.subscription_status || 'unknown';
        businessesByPlan[plan] = (businessesByPlan[plan] || 0) + 1;
      });

      // Calculate total monthly revenue (assuming starter = $29, pro = $79, enterprise = $199)
      const planPricing: Record<string, number> = {
        starter: 29,
        pro: 79,
        enterprise: 199,
        trial: 0,
      };

      const totalMonthlyRevenue = businesses?.reduce((sum: number, business: any) => {
        const plan = business.subscription_status || 'unknown';
        return sum + (planPricing[plan] || 0);
      }, 0) || 0;

      setRevenueSummary({
        businessesByPlan,
        totalMonthlyRevenue,
      });
    } catch (e) {
      console.error('Failed to fetch revenue summary:', e);
    }
  }, []);

  useEffect(() => {
    fetchBusinesses();
    fetchIntelligenceSummary();
    fetchRevenueSummary();
  }, [fetchBusinesses, fetchIntelligenceSummary, fetchRevenueSummary]);

  const toggleActive = async (businessId: string | number, currentStatus: boolean) => {
    setActionLoading(businessId.toString());
    setError(null);

    try {
      const { error } = await supabase
        .from('businesses')
        .update({ active: !currentStatus })
        .eq('id', businessId);

      if (error) throw new Error(error.message);
      await fetchBusinesses();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to update business');
    } finally {
      setActionLoading(null);
    }
  };

  const deleteBusiness = async (businessId: string | number) => {
    if (!confirm('Are you sure you want to delete this business? This action cannot be undone.')) {
      return;
    }

    setActionLoading(businessId.toString());
    setError(null);

    try {
      // Delete related data first
      await supabase.from('staff').delete().eq('business_id', businessId);
      await supabase.from('products').delete().eq('business_id', businessId);
      await supabase.from('sales').delete().eq('business_id', businessId);
      await supabase.from('expenses').delete().eq('business_id', businessId);
      await supabase.from('stock_movements').delete().eq('business_id', businessId);
      await supabase.from('alerts').delete().eq('business_id', businessId);
      await supabase.from('payments').delete().eq('business_id', businessId);

      // Delete business
      const { error } = await supabase
        .from('businesses')
        .delete()
        .eq('id', businessId);

      if (error) throw new Error(error.message);
      await fetchBusinesses();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to delete business');
    } finally {
      setActionLoading(null);
    }
  };

  const extendTrial = async (businessId: string | number, days: number = 30) => {
    setActionLoading(businessId.toString());
    setError(null);

    try {
      const business = businesses.find(b => b.id === businessId);
      if (!business) throw new Error('Business not found');

      const currentEndDate = business.trial_end_date ? new Date(business.trial_end_date) : new Date();
      const newEndDate = new Date(currentEndDate.getTime() + days * 24 * 60 * 60 * 1000);

      const { error } = await supabase
        .from('businesses')
        .update({ 
          trial_end_date: newEndDate.toISOString(),
          subscription_status: 'trial'
        })
        .eq('id', businessId);

      if (error) throw new Error(error.message);
      await fetchBusinesses();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to extend trial');
    } finally {
      setActionLoading(null);
    }
  };

  const logout = () => {
    localStorage.removeItem(ADMIN_SESSION_KEY);
    navigate('/admin');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center">
        <div className="text-gray-400">Loading...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-950 text-white">
      <div className="mx-auto max-w-7xl px-4 py-8">
        <div className="mb-8 flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold">Super Admin Dashboard</h1>
            <p className="mt-2 text-gray-400">Manage all businesses</p>
          </div>
          <button
            onClick={logout}
            className="h-10 rounded-xl bg-gray-800 px-4 text-sm font-semibold text-white transition hover:bg-gray-700"
          >
            Logout
          </button>
        </div>

        {error ? (
          <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
            {error}
          </div>
        ) : null}

        {/* Intelligence Summary */}
        {intelligenceSummary && (
          <div className="mb-8 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-2xl border border-gray-800 bg-gray-900 p-4">
              <div className="text-sm font-semibold text-yellow-400 mb-2">Total Alerts Today</div>
              <div className="text-2xl font-bold text-white">{intelligenceSummary.totalAlertsToday}</div>
            </div>
            <div className="rounded-2xl border border-gray-800 bg-gray-900 p-4">
              <div className="text-sm font-semibold text-orange-400 mb-2">Most Suspicious Businesses</div>
              <div className="space-y-1">
                {intelligenceSummary.suspiciousBusinesses.length > 0 ? (
                  intelligenceSummary.suspiciousBusinesses.map((biz, idx) => (
                    <div key={idx} className="text-sm text-gray-300">
                      {biz.name}: {biz.alertCount} alerts
                    </div>
                  ))
                ) : (
                  <div className="text-sm text-gray-500">No suspicious activity</div>
                )}
              </div>
            </div>
            <div className="rounded-2xl border border-gray-800 bg-gray-900 p-4">
              <div className="text-sm font-semibold text-red-400 mb-2">Low Trust Staff</div>
              <div className="space-y-1">
                {intelligenceSummary.lowTrustStaff.length > 0 ? (
                  intelligenceSummary.lowTrustStaff.map((staff, idx) => (
                    <div key={idx} className="text-sm text-gray-300">
                      {staff.businessName} - {staff.staffName}: {staff.score}
                    </div>
                  ))
                ) : (
                  <div className="text-sm text-gray-500">No low trust staff</div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Revenue Summary */}
        {revenueSummary && (
          <div className="mb-8 rounded-2xl border border-gray-800 bg-gray-900 p-4">
            <div className="text-sm font-semibold text-green-400 mb-3">Revenue Summary</div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <div className="text-xs text-gray-400 mb-1">Businesses by Plan</div>
                <div className="space-y-1">
                  {Object.entries(revenueSummary.businessesByPlan).map(([plan, count]) => (
                    <div key={plan} className="flex justify-between text-sm">
                      <span className="text-gray-300 capitalize">{plan}:</span>
                      <span className="text-white font-semibold">{count}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-xs text-gray-400 mb-1">Total Monthly Revenue</div>
                <div className="text-2xl font-bold text-white">${revenueSummary.totalMonthlyRevenue.toLocaleString()}</div>
              </div>
            </div>
          </div>
        )}

        <div className="overflow-x-auto rounded-2xl border border-gray-800 bg-gray-900">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-800/80 text-xs uppercase text-gray-400">
              <tr>
                <th className="px-4 py-3">Business</th>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Owner Email</th>
                <th className="px-4 py-3">Staff</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Subscription</th>
                <th className="px-4 py-3">Trial Days</th>
                <th className="px-4 py-3">Last Active</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody>
              {businesses.map((business) => (
                <tr key={String(business.id)} className="border-t border-gray-800">
                  <td className="px-4 py-3 font-medium text-white">{business.name}</td>
                  <td className="px-4 py-3 text-gray-300 font-mono">{business.business_code || '—'}</td>
                  <td className="px-4 py-3 text-gray-300">{business.owner_email}</td>
                  <td className="px-4 py-3 text-gray-300">{business.staff_count || 0}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2 py-1 rounded-full text-xs font-semibold ${
                        business.active
                          ? 'bg-green-500/20 text-green-400'
                          : 'bg-red-500/20 text-red-400'
                      }`}
                    >
                      {business.active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-gray-300 capitalize">{business.subscription_status || '—'}</td>
                  <td className="px-4 py-3 text-gray-300">
                    {business.trial_end_date ? getDaysRemaining(business.trial_end_date) : 0}
                  </td>
                  <td className="px-4 py-3 text-gray-300">
                    {business.last_active ? new Date(business.last_active).toLocaleDateString() : 'Never'}
                  </td>
                  <td className="px-4 py-3 text-gray-300">
                    {business.created_at ? new Date(business.created_at).toLocaleDateString() : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2">
                      <button
                        onClick={() => toggleActive(business.id, business.active)}
                        disabled={actionLoading === business.id.toString()}
                        className="h-8 rounded-lg bg-gray-800 px-3 text-xs font-semibold text-white transition hover:bg-gray-700 disabled:opacity-60"
                      >
                        {business.active ? 'Deactivate' : 'Activate'}
                      </button>
                      <button
                        onClick={() => extendTrial(business.id)}
                        disabled={actionLoading === business.id.toString()}
                        className="h-8 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:opacity-60"
                      >
                        +30 Days
                      </button>
                      <button
                        onClick={() => deleteBusiness(business.id)}
                        disabled={actionLoading === business.id.toString()}
                        className="h-8 rounded-lg bg-red-600 px-3 text-xs font-semibold text-white transition hover:bg-red-500 disabled:opacity-60"
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
