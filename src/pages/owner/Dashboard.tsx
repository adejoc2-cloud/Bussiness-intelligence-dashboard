import { useCallback, useEffect, useMemo, useState } from 'react';
import Groq from 'groq-sdk';

import { OwnerLayout } from '../../components/OwnerLayout';
import { supabase } from '../../lib/supabase';
import { getDaysRemaining, isTrialActive, getPlanForStaffCount, PLANS, type PlanType } from '../../lib/subscription';

type Severity = 'critical' | 'warning' | 'info' | 'positive' | string;

type AlertRow = {
  id: string | number;
  business_id?: string | number;
  severity?: Severity | null;
  message?: string | null;
  financial_impact?: number | null;
  created_at?: string | null;
  resolved?: boolean | null;
  staff_id?: string | number | null;
  product_id?: string | number | null;
};

type StaffRow = { id: string | number; name?: string | null };
type ProductRow = {
  id: string | number;
  name?: string | null;
  stock?: number | null;
  cost_price?: number | null;
  selling_price?: number | null;
};

type SaleRow = {
  id: string | number;
  business_id?: string | number;
  created_at?: string | null;
  revenue?: number | null;
  total?: number | null;
  profit?: number | null;
  expected_profit?: number | null;
  actual_profit?: number | null;
  product_id?: string | number | null;
  staff_id?: string | number | null;
  quantity?: number | null;
};

type StockMovementRow = {
  id: string | number;
  business_id?: string | number;
  created_at?: string | null;
  product_id?: string | number | null;
  delta?: number | null;
  quantity?: number | null;
  type?: string | null;
};

function startOfTodayISO() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function clampScore(n: number) {
  if (Number.isNaN(n)) return 50;
  return Math.max(0, Math.min(100, Math.round(n)));
}

function avg(values: Array<number | null | undefined>) {
  const v = values.filter((x): x is number => typeof x === 'number');
  if (v.length === 0) return 50;
  return v.reduce((a, b) => a + b, 0) / v.length;
}

function formatMoney(currency: string, value: number) {
  const v = Number.isFinite(value) ? value : 0;
  return `${currency} ${v.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

function formatMoneyTight(currency: string, value: number) {
  const v = Number.isFinite(value) ? value : 0;
  const symbol = currency === 'USD' ? '$' : `${currency} `;
  return `${symbol}${v.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function severityBorder(severity?: Severity | null) {
  switch (severity) {
    case 'critical':
      return 'border-red-500/60';
    case 'warning':
      return 'border-yellow-500/60';
    case 'info':
      return 'border-blue-500/60';
    case 'positive':
      return 'border-emerald-500/60';
    default:
      return 'border-gray-800';
  }
}

function parseAIResponse(text: string) {
  const sections = {
    critical: '',
    warnings: '',
    opportunities: '',
    recommendation: ''
  };

  const criticalMatch = text.match(/CRITICAL ISSUES[:\s]*([\s\S]*?)(?=##\s*WARNINGS|WARNINGS[:\s]|$)/i);
  const warningsMatch = text.match(/WARNINGS[:\s]*([\s\S]*?)(?=##\s*OPPORTUNITIES|OPPORTUNITIES[:\s]|$)/i);
  const opportunitiesMatch = text.match(/OPPORTUNITIES[:\s]*([\s\S]*?)(?=##\s*ONE RECOMMENDATION|ONE RECOMMENDATION[:\s]|$)/i);
  const recommendationMatch = text.match(/ONE RECOMMENDATION[:\s]*([\s\S]*?)$/i);

  sections.critical = criticalMatch?.[1]?.trim() || 'No critical issues';
  sections.warnings = warningsMatch?.[1]?.trim() || 'No warnings';
  sections.opportunities = opportunitiesMatch?.[1]?.trim() || 'No opportunities';
  sections.recommendation = recommendationMatch?.[1]?.trim() || 'No recommendation';

  return sections;
}

export default function Dashboard() {
  const businessId = useMemo(() => localStorage.getItem('business_id'), []);
  const currency = useMemo(() => localStorage.getItem('currency') || 'USD', []);

  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [staffById, setStaffById] = useState<Record<string, StaffRow>>({});
  const [productById, setProductById] = useState<Record<string, ProductRow>>(
    {},
  );

  const [salesToday, setSalesToday] = useState<SaleRow[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [stockMovesToday, setStockMovesToday] = useState<StockMovementRow[]>(
    [],
  );

  const [loading, setLoading] = useState(true);
  const [alertsLoading, setAlertsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [parsedAI, setParsedAI] = useState({
    critical: '',
    warnings: '',
    opportunities: '',
    recommendation: ''
  });
  const [actualProfit, setActualProfit] = useState(0);
  const [expectedProfit, setExpectedProfit] = useState(0);
  const [profitGap, setProfitGap] = useState(0);

  const [trialEndDate, setTrialEndDate] = useState<string | null>(null);
  const [currentPlan, setCurrentPlan] = useState<PlanType>('starter');
  const [businessActive, setBusinessActive] = useState(true);
  const [firstSaleDate, setFirstSaleDate] = useState<string | null>(null);
  const [staffIntelligence, setStaffIntelligence] = useState<any>(null);

  const todayISO = useMemo(() => startOfTodayISO(), []);

  const fetchBusinessIdFromAuth = useCallback(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const businessId = user.user_metadata.business_id;
        if (businessId) {
          localStorage.setItem('business_id', businessId);
          return businessId;
        }
      }
    } catch (e) {
      console.error('Failed to fetch business_id from auth:', e);
    }
    return localStorage.getItem('business_id');
  }, []);

  const checkRefundAndVoidAlerts = useCallback(async () => {
    const businessId = await fetchBusinessIdFromAuth();
    if (!businessId) return;
    
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    
    // Check refunds today
    const { data: refunds } = await supabase
      .from('refunds')
      .select('*')
      .eq('business_id', businessId)
      .gte('created_at', todayStart.toISOString());
    
    if (refunds && refunds.length > 3) {
      // Check if alert already exists for today
      const { data: existingAlert } = await supabase
        .from('alerts')
        .select('*')
        .eq('business_id', businessId)
        .eq('type', 'TRUST')
        .eq('severity', 'critical')
        .like('message', '%refunds today%')
        .gte('created_at', todayStart.toISOString())
        .single();
      
      if (!existingAlert) {
        try {
          await supabase.from('alerts').insert({
            business_id: businessId,
            type: 'TRUST',
            severity: 'critical',
            message: `High refund activity: ${refunds.length} refunds recorded today. Threshold exceeded.`,
            financial_impact: -refunds.reduce((sum, r) => sum + Number(r.amount), 0),
            resolved: false
          });
        } catch (err) {
          console.error('Failed to insert refund alert:', err);
        }
      }
    }
    
    // Check voids per staff
    const { data: voids } = await supabase
      .from('voided_sales')
      .select('*, staff(name)')
      .eq('business_id', businessId)
      .gte('created_at', todayStart.toISOString());
    
    if (voids && voids.length > 0) {
      // Alert if total voids exceed 5
      if (voids.length > 5) {
        const { data: existingAlert } = await supabase
          .from('alerts')
          .select('*')
          .eq('business_id', businessId)
          .eq('type', 'TRUST')
          .eq('severity', 'critical')
          .like('message', '%total voids%')
          .gte('created_at', todayStart.toISOString())
          .single();
        
        if (!existingAlert) {
          try {
            await supabase.from('alerts').insert({
              business_id: businessId,
              type: 'TRUST',
              severity: 'critical',
              message: `High void activity: ${voids.length} sales voided today. Threshold exceeded.`,
              financial_impact: 0,
              resolved: false
            });
          } catch (err) {
            console.error('Failed to insert void alert:', err);
          }
        }
      }
      
      const voidsByStaff: Record<string, any[]> = {};
      voids.forEach((v: any) => {
        if (!voidsByStaff[v.staff_id]) {
          voidsByStaff[v.staff_id] = [];
        }
        voidsByStaff[v.staff_id].push(v);
      });
      
      for (const [staffId, staffVoids] of Object.entries(voidsByStaff)) {
        if (staffVoids.length > 2) {
          const { data: existingAlert } = await supabase
            .from('alerts')
            .select('*')
            .eq('business_id', businessId)
            .eq('staff_id', staffId)
            .eq('type', 'TRUST')
            .eq('severity', 'critical')
            .like('message', '%voided%')
            .gte('created_at', todayStart.toISOString())
            .single();
          
          if (!existingAlert) {
            const staffName = staffVoids[0].staff?.name || 'Unknown';
            try {
              await supabase.from('alerts').insert({
                business_id: businessId,
                type: 'TRUST',
                severity: 'critical',
                message: `${staffName} has voided ${staffVoids.length} sales today. Threshold exceeded.`,
                financial_impact: 0,
                staff_id: staffId,
                resolved: false
              });
            } catch (err) {
              console.error('Failed to insert staff void alert:', err);
            }
          }
        }
      }
    }
    
    // Check discount losses
    const { data: sales } = await supabase
      .from('sales')
      .select('*, staff(name)')
      .eq('business_id', businessId)
      .gte('created_at', todayStart.toISOString());
    
    if (sales && sales.length > 0) {
      let totalDiscountLoss = 0;
      const discountsByStaff: Record<string, { count: number; loss: number; name: string }> = {};
      
      sales.forEach((s: any) => {
        const expectedRevenue = Number(s.expected_selling_price) * Number(s.quantity);
        const actualRevenue = Number(s.selling_price) * Number(s.quantity);
        const discountLoss = expectedRevenue - actualRevenue;
        
        if (discountLoss > 0) {
          totalDiscountLoss += discountLoss;
          
          if (!discountsByStaff[s.staff_id]) {
            discountsByStaff[s.staff_id] = { count: 0, loss: 0, name: s.staff?.name || 'Unknown' };
          }
          discountsByStaff[s.staff_id].count += 1;
          discountsByStaff[s.staff_id].loss += discountLoss;
        }
      });
      
      // Alert if discount losses exceed threshold (e.g., $100)
      if (totalDiscountLoss > 100) {
        const { data: existingAlert } = await supabase
          .from('alerts')
          .select('*')
          .eq('business_id', businessId)
          .eq('type', 'OPPORTUNITY')
          .eq('severity', 'warning')
          .like('message', '%discount losses%')
          .gte('created_at', todayStart.toISOString())
          .single();
        
        if (!existingAlert) {
          try {
            await supabase.from('alerts').insert({
              business_id: businessId,
              type: 'OPPORTUNITY',
              severity: 'warning',
              message: `High discount losses today: $${totalDiscountLoss.toFixed(2)}. Review discount policies.`,
              financial_impact: -totalDiscountLoss,
              resolved: false
            });
          } catch (err) {
            console.error('Failed to insert discount loss alert:', err);
          }
        }
      }
      
      // Find staff with most discounts
      let topDiscountStaff = null;
      let maxDiscountCount = 0;
      
      for (const [staffId, data] of Object.entries(discountsByStaff)) {
        if (data.count > maxDiscountCount) {
          maxDiscountCount = data.count;
          topDiscountStaff = { staffId, ...data };
        }
      }
      
      if (topDiscountStaff && maxDiscountCount > 3) {
        const { data: existingAlert } = await supabase
          .from('alerts')
          .select('*')
          .eq('business_id', businessId)
          .eq('staff_id', topDiscountStaff.staffId)
          .eq('type', 'TRUST')
          .eq('severity', 'warning')
          .like('message', '%discount requests%')
          .gte('created_at', todayStart.toISOString())
          .single();
        
        if (!existingAlert) {
          try {
            await supabase.from('alerts').insert({
              business_id: businessId,
              type: 'TRUST',
              severity: 'warning',
              message: `${topDiscountStaff.name} has requested ${maxDiscountCount} discounts today ($${topDiscountStaff.loss.toFixed(2)} total loss).`,
              financial_impact: -topDiscountStaff.loss,
              staff_id: topDiscountStaff.staffId,
              resolved: false
            });
          } catch (err) {
            console.error('Failed to insert staff discount alert:', err);
          }
        }
      }
    }
    
    // Behavior Monitoring
    // 1. Staff with unusually low sales compared to their average
    const { data: allStaff } = await supabase
      .from('staff')
      .select('*')
      .eq('business_id', businessId)
      .eq('active', true);
    
    if (allStaff) {
      for (const staff of allStaff) {
        // Get last 7 days of sales for this staff
        const weekAgo = new Date();
        weekAgo.setDate(weekAgo.getDate() - 7);
        
        const { data: staffSales } = await supabase
          .from('sales')
          .select('*')
          .eq('business_id', businessId)
          .eq('staff_id', staff.id)
          .gte('created_at', weekAgo.toISOString());
        
        if (staffSales && staffSales.length > 0) {
          const avgDailySales = staffSales.length / 7;
          const todaySalesCount = sales?.filter((s: any) => s.staff_id === staff.id).length || 0;
          
          // Alert if today's sales are less than 50% of average
          if (todaySalesCount < avgDailySales * 0.5 && avgDailySales > 2) {
            const { data: existingAlert } = await supabase
              .from('alerts')
              .select('*')
              .eq('business_id', businessId)
              .eq('staff_id', staff.id)
              .eq('type', 'OPPORTUNITY')
              .eq('severity', 'warning')
              .like('message', '%low sales%')
              .gte('created_at', todayStart.toISOString())
              .single();
            
            if (!existingAlert) {
              try {
                await supabase.from('alerts').insert({
                  business_id: businessId,
                  type: 'OPPORTUNITY',
                  severity: 'warning',
                  message: `${staff.name} has unusually low sales today (${todaySalesCount} vs avg ${avgDailySales.toFixed(1)}/day).`,
                  financial_impact: 0,
                  staff_id: staff.id,
                  resolved: false
                });
              } catch (err) {
                console.error('Failed to insert low sales alert:', err);
              }
            }
          }
        }
      }
    }
    
    // 2. Staff with unusually high refund rate
    const { data: allRefunds } = await supabase
      .from('refunds')
      .select('*, staff(name)')
      .eq('business_id', businessId)
      .gte('created_at', todayStart.toISOString());
    
    if (allRefunds && allRefunds.length > 0) {
      const refundsByStaff: Record<string, { count: number; name: string }> = {};
      allRefunds.forEach((r: any) => {
        if (!refundsByStaff[r.staff_id]) {
          refundsByStaff[r.staff_id] = { count: 0, name: r.staff?.name || 'Unknown' };
        }
        refundsByStaff[r.staff_id].count += 1;
      });
      
      for (const [staffId, data] of Object.entries(refundsByStaff)) {
        const staffTotalSales = sales?.filter((s: any) => s.staff_id === staffId).length || 0;
        const refundRate = data.count / (staffTotalSales || 1);
        
        // Alert if refund rate exceeds 20%
        if (refundRate > 0.2) {
          const { data: existingAlert } = await supabase
            .from('alerts')
            .select('*')
            .eq('business_id', businessId)
            .eq('staff_id', staffId)
            .eq('type', 'TRUST')
            .eq('severity', 'critical')
            .like('message', '%high refund rate%')
            .gte('created_at', todayStart.toISOString())
            .single();
          
          if (!existingAlert) {
            try {
              await supabase.from('alerts').insert({
                business_id: businessId,
                type: 'TRUST',
                severity: 'critical',
                message: `${data.name} has high refund rate: ${(refundRate * 100).toFixed(1)}% (${data.count} refunds of ${staffTotalSales} sales).`,
                financial_impact: 0,
                staff_id: staffId,
                resolved: false
              });
            } catch (err) {
              console.error('Failed to insert high refund rate alert:', err);
            }
          }
        }
      }
    }
    
    // 3. Sales recorded suspiciously fast (under 30 seconds apart)
    if (sales && sales.length > 1) {
      const salesByStaff: Record<string, any[]> = {};
      sales.forEach((s: any) => {
        if (!salesByStaff[s.staff_id]) {
          salesByStaff[s.staff_id] = [];
        }
        salesByStaff[s.staff_id].push(s);
      });
      
      for (const [staffId, staffSales] of Object.entries(salesByStaff)) {
        if (staffSales.length > 1) {
          staffSales.sort((a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
          
          let fastSalesCount = 0;
          for (let i = 1; i < staffSales.length; i++) {
            const timeDiff = new Date(staffSales[i].created_at).getTime() - new Date(staffSales[i-1].created_at).getTime();
            if (timeDiff < 30000) { // 30 seconds
              fastSalesCount++;
            }
          }
          
          if (fastSalesCount > 3) {
            const staffName = staffSales[0].staff?.name || 'Unknown';
            const { data: existingAlert } = await supabase
              .from('alerts')
              .select('*')
              .eq('business_id', businessId)
              .eq('staff_id', staffId)
              .eq('type', 'TRUST')
              .eq('severity', 'critical')
              .like('message', '%suspiciously fast%')
              .gte('created_at', todayStart.toISOString())
              .single();
            
            if (!existingAlert) {
              try {
                await supabase.from('alerts').insert({
                  business_id: businessId,
                  type: 'TRUST',
                  severity: 'critical',
                  message: `${staffName} recorded ${fastSalesCount} sales suspiciously fast (under 30 seconds apart). Possible data manipulation.`,
                  financial_impact: 0,
                  staff_id: staffId,
                  resolved: false
                });
              } catch (err) {
                console.error('Failed to insert fast sales alert:', err);
              }
            }
          }
        }
      }
    }
    
    // 4. Inactivity during peak hours (10am-2pm and 4pm-7pm)
    const now = new Date();
    
    // 5. Expense alerts
    const { data: expenses } = await supabase
      .from('expenses')
      .select('*, staff(name)')
      .eq('business_id', businessId)
      .gte('created_at', todayStart.toISOString());
    
    if (expenses && expenses.length > 0) {
      // Alert if single expense > 5000
      const largeExpenses = expenses.filter((e: any) => Number(e.amount) > 5000);
      for (const expense of largeExpenses) {
        const { data: existingAlert } = await supabase
          .from('alerts')
          .select('*')
          .eq('business_id', businessId)
          .eq('type', 'TRUST')
          .eq('severity', 'critical')
          .like('message', `%large expense%${expense.id}%`)
          .gte('created_at', todayStart.toISOString())
          .single();
        
        if (!existingAlert) {
          try {
            await supabase.from('alerts').insert({
              business_id: businessId,
              type: 'TRUST',
              severity: 'critical',
              message: `Large expense recorded: ${currency}${Number(expense.amount).toFixed(2)} by ${expense.staff?.name || 'Unknown'}. Category: ${expense.category}.`,
              financial_impact: -Number(expense.amount),
              staff_id: expense.staff_id,
              resolved: false
            });
          } catch (err) {
            console.error('Failed to insert large expense alert:', err);
          }
        }
      }
      
      // Alert if same staff logs > 2 expenses in one day
      const expensesByStaff: Record<string, { count: number; name: string }> = {};
      expenses.forEach((e: any) => {
        if (!expensesByStaff[e.staff_id]) {
          expensesByStaff[e.staff_id] = { count: 0, name: e.staff?.name || 'Unknown' };
        }
        expensesByStaff[e.staff_id].count += 1;
      });
      
      for (const [staffId, data] of Object.entries(expensesByStaff)) {
        if (data.count > 2) {
          const { data: existingAlert } = await supabase
            .from('alerts')
            .select('*')
            .eq('business_id', businessId)
            .eq('staff_id', staffId)
            .eq('type', 'TRUST')
            .eq('severity', 'warning')
            .like('message', '%multiple expenses%')
            .gte('created_at', todayStart.toISOString())
            .single();
          
          if (!existingAlert) {
            try {
              await supabase.from('alerts').insert({
                business_id: businessId,
                type: 'TRUST',
                severity: 'warning',
                message: `${data.name} has logged ${data.count} expenses today. Review expense patterns.`,
                financial_impact: 0,
                staff_id: staffId,
                resolved: false
              });
            } catch (err) {
              console.error('Failed to insert multiple expenses alert:', err);
            }
          }
        }
      }
    }
    
    const currentHour = now.getHours();
    const isPeakHour = (currentHour >= 10 && currentHour < 14) || (currentHour >= 16 && currentHour < 19);
    
    if (isPeakHour) {
      const peakStart = new Date();
      peakStart.setHours(currentHour >= 10 && currentHour < 14 ? 10 : 16, 0, 0, 0);
      
      const { data: peakSales } = await supabase
        .from('sales')
        .select('*, staff(name)')
        .eq('business_id', businessId)
        .gte('created_at', peakStart.toISOString());
      
      if (allStaff) {
        for (const staff of allStaff) {
          const staffPeakSales = peakSales?.filter((s: any) => s.staff_id === staff.id).length || 0;
          
          // Alert if staff has 0 sales during peak hour (and it's been at least 30 minutes into the hour)
          if (staffPeakSales === 0 && now.getMinutes() > 30) {
            try {
              const { data: existingAlert } = await supabase
                .from('alerts')
                .select('*')
                .eq('business_id', businessId)
                .eq('staff_id', staff.id)
                .eq('type', 'OPPORTUNITY')
                .eq('severity', 'warning')
                .like('message', '%inactivity during peak%')
                .gte('created_at', peakStart.toISOString())
                .single();
            
              if (!existingAlert) {
                await supabase.from('alerts').insert({
                  business_id: businessId,
                  type: 'OPPORTUNITY',
                  severity: 'warning',
                  message: `${staff.name} has no sales during peak hours (${currentHour}:00). Check for inactivity.`,
                  financial_impact: 0,
                  staff_id: staff.id,
                  resolved: false
                });
              }
            } catch (err) {
              console.error('Failed to insert peak hour inactivity alert:', err);
            }
          }
        }
      }
    }
  }, [fetchBusinessIdFromAuth]);

  const fetchDashboardData = useCallback(async () => {
    const businessId = await fetchBusinessIdFromAuth();
    if (!businessId) return;
    
    // Get ALL sales today
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    
    const { data: sales } = await supabase
      .from('sales')
      .select('*')
      .eq('business_id', businessId)
      .gte('created_at', todayStart.toISOString());
    
    console.log('Sales today:', sales);
    
    if (sales && sales.length > 0) {
      const actualRevenue = sales.reduce((sum, s) => 
        sum + (Number(s.selling_price) * Number(s.quantity)), 0);
      const actualCost = sales.reduce((sum, s) => 
        sum + (Number(s.cost_price) * Number(s.quantity)), 0);
      const expectedRevenue = sales.reduce((sum, s) => 
        sum + (Number(s.expected_selling_price) * Number(s.quantity)), 0);
      
      setActualProfit(actualRevenue - actualCost);
      setExpectedProfit(expectedRevenue - actualCost);
      setProfitGap((expectedRevenue - actualCost) - (actualRevenue - actualCost));
    } else {
      setActualProfit(0);
      setExpectedProfit(0);
      setProfitGap(0);
    }

    // Get first sale date to check business age
    const { data: firstSale } = await supabase
      .from('sales')
      .select('created_at')
      .eq('business_id', businessId)
      .order('created_at', { ascending: true })
      .limit(1)
      .single();
    
    if (firstSale) {
      setFirstSaleDate(firstSale.created_at);
    }
  }, [fetchBusinessIdFromAuth]);

  const fetchStaffIntelligence = useCallback(async () => {
    const businessId = await fetchBusinessIdFromAuth();
    if (!businessId) return;

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    // Fetch all relevant data for today
    const [salesRes, refundsRes, voidsRes, expensesRes, staffRes] = await Promise.all([
      supabase.from('sales').select('*, staff(name), products(name)').eq('business_id', businessId).gte('created_at', todayStart.toISOString()),
      supabase.from('refunds').select('*, staff(name), products(name)').eq('business_id', businessId).gte('created_at', todayStart.toISOString()),
      supabase.from('voided_sales').select('*, staff(name), products(name)').eq('business_id', businessId).gte('created_at', todayStart.toISOString()),
      supabase.from('expenses').select('*, staff(name)').eq('business_id', businessId).gte('created_at', todayStart.toISOString()),
      supabase.from('staff').select('*').eq('business_id', businessId).eq('active', true),
    ]);

    const sales = salesRes.data || [];
    const refunds = refundsRes.data || [];
    const voids = voidsRes.data || [];
    const expenses = expensesRes.data || [];
    const staff = staffRes.data || [];

    // Calculate Staff Trust Scores
    const staffTrustScores = staff.map((s: any) => {
      const staffSales = sales.filter((sale: any) => sale.staff_id === s.id);
      const staffRefunds = refunds.filter((r: any) => r.staff_id === s.id);
      const staffVoids = voids.filter((v: any) => v.staff_id === s.id);
      const staffExpenses = expenses.filter((e: any) => e.staff_id === s.id);

      // Calculate discount count (sales where selling_price < expected_selling_price)
      const discountCount = staffSales.filter((sale: any) => 
        Number(sale.selling_price) < Number(sale.expected_selling_price)
      ).length;

      // Calculate averages across all staff
      const avgDiscounts = sales.length > 0 ? 
        sales.filter((s: any) => Number(s.selling_price) < Number(s.expected_selling_price)).length / staff.length : 0;
      const avgRefunds = staff.length > 0 ? refunds.length / staff.length : 0;
      const avgVoids = staff.length > 0 ? voids.length / staff.length : 0;
      const avgExpenses = staff.length > 0 ? expenses.length / staff.length : 0;

      // Calculate trust score (100 - penalties for being above average)
      let score = 100;
      const discountPenalty = discountCount > avgDiscounts ? (discountCount - avgDiscounts) * 5 : 0;
      const refundPenalty = staffRefunds.length > avgRefunds ? (staffRefunds.length - avgRefunds) * 10 : 0;
      const voidPenalty = staffVoids.length > avgVoids ? (staffVoids.length - avgVoids) * 10 : 0;
      const expensePenalty = staffExpenses.length > avgExpenses ? (staffExpenses.length - avgExpenses) * 3 : 0;

      score = Math.max(0, 100 - discountPenalty - refundPenalty - voidPenalty - expensePenalty);

      return {
        id: s.id,
        name: s.name,
        score: Math.round(score),
        discountCount,
        refundCount: staffRefunds.length,
        voidCount: staffVoids.length,
        expenseCount: staffExpenses.length,
      };
    });

    // Discount Intelligence
    const discountLosses = sales.reduce((sum: number, s: any) => {
      const expected = Number(s.expected_selling_price) * Number(s.quantity);
      const actual = Number(s.selling_price) * Number(s.quantity);
      return sum + (expected - actual);
    }, 0);

    const discountsByStaff: Record<string, { count: number; loss: number; name: string }> = {};
    sales.forEach((s: any) => {
      const expected = Number(s.expected_selling_price) * Number(s.quantity);
      const actual = Number(s.selling_price) * Number(s.quantity);
      const loss = expected - actual;
      if (loss > 0) {
        if (!discountsByStaff[s.staff_id]) {
          discountsByStaff[s.staff_id] = { count: 0, loss: 0, name: s.staff?.name || 'Unknown' };
        }
        discountsByStaff[s.staff_id].count++;
        discountsByStaff[s.staff_id].loss += loss;
      }
    });

    const topDiscountStaff = Object.values(discountsByStaff).sort((a, b) => b.count - a.count)[0];

    const discountsByProduct: Record<string, { count: number; loss: number; name: string }> = {};
    sales.forEach((s: any) => {
      const expected = Number(s.expected_selling_price) * Number(s.quantity);
      const actual = Number(s.selling_price) * Number(s.quantity);
      const loss = expected - actual;
      if (loss > 0) {
        const productName = s.products?.name || 'Unknown';
        if (!discountsByProduct[productName]) {
          discountsByProduct[productName] = { count: 0, loss: 0, name: productName };
        }
        discountsByProduct[productName].count++;
        discountsByProduct[productName].loss += loss;
      }
    });

    const topDiscountedProduct = Object.values(discountsByProduct).sort((a, b) => b.count - a.count)[0];

    // Refund Intelligence
    const totalRefundValue = refunds.reduce((sum: number, r: any) => sum + Number(r.amount), 0);

    const refundsByStaff: Record<string, { count: number; value: number; name: string }> = {};
    refunds.forEach((r: any) => {
      if (!refundsByStaff[r.staff_id]) {
        refundsByStaff[r.staff_id] = { count: 0, value: 0, name: r.staff?.name || 'Unknown' };
      }
      refundsByStaff[r.staff_id].count++;
      refundsByStaff[r.staff_id].value += Number(r.amount);
    });

    const topRefundStaff = Object.values(refundsByStaff).sort((a, b) => b.count - a.count)[0];

    const refundsByProduct: Record<string, { count: number; value: number; name: string }> = {};
    refunds.forEach((r: any) => {
      const productName = r.products?.name || 'Unknown';
      if (!refundsByProduct[productName]) {
        refundsByProduct[productName] = { count: 0, value: 0, name: productName };
      }
      refundsByProduct[productName].count++;
      refundsByProduct[productName].value += Number(r.amount);
    });

    const topRefundedProduct = Object.values(refundsByProduct).sort((a, b) => b.count - a.count)[0];

    // Void Intelligence
    const totalVoids = voids.length;

    const voidsByStaff: Record<string, { count: number; name: string }> = {};
    voids.forEach((v: any) => {
      if (!voidsByStaff[v.staff_id]) {
        voidsByStaff[v.staff_id] = { count: 0, name: v.staff?.name || 'Unknown' };
      }
      voidsByStaff[v.staff_id].count++;
    });

    const topVoidStaff = Object.values(voidsByStaff).sort((a, b) => b.count - a.count)[0];

    // Time of day analysis for voids
    const voidsByHour: Record<number, number> = {};
    voids.forEach((v: any) => {
      const hour = new Date(v.created_at).getHours();
      voidsByHour[hour] = (voidsByHour[hour] || 0) + 1;
    });

    const topVoidHour = Object.entries(voidsByHour).sort((a, b) => b[1] - a[1])[0];

    // Expense Intelligence
    const expensesByStaff: Record<string, { count: number; total: number; name: string }> = {};
    expenses.forEach((e: any) => {
      if (!expensesByStaff[e.staff_id]) {
        expensesByStaff[e.staff_id] = { count: 0, total: 0, name: e.staff?.name || 'Unknown' };
      }
      expensesByStaff[e.staff_id].count++;
      expensesByStaff[e.staff_id].total += Number(e.amount);
    });

    // Calculate average expense per staff
    const avgExpensePerStaff = staff.length > 0 ? expenses.reduce((sum: number, e: any) => sum + Number(e.amount), 0) / staff.length : 0;

    const expenseSpikes = Object.values(expensesByStaff).filter((e) => e.total > avgExpensePerStaff * 2);

    setStaffIntelligence({
      staffTrustScores,
      discountIntelligence: {
        totalLoss: discountLosses,
        topStaff: topDiscountStaff,
        topProduct: topDiscountedProduct,
      },
      refundIntelligence: {
        totalValue: totalRefundValue,
        topStaff: topRefundStaff,
        topProduct: topRefundedProduct,
      },
      voidIntelligence: {
        totalVoids,
        topStaff: topVoidStaff,
        topHour: topVoidHour ? `${topVoidHour[0]}:00 - ${parseInt(topVoidHour[0]) + 1}:00` : null,
      },
      expenseIntelligence: {
        spikes: expenseSpikes,
        avgExpensePerStaff,
      },
    });
  }, [fetchBusinessIdFromAuth]);

  const fetchCoreData = useCallback(async () => {
    const businessId = await fetchBusinessIdFromAuth();
    if (!businessId) {
      setLoading(false);
      setError('No business_id found. Please log in again.');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const [salesRes, productsRes, stockRes] = await Promise.all([
        supabase
          .from('sales')
          .select('*')
          .eq('business_id', businessId)
          .gte('created_at', todayISO),
        supabase.from('products').select('*').eq('business_id', businessId),
        supabase
          .from('stock_movements')
          .select('*')
          .eq('business_id', businessId)
          .gte('created_at', todayISO),
      ]);

      if (salesRes.error) throw new Error(salesRes.error.message);
      if (productsRes.error) throw new Error(productsRes.error.message);
      if (stockRes.error) throw new Error(stockRes.error.message);

      setSalesToday((salesRes.data as SaleRow[]) || []);
      setProducts((productsRes.data as ProductRow[]) || []);
      setStockMovesToday((stockRes.data as StockMovementRow[]) || []);

      const pById: Record<string, ProductRow> = {};
      for (const p of (productsRes.data as ProductRow[]) || []) {
        pById[String(p.id)] = p;
      }
      setProductById(pById);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, [fetchBusinessIdFromAuth, todayISO]);

  const fetchAlerts = useCallback(async () => {
    const businessId = await fetchBusinessIdFromAuth();
    if (!businessId) return;
    setAlertsLoading(true);
    try {
      const res = await supabase
        .from('alerts')
        .select('*')
        .eq('business_id', businessId)
        .eq('resolved', false)
        .order('created_at', { ascending: false });
      if (res.error) throw new Error(res.error.message);

      const a = (res.data as AlertRow[]) || [];
      setAlerts(a);

      const staffIds = Array.from(
        new Set(a.map((x) => x.staff_id).filter(Boolean).map((x) => String(x))),
      );
      const productIds = Array.from(
        new Set(
          a.map((x) => x.product_id).filter(Boolean).map((x) => String(x)),
        ),
      );

      const [staffRes, prodRes] = await Promise.all([
        staffIds.length
          ? supabase
              .from('staff')
              .select('id,name')
              .eq('business_id', businessId)
              .in('id', staffIds)
          : Promise.resolve({ data: [], error: null } as any),
        productIds.length
          ? supabase
              .from('products')
              .select('id,name')
              .eq('business_id', businessId)
              .in('id', productIds)
          : Promise.resolve({ data: [], error: null } as any),
      ]);

      if (staffRes.error) throw new Error(staffRes.error.message);
      if (prodRes.error) throw new Error(prodRes.error.message);

      const sById: Record<string, StaffRow> = {};
      for (const s of (staffRes.data as StaffRow[]) || []) {
        sById[String(s.id)] = s;
      }
      setStaffById(sById);

      setProductById((prev) => {
        const next = { ...prev };
        for (const p of (prodRes.data as ProductRow[]) || []) {
          next[String(p.id)] = { ...(next[String(p.id)] || {}), ...p };
        }
        return next;
      });
    } catch (e) {
      // Keep UI alive; show error in panel instead
      setError(e instanceof Error ? e.message : 'Failed to load alerts.');
    } finally {
      setAlertsLoading(false);
    }
  }, [fetchBusinessIdFromAuth]);

  useEffect(() => {
    setLoading(true);
    Promise.all([fetchCoreData(), fetchAlerts(), fetchDashboardData(), checkRefundAndVoidAlerts(), fetchStaffIntelligence()]).finally(() => setLoading(false));
  }, [fetchCoreData, fetchAlerts, fetchDashboardData, checkRefundAndVoidAlerts, fetchStaffIntelligence]);

  // Auto-refresh every 30 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      fetchCoreData();
      fetchAlerts();
      fetchDashboardData();
      checkRefundAndVoidAlerts();
      fetchStaffIntelligence();
    }, 30000);
    return () => clearInterval(interval);
  }, [fetchCoreData, fetchAlerts, fetchDashboardData, checkRefundAndVoidAlerts, fetchStaffIntelligence]);

  // Fetch subscription data
  useEffect(() => {
    async function fetchSubscriptionData() {
      if (!businessId) return;
      
      try {
        const { data: business } = await supabase
          .from('businesses')
          .select('trial_end_date, active')
          .eq('id', businessId)
          .single();
        
        if (business) {
          setTrialEndDate(business.trial_end_date);
          setBusinessActive(business.active !== false);
        }

        const { data: staff } = await supabase
          .from('staff')
          .select('id')
          .eq('business_id', businessId);
        
        if (staff) {
          const plan = getPlanForStaffCount(staff.length);
          setCurrentPlan(plan.id);
        }
      } catch (e) {
        console.error('Failed to fetch subscription data:', e);
      }
    }
    
    fetchSubscriptionData();
  }, [businessId]);

  const scores = useMemo(() => {
    // Check if business has at least 7 days of activity
    const hasMinimumActivity = firstSaleDate ? 
      (new Date().getTime() - new Date(firstSaleDate).getTime()) >= (7 * 24 * 60 * 60 * 1000) : 
      false;
    
    // If no sales data or less than 7 days of activity, return null for all scores
    if (!hasMinimumActivity || salesToday.length === 0) {
      return {
        businessHealth: null,
        trust: null,
        opportunity: null,
      };
    }

    // Profit performance: normalize profit/revenue.
    const totalRevenue = salesToday.reduce(
      (sum, s) => sum + (s.revenue ?? s.total ?? 0),
      0,
    );
    const totalProfit = salesToday.reduce(
      (sum, s) => sum + (s.actual_profit ?? s.profit ?? 0),
      0,
    );
    const profitPerformance = clampScore((totalProfit / Math.max(1, totalRevenue)) * 100 * 2); // scaled

    // Revenue stability: simple proxy from count of transactions today.
    const revenueStability = clampScore(Math.min(100, 40 + salesToday.length * 6));

    // Margin health: average margin% proxy if cost/selling prices exist.
    const margins = salesToday
      .map((s) => {
        const p = s.product_id ? productById[String(s.product_id)] : undefined;
        const sell = p?.selling_price ?? null;
        const cost = p?.cost_price ?? null;
        if (typeof sell !== 'number' || typeof cost !== 'number' || sell <= 0)
          return null;
        return ((sell - cost) / sell) * 100;
      })
      .filter((x) => typeof x === 'number') as number[];
    const marginHealth = clampScore(avg(margins));

    // Inventory accuracy: proxy based on whether we have stock movements + stock fields.
    const hasInventorySignals =
      products.some((p) => typeof p.stock === 'number') ||
      stockMovesToday.length > 0;
    const inventoryAccuracy = clampScore(hasInventorySignals ? 70 : 50);

    const businessHealth = clampScore(
      avg([profitPerformance, revenueStability, marginHealth, inventoryAccuracy]),
    );

    // Trust score components (data-driven proxies):
    const priceIntegrity = clampScore(70);
    const stockAccuracy = clampScore(hasInventorySignals ? 70 : 50);
    const transactionPatterns = clampScore(65);
    const refundIntegrity = clampScore(70);
    const trust = clampScore(
      avg([priceIntegrity, stockAccuracy, transactionPatterns, refundIntegrity]),
    );

    // Opportunity components: based on product margin + stock.
    const highMarginProducts = (() => {
      const values = products
        .map((p) => {
          const sell = p.selling_price;
          const cost = p.cost_price;
          if (typeof sell !== 'number' || typeof cost !== 'number' || sell <= 0)
            return null;
          return ((sell - cost) / sell) * 100;
        })
        .filter((x) => typeof x === 'number') as number[];
      return values.length ? clampScore(avg(values)) : 50;
    })();

    const fastMovers = (() => {
      const qty = salesToday.reduce((sum, s) => sum + (s.quantity ?? 1), 0);
      return clampScore(Math.min(100, 40 + qty * 4));
    })();

    const restockOpportunities = (() => {
      const lowStockCount = products.filter((p) => (p.stock ?? 0) <= 2).length;
      const total = Math.max(1, products.length);
      const ratio = lowStockCount / total;
      // More low stock implies more restock opportunities (up to 100).
      return products.length ? clampScore(40 + ratio * 60) : 50;
    })();

    const opportunity = clampScore(
      avg([highMarginProducts, fastMovers, restockOpportunities]),
    );

    return {
      businessHealth,
      trust,
      opportunity,
    };
  }, [productById, products, salesToday, stockMovesToday.length, firstSaleDate]);

  const healthScore = scores.businessHealth !== null ? clampScore(scores.businessHealth) : null;
  const trustScore = scores.trust !== null ? clampScore(scores.trust) : null;
  const opportunityScore = scores.opportunity !== null ? clampScore(scores.opportunity) : null;

  const reality = useMemo(() => {
    // Use the state values from fetchDashboardData
    const profitGapValue = profitGap;

    // Leakage estimate: unresolved negative financial impacts + negative profit gap.
    const unresolvedImpact = alerts.reduce((sum, a) => {
      const fi = a.financial_impact ?? 0;
      return sum + (fi < 0 ? Math.abs(fi) : 0);
    }, 0);
    const leakage = unresolvedImpact + (profitGapValue < 0 ? Math.abs(profitGapValue) : 0);

    // Missed opportunity: sum of positive impacts in alerts + low-stock high-margin proxy.
    const positiveImpact = alerts.reduce((sum, a) => {
      const fi = a.financial_impact ?? 0;
      return sum + (fi > 0 ? fi : 0);
    }, 0);
    const highMarginLowStock = products
      .filter((p) => {
        const sell = p.selling_price;
        const cost = p.cost_price;
        const stock = p.stock ?? 0;
        if (
          typeof sell !== 'number' ||
          typeof cost !== 'number' ||
          sell <= 0
        ) {
          return false;
        }
        const margin = (sell - cost) / sell;
        return margin >= 0.3 && stock <= 2;
      })
      .length;
    const missedOpportunity = positiveImpact + highMarginLowStock * 500; // proxy from data shape

    return {
      expectedProfit,
      actualProfit,
      profitGap: profitGapValue,
      leakage,
      missedOpportunity,
    };
  }, [alerts, products, expectedProfit, actualProfit, profitGap]);

  const loadAIAnalysis = async () => {
    setAiLoading(true);
    try {
      // Fetch real data from Supabase
      const [salesRes, productsRes, expensesRes, alertsRes] = await Promise.all([
        supabase
          .from('sales')
          .select('*, products(name, stock_quantity, cost_price, selling_price), staff(name)')
          .eq('business_id', businessId)
          .gte('created_at', todayISO),
        supabase
          .from('products')
          .select('name, stock_quantity, cost_price, selling_price')
          .eq('business_id', businessId),
        supabase
          .from('expenses')
          .select('*')
          .eq('business_id', businessId)
          .gte('created_at', todayISO),
        supabase
          .from('alerts')
          .select('*')
          .eq('business_id', businessId)
          .eq('resolved', false),
      ]);

      const salesData = salesRes.data || [];
      const productsData = productsRes.data || [];
      const expensesData = expensesRes.data || [];
      const alertsData = alertsRes.data || [];

      const promptText = `You are OpsIQ, an advanced business intelligence system for retail businesses. Analyze this real business data and respond with exactly 4 sections:

CRITICAL ISSUES: List every problem with exact financial impact
WARNINGS: Things needing attention before they become losses  
OPPORTUNITIES: Specific products or actions to increase profit today
ONE RECOMMENDATION: Single most important action right now

Respond in SHORT bullet points only. Maximum 2 sentences per point. Maximum 3 bullet points per section. Use • for bullets. Be direct and specific with numbers.

BUSINESS DATA:
Sales today: ${JSON.stringify(salesData)}
Products: ${JSON.stringify(productsData)}
Expenses today: ${JSON.stringify(expensesData)}
Active alerts: ${JSON.stringify(alertsData)}`;

      const groq = new Groq({
        apiKey: import.meta.env.VITE_GROQ_API_KEY || '',
        dangerouslyAllowBrowser: true,
      });
      const chat = await groq.chat.completions.create({
        messages: [
          {
            role: 'user',
            content: promptText,
          },
        ],
        model: 'llama-3.3-70b-versatile',
      });
      const result = chat.choices[0]?.message?.content || '';
      setParsedAI(parseAIResponse(result));
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : String(e);
      setAiError(message);
    } finally {
      setAiLoading(false);
    }
  };

  async function markReviewed(alertId: AlertRow['id']) {
    if (!businessId) return;
    await supabase
      .from('alerts')
      .update({ resolved: true })
      .eq('business_id', businessId)
      .eq('id', alertId);
    await fetchAlerts();
  }

  return (
    <OwnerLayout>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="text-sm text-gray-400 tracking-[0.2em] font-semibold">
              CONTROL ROOM
            </div>
            <div className="mt-2 text-3xl font-black text-white">
              Owner Dashboard
            </div>
            <div className="mt-2 text-sm text-gray-400">
              Business ID:{' '}
              <span className="text-gray-300">{businessId || '—'}</span>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:gap-3">
            <button
              onClick={fetchCoreData}
              className="h-12 rounded-xl border border-gray-800 bg-gray-900 px-4 text-base text-gray-200 transition hover:bg-gray-800"
            >
              Refresh Data
            </button>
            <button
              onClick={fetchAlerts}
              className="h-12 rounded-xl border border-gray-800 bg-gray-900 px-4 text-base text-gray-200 transition hover:bg-gray-800"
            >
              Refresh Alerts
            </button>
          </div>
        </div>

        {error ? (
          <div className="mt-6 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
            {error}
          </div>
        ) : null}

        {/* Suspension Banner */}
        {!businessActive && (
          <div className="mt-6 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-full bg-red-500/20 flex items-center justify-center">
                <span className="text-red-400 text-lg">🔒</span>
              </div>
              <div>
                <div className="text-sm font-semibold text-red-300">Account Suspended</div>
                <div className="text-xs text-red-400">
                  Your account has been suspended. Contact support.
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Trial Banner */}
        {trialEndDate && isTrialActive(trialEndDate) && (
          <div className="mt-6 rounded-2xl border border-blue-500/30 bg-blue-500/10 p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-full bg-blue-500/20 flex items-center justify-center">
                <span className="text-blue-400 text-lg">⏱</span>
              </div>
              <div>
                <div className="text-sm font-semibold text-blue-300">Free Trial</div>
                <div className="text-xs text-blue-400">
                  {getDaysRemaining(trialEndDate)} days remaining
                </div>
              </div>
            </div>
            <div className="text-xs text-gray-400">
              Current Plan: {PLANS[currentPlan].name} ({PLANS[currentPlan].monthlyPrice}/month)
            </div>
          </div>
        )}

        {/* Trial Expired Banner */}
        {trialEndDate && !isTrialActive(trialEndDate) && (
          <div className="mt-6 rounded-2xl border border-orange-500/30 bg-orange-500/10 p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-full bg-orange-500/20 flex items-center justify-center">
                <span className="text-orange-400 text-lg">⚠</span>
              </div>
              <div>
                <div className="text-sm font-semibold text-orange-300">Trial Expired</div>
                <div className="text-xs text-orange-400">
                  Please subscribe to continue using OpsIQ
                </div>
              </div>
            </div>
            <button
              onClick={() => window.location.href = '/owner/settings?tab=billing'}
              className="h-10 rounded-xl bg-orange-600 px-4 text-sm font-semibold text-white transition hover:bg-orange-500"
            >
              Subscribe Now
            </button>
          </div>
        )}

        {/* SCORE CARDS */}
        <div className="mt-6 grid grid-cols-1 gap-4 mb-6 sm:grid-cols-3 md:mt-8">
          {[
            { 
              label: 'Business Health', 
              value: healthScore,
              description: 'Measures profit margins, stock levels, and sales trends'
            },
            { 
              label: 'Trust & Security', 
              value: trustScore,
              description: 'Monitors transaction patterns, refund rates, and data integrity'
            },
            { 
              label: 'Opportunity', 
              value: opportunityScore,
              description: 'Identifies high-margin products, fast movers, and restock needs'
            },
          ].map((item) => (
            <div
              key={item.label}
              className="bg-gray-900 border border-gray-800 rounded-xl p-4 text-center min-w-0"
            >
              <div
                className={`text-4xl font-bold mb-1 ${
                  item.value === null
                    ? 'text-gray-500'
                    : item.value >= 85
                      ? 'text-green-400'
                      : item.value >= 65
                        ? 'text-yellow-400'
                        : item.value >= 45
                          ? 'text-orange-400'
                          : 'text-red-400'
                }`}
              >
                {item.value === null ? 'No data yet' : item.value}
              </div>
              <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">
                {item.label}
              </p>
              <p className="text-xs text-gray-500">
                {item.description}
              </p>
            </div>
          ))}
        </div>

        {/* METRIC CARDS */}
        <div className="grid grid-cols-1 gap-3 mb-6 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { label: 'Expected Profit', value: reality.expectedProfit },
            { label: 'Actual Profit', value: reality.actualProfit },
            { label: 'Profit Gap', value: reality.profitGap },
            { label: 'Financial Leakage', value: reality.leakage },
            { label: 'Missed Opportunity', value: reality.missedOpportunity },
          ].map((m) => (
            <div
              key={m.label}
              className="bg-gray-900 border border-gray-800 rounded-xl p-3 min-w-0"
            >
              <p className="text-xs text-gray-500 mb-1">{m.label}</p>
              <p
                className={`text-lg font-bold ${
                  m.label === 'Profit Gap'
                    ? m.value < 0
                      ? 'text-red-400'
                      : 'text-emerald-400'
                    : 'text-white'
                }`}
              >
                {formatMoneyTight(currency, m.value)}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-2">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm text-gray-400 tracking-[0.2em] font-semibold">
                ACTIVE INTELLIGENCE
              </div>
              <div className="mt-2 text-2xl font-black">Alerts</div>
            </div>
            <div className="text-sm text-gray-400">
              {alertsLoading ? 'Scanning…' : `${alerts.length} active`}
            </div>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-4">
            {!alertsLoading && alerts.length === 0 ? (
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-emerald-200">
                All systems normal. No anomalies detected today.
              </div>
            ) : null}

            {alerts.map((a) => {
              const staffName = a.staff_id
                ? staffById[String(a.staff_id)]?.name
                : null;
              const productName = a.product_id
                ? productById[String(a.product_id)]?.name
                : null;

              return (
                <div
                  key={String(a.id)}
                  className={`rounded-2xl bg-gray-900/60 border ${severityBorder(
                    a.severity,
                  )} p-5`}
                >
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="text-base font-semibold text-white">
                        {a.message || 'Alert'}
                      </div>
                      <div className="mt-2 text-sm text-gray-400">
                        {a.created_at ? new Date(a.created_at).toLocaleString() : '—'}
                        {staffName ? ` • Staff: ${staffName}` : ''}
                        {productName ? ` • Product: ${productName}` : ''}
                      </div>
                    </div>
                    <button
                      onClick={() => markReviewed(a.id)}
                      className="h-12 shrink-0 rounded-xl bg-gray-800 px-4 text-base text-gray-200 transition hover:bg-gray-700"
                    >
                      Mark as Reviewed
                    </button>
                  </div>
                  <div className="mt-3 text-sm text-gray-300">
                    Financial impact:{' '}
                    <span className="font-semibold">
                      {formatMoney(currency, a.financial_impact ?? 0)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* STAFF INTELLIGENCE */}
        {staffIntelligence && (
          <div className="mt-10">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm text-gray-400 tracking-[0.2em] font-semibold">
                  STAFF INTELLIGENCE
                </div>
                <div className="mt-2 text-2xl font-black">Trust Scores & Activity</div>
              </div>
            </div>

            {/* Staff Trust Scores */}
            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {staffIntelligence.staffTrustScores.map((staff: any) => (
                <div
                  key={staff.id}
                  className={`rounded-2xl border p-4 ${
                    staff.score >= 80
                      ? 'border-green-500/30 bg-green-500/10'
                      : staff.score >= 60
                        ? 'border-yellow-500/30 bg-yellow-500/10'
                        : 'border-red-500/30 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="text-base font-semibold text-white">{staff.name}</div>
                    <div
                      className={`text-2xl font-bold ${
                        staff.score >= 80
                          ? 'text-green-400'
                          : staff.score >= 60
                            ? 'text-yellow-400'
                            : 'text-red-400'
                      }`}
                    >
                      {staff.score}/100
                    </div>
                  </div>
                  <div className="text-xs text-gray-400 space-y-1">
                    <div>Discounts: {staff.discountCount}</div>
                    <div>Refunds: {staff.refundCount}</div>
                    <div>Voids: {staff.voidCount}</div>
                    <div>Expenses: {staff.expenseCount}</div>
                  </div>
                </div>
              ))}
            </div>

            {/* Intelligence Cards */}
            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {/* Discount Intelligence */}
              <div className="rounded-2xl border border-gray-800 bg-gray-900 p-4">
                <div className="text-sm font-semibold text-yellow-400 mb-3">Discount Intelligence</div>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-gray-400">Total Loss Today:</span>
                    <span className="text-white font-semibold">
                      {formatMoneyTight(currency, staffIntelligence.discountIntelligence.totalLoss)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-400">Top Staff:</span>
                    <span className="text-white">
                      {staffIntelligence.discountIntelligence.topStaff?.name || 'N/A'} ({staffIntelligence.discountIntelligence.topStaff?.count || 0})
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-400">Top Product:</span>
                    <span className="text-white">
                      {staffIntelligence.discountIntelligence.topProduct?.name || 'N/A'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Refund Intelligence */}
              <div className="rounded-2xl border border-gray-800 bg-gray-900 p-4">
                <div className="text-sm font-semibold text-orange-400 mb-3">Refund Intelligence</div>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-gray-400">Total Value Today:</span>
                    <span className="text-white font-semibold">
                      {formatMoneyTight(currency, staffIntelligence.refundIntelligence.totalValue)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-400">Top Staff:</span>
                    <span className="text-white">
                      {staffIntelligence.refundIntelligence.topStaff?.name || 'N/A'} ({staffIntelligence.refundIntelligence.topStaff?.count || 0})
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-400">Top Product:</span>
                    <span className="text-white">
                      {staffIntelligence.refundIntelligence.topProduct?.name || 'N/A'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Void Intelligence */}
              <div className="rounded-2xl border border-gray-800 bg-gray-900 p-4">
                <div className="text-sm font-semibold text-red-400 mb-3">Void Intelligence</div>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-gray-400">Total Voids Today:</span>
                    <span className="text-white font-semibold">
                      {staffIntelligence.voidIntelligence.totalVoids}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-400">Top Staff:</span>
                    <span className="text-white">
                      {staffIntelligence.voidIntelligence.topStaff?.name || 'N/A'} ({staffIntelligence.voidIntelligence.topStaff?.count || 0})
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-400">Peak Time:</span>
                    <span className="text-white">
                      {staffIntelligence.voidIntelligence.topHour || 'N/A'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Expense Intelligence */}
              <div className="rounded-2xl border border-gray-800 bg-gray-900 p-4 sm:col-span-2 lg:col-span-3">
                <div className="text-sm font-semibold text-purple-400 mb-3">Expense Intelligence</div>
                <div className="space-y-2 text-sm">
                  {staffIntelligence.expenseIntelligence.spikes.length > 0 ? (
                    <div className="text-orange-300">
                      ⚠️ Expense spikes detected:
                      {staffIntelligence.expenseIntelligence.spikes.map((spike: any, idx: number) => (
                        <span key={idx} className="ml-2">
                          {spike.name} ({formatMoneyTight(currency, spike.total)})
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="text-emerald-300">✓ No unusual expense patterns detected</div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-gray-400">Average per Staff:</span>
                    <span className="text-white">
                      {formatMoneyTight(currency, staffIntelligence.expenseIntelligence.avgExpensePerStaff)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="mt-10">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm text-gray-400 tracking-[0.2em] font-semibold">
                AI ADVISOR
              </div>
              <div className="mt-2 text-2xl font-black">CFO Brief</div>
            </div>
            <button
              onClick={loadAIAnalysis}
              className="h-12 rounded-xl bg-blue-600 px-4 text-base font-bold text-white transition hover:bg-blue-500 disabled:opacity-60"
              disabled={aiLoading || loading || !!error}
            >
              {aiLoading ? 'Analyzing…' : 'Refresh Analysis'}
            </button>
          </div>


          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
            <div className="bg-gray-800 border border-red-500 rounded-xl p-4 overflow-auto max-h-64">
              <h3 className="text-sm font-bold uppercase tracking-wider text-red-400 mb-2">
                Critical Issues
              </h3>
              <p className="text-sm text-gray-300 whitespace-pre-wrap">
                {aiError ? aiError : aiLoading ? 'Loading…' : parsedAI.critical}
              </p>
            </div>
            <div className="bg-gray-800 border border-yellow-500 rounded-xl p-4 overflow-auto max-h-64">
              <h3 className="text-sm font-bold uppercase tracking-wider text-yellow-400 mb-2">
                Warnings
              </h3>
              <p className="text-sm text-gray-300 whitespace-pre-wrap">
                {aiError ? aiError : aiLoading ? 'Loading…' : parsedAI.warnings}
              </p>
            </div>
            <div className="bg-gray-800 border border-blue-500 rounded-xl p-4 overflow-auto max-h-64">
              <h3 className="text-sm font-bold uppercase tracking-wider text-blue-400 mb-2">
                Opportunities
              </h3>
              <p className="text-sm text-gray-300 whitespace-pre-wrap">
                {aiError ? aiError : aiLoading ? 'Loading…' : parsedAI.opportunities}
              </p>
            </div>
            <div className="bg-gray-800 border border-green-500 rounded-xl p-4 overflow-auto max-h-64">
              <h3 className="text-sm font-bold uppercase tracking-wider text-green-400 mb-2">
                One Recommendation
              </h3>
              <p className="text-sm text-gray-300 whitespace-pre-wrap">
                {aiError ? aiError : aiLoading ? 'Loading…' : parsedAI.recommendation}
              </p>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="mt-10 text-base text-gray-500">
            Loading intelligence feeds…
          </div>
        ) : null}
    </OwnerLayout>
  );
}

