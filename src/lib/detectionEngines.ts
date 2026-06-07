import { supabase } from './supabase';

export type DetectionSaleContext = {
  businessId: string;
  saleId: string | number;
  staffId: string | number;
  productId: string | number;
  productName: string;
  quantity: number;
  sellingPrice: number;
  costPrice: number;
  expectedSellingPrice: number;
  stockBefore: number;
  stockAfter: number;
  saleCreatedAt: string;
};

type AlertInsert = {
  business_id: string;
  type: string;
  severity: 'critical' | 'warning' | 'info';
  message: string;
  financial_impact: number;
  staff_id?: string | number;
  product_id?: string | number;
  resolved: boolean;
};

async function insertAlert(row: AlertInsert) {
  await supabase.from('alerts').insert(row);
}

function saleRevenue(qty: number, price: number) {
  return qty * price;
}

function saleProfit(qty: number, sell: number, cost: number) {
  return qty * (sell - cost);
}

/** ENGINE 1 — Price integrity */
async function enginePriceIntegrity(ctx: DetectionSaleContext) {
  if (ctx.sellingPrice === ctx.expectedSellingPrice) return;
  const impact = Math.abs(ctx.sellingPrice - ctx.expectedSellingPrice) * ctx.quantity;
  await insertAlert({
    business_id: ctx.businessId,
    type: 'TRUST',
    severity: 'critical',
    message: `${ctx.productName}: selling price ${ctx.sellingPrice} differs from expected ${ctx.expectedSellingPrice}.`,
    financial_impact: impact,
    staff_id: ctx.staffId,
    product_id: ctx.productId,
    resolved: false,
  });
}

/** ENGINE 2 — Profit reality */
async function engineProfitReality(ctx: DetectionSaleContext) {
  const expectedProfit = saleProfit(ctx.quantity, ctx.expectedSellingPrice, ctx.costPrice);
  const actualProfit = saleProfit(ctx.quantity, ctx.sellingPrice, ctx.costPrice);
  if (expectedProfit === 0) return;
  const diffPct = Math.abs((actualProfit - expectedProfit) / expectedProfit) * 100;
  if (diffPct <= 15) return;
  await insertAlert({
    business_id: ctx.businessId,
    type: 'INTELLIGENCE',
    severity: 'warning',
    message: `${ctx.productName}: profit differs from expected by ${diffPct.toFixed(1)}%.`,
    financial_impact: Math.abs(actualProfit - expectedProfit),
    staff_id: ctx.staffId,
    product_id: ctx.productId,
    resolved: false,
  });
}

/** ENGINE 3 — Ghost transaction */
async function engineGhostTransaction(ctx: DetectionSaleContext) {
  const expectedAfter = ctx.stockBefore - ctx.quantity;
  if (ctx.stockAfter === expectedAfter) return;
  await insertAlert({
    business_id: ctx.businessId,
    type: 'TRUST',
    severity: 'critical',
    message: `Ghost transaction suspected for ${ctx.productName}: stock did not reduce as expected after sale.`,
    financial_impact: saleRevenue(ctx.quantity, ctx.sellingPrice),
    staff_id: ctx.staffId,
    product_id: ctx.productId,
    resolved: false,
  });
}

/** ENGINE 4 — Margin erosion */
async function engineMarginErosion(ctx: DetectionSaleContext) {
  const since = new Date();
  since.setDate(since.getDate() - 30);
  const { data } = await supabase
    .from('sales')
    .select('quantity, selling_price, cost_price')
    .eq('business_id', ctx.businessId)
    .gte('created_at', since.toISOString());

  const margins: number[] = [];
  for (const s of data ?? []) {
    const sell = Number(s.selling_price ?? 0);
    const cost = Number(s.cost_price ?? 0);
    if (sell > 0) margins.push(((sell - cost) / sell) * 100);
  }
  if (margins.length < 5) return;

  const avgMargin = margins.reduce((a, b) => a + b, 0) / margins.length;
  const currentMargin =
    ctx.sellingPrice > 0
      ? ((ctx.sellingPrice - ctx.costPrice) / ctx.sellingPrice) * 100
      : 0;
  if (avgMargin <= 0) return;
  const drop = ((avgMargin - currentMargin) / avgMargin) * 100;
  if (drop < 20) return;

  await insertAlert({
    business_id: ctx.businessId,
    type: 'INTELLIGENCE',
    severity: 'warning',
    message: `${ctx.productName}: margin dropped ${drop.toFixed(1)}% vs 30-day average.`,
    financial_impact: 0,
    product_id: ctx.productId,
    resolved: false,
  });
}

/** ENGINE 5 — Split transaction */
async function engineSplitTransaction(ctx: DetectionSaleContext) {
  const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data } = await supabase
    .from('sales')
    .select('id')
    .eq('business_id', ctx.businessId)
    .eq('staff_id', ctx.staffId)
    .eq('selling_price', ctx.sellingPrice)
    .gte('created_at', since);

  if ((data?.length ?? 0) < 4) return;

  await insertAlert({
    business_id: ctx.businessId,
    type: 'TRUST',
    severity: 'critical',
    message: `Split transaction pattern: ${data?.length} sales at same price by staff within 10 minutes.`,
    financial_impact: saleRevenue(ctx.quantity, ctx.sellingPrice) * (data?.length ?? 0),
    staff_id: ctx.staffId,
    resolved: false,
  });
}

/** ENGINE 6 — Behavioral baseline */
async function engineBehavioralBaseline(ctx: DetectionSaleContext) {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const weekStart = new Date();
  weekStart.setDate(weekStart.getDate() - 7);

  const { data } = await supabase
    .from('sales')
    .select('quantity, selling_price, created_at')
    .eq('business_id', ctx.businessId)
    .eq('staff_id', ctx.staffId)
    .gte('created_at', weekStart.toISOString());

  let todayTotal = 0;
  const dailyTotals = new Map<string, number>();

  for (const s of data ?? []) {
    const rev = Number(s.quantity ?? 1) * Number(s.selling_price ?? 0);
    const day = (s.created_at as string).slice(0, 10);
    dailyTotals.set(day, (dailyTotals.get(day) ?? 0) + rev);
    if (new Date(s.created_at as string) >= todayStart) todayTotal += rev;
  }

  const days = Array.from(dailyTotals.values());
  if (days.length < 2) return;
  const avg = days.reduce((a, b) => a + b, 0) / days.length;
  if (avg <= 0) return;
  if (todayTotal >= avg * 0.6) return;

  await insertAlert({
    business_id: ctx.businessId,
    type: 'INTELLIGENCE',
    severity: 'warning',
    message: `Staff sales today are below 60% of their 7-day daily average.`,
    financial_impact: avg - todayTotal,
    staff_id: ctx.staffId,
    resolved: false,
  });
}

/** ENGINE 7 — Velocity anomaly */
async function engineVelocityAnomaly(ctx: DetectionSaleContext) {
  const since = new Date(Date.now() - 3 * 60 * 1000).toISOString();
  const { data } = await supabase
    .from('sales')
    .select('id')
    .eq('business_id', ctx.businessId)
    .gte('created_at', since);

  if ((data?.length ?? 0) <= 8) return;

  await insertAlert({
    business_id: ctx.businessId,
    type: 'INTELLIGENCE',
    severity: 'warning',
    message: `Velocity anomaly: ${data?.length} sales in 3 minutes.`,
    financial_impact: 0,
    staff_id: ctx.staffId,
    resolved: false,
  });
}

/** ENGINE 8 — Product focus */
async function engineProductFocus(ctx: DetectionSaleContext) {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const { data } = await supabase
    .from('sales')
    .select('product_id, quantity, selling_price')
    .eq('business_id', ctx.businessId)
    .eq('staff_id', ctx.staffId)
    .gte('created_at', todayStart.toISOString());

  if (!data?.length) return;

  const byProduct = new Map<string, number>();
  let total = 0;
  for (const s of data) {
    const rev = Number(s.quantity ?? 1) * Number(s.selling_price ?? 0);
    const pid = String(s.product_id);
    byProduct.set(pid, (byProduct.get(pid) ?? 0) + rev);
    total += rev;
  }
  if (total <= 0) return;

  const top = Math.max(...byProduct.values());
  if (top / total <= 0.65) return;

  await insertAlert({
    business_id: ctx.businessId,
    type: 'INTELLIGENCE',
    severity: 'warning',
    message: `Product focus anomaly: one product exceeds 65% of staff sales today.`,
    financial_impact: 0,
    staff_id: ctx.staffId,
    product_id: ctx.productId,
    resolved: false,
  });
}

/** ENGINE 9 — Refund integrity */
async function engineRefundIntegrity(ctx: DetectionSaleContext) {
  if (ctx.quantity >= 0) return;

  const { data } = await supabase
    .from('sales')
    .select('id')
    .eq('business_id', ctx.businessId)
    .eq('product_id', ctx.productId)
    .eq('staff_id', ctx.staffId)
    .gt('quantity', 0)
    .limit(1);

  if (data?.length) return;

  await insertAlert({
    business_id: ctx.businessId,
    type: 'TRUST',
    severity: 'critical',
    message: `Refund integrity: negative sale for ${ctx.productName} with no matching original sale.`,
    financial_impact: Math.abs(saleRevenue(ctx.quantity, ctx.sellingPrice)),
    staff_id: ctx.staffId,
    product_id: ctx.productId,
    resolved: false,
  });
}

/** ENGINE 10 — Shift anomaly */
async function engineShiftAnomaly(ctx: DetectionSaleContext) {
  const since = new Date(Date.now() - 8 * 60 * 1000).toISOString();
  const { data } = await supabase
    .from('sales')
    .select('id')
    .eq('business_id', ctx.businessId)
    .eq('staff_id', ctx.staffId)
    .gte('created_at', since);

  if ((data?.length ?? 0) <= 10) return;

  await insertAlert({
    business_id: ctx.businessId,
    type: 'INTELLIGENCE',
    severity: 'warning',
    message: `Shift anomaly: ${data?.length} sales by staff in 8 minutes.`,
    financial_impact: 0,
    staff_id: ctx.staffId,
    resolved: false,
  });
}

/** ENGINE 11 — Stock reality */
async function engineStockReality(ctx: DetectionSaleContext) {
  const expected = ctx.stockBefore - ctx.quantity;
  if (expected <= 0 && ctx.stockAfter <= 0) return;
  const diff = Math.abs(ctx.stockAfter - expected);
  const pct = (diff / Math.max(1, expected)) * 100;
  if (pct <= 5) return;

  await insertAlert({
    business_id: ctx.businessId,
    type: 'TRUST',
    severity: 'critical',
    message: `Stock reality mismatch for ${ctx.productName}: expected ${expected}, actual ${ctx.stockAfter}.`,
    financial_impact: diff * ctx.costPrice,
    product_id: ctx.productId,
    resolved: false,
  });
}

/** ENGINE 12 — Phantom inventory */
async function enginePhantomInventory(ctx: DetectionSaleContext) {
  const { data: product } = await supabase
    .from('products')
    .select('stock_quantity')
    .eq('business_id', ctx.businessId)
    .eq('id', ctx.productId)
    .maybeSingle();

  const { data: movements } = await supabase
    .from('stock_movements')
    .select('quantity, movement_type, type')
    .eq('business_id', ctx.businessId)
    .eq('product_id', ctx.productId);

  let totalIn = 0;
  let totalOut = 0;
  for (const m of movements ?? []) {
    const qty = Math.abs(Number(m.quantity ?? 0));
    const mt = String(m.movement_type ?? m.type ?? '').toUpperCase();
    if (mt === 'IN') totalIn += qty;
    else if (mt === 'OUT') totalOut += qty;
  }

  const stock = Number(product?.stock_quantity ?? ctx.stockAfter);
  if (stock <= totalIn + totalOut) return;

  await insertAlert({
    business_id: ctx.businessId,
    type: 'TRUST',
    severity: 'critical',
    message: `Phantom inventory: ${ctx.productName} stock exceeds recorded IN movements.`,
    financial_impact: (stock - totalIn) * ctx.costPrice,
    product_id: ctx.productId,
    resolved: false,
  });
}

/** ENGINE 14 — Delivery discrepancy */
async function engineDeliveryDiscrepancy(ctx: DetectionSaleContext) {
  const since = new Date();
  since.setDate(since.getDate() - 1);
  const { data: ins } = await supabase
    .from('stock_movements')
    .select('quantity')
    .eq('business_id', ctx.businessId)
    .eq('product_id', ctx.productId)
    .eq('movement_type', 'IN')
    .gte('created_at', since.toISOString());

  const inQty = (ins ?? []).reduce((s, m) => s + Number(m.quantity ?? 0), 0);
  if (inQty <= 0) return;

  const actualIncrease = ctx.stockAfter - ctx.stockBefore + ctx.quantity;
  if (actualIncrease < 0) return;
  if (Math.abs(inQty - actualIncrease) <= 1) return;

  await insertAlert({
    business_id: ctx.businessId,
    type: 'TRUST',
    severity: 'critical',
    message: `Delivery discrepancy for ${ctx.productName}: IN ${inQty} vs stock increase ${actualIncrease}.`,
    financial_impact: Math.abs(inQty - actualIncrease) * ctx.costPrice,
    product_id: ctx.productId,
    resolved: false,
  });
}

/** ENGINE 15 — Weekly pattern */
async function engineWeeklyPattern(ctx: DetectionSaleContext) {
  const today = new Date();
  const todayDow = today.getDay();
  const todayStart = new Date(today);
  todayStart.setHours(0, 0, 0, 0);

  const fourWeeksAgo = new Date(today);
  fourWeeksAgo.setDate(fourWeeksAgo.getDate() - 28);

  const { data } = await supabase
    .from('sales')
    .select('quantity, selling_price, created_at')
    .eq('business_id', ctx.businessId)
    .gte('created_at', fourWeeksAgo.toISOString());

  const sameDayTotals: number[] = [];
  let todayRevenue = 0;

  for (const s of data ?? []) {
    const d = new Date(s.created_at as string);
    const rev = Number(s.quantity ?? 1) * Number(s.selling_price ?? 0);
    if (d >= todayStart) todayRevenue += rev;
    else if (d.getDay() === todayDow) sameDayTotals.push(rev);
  }

  if (sameDayTotals.length < 2) return;
  const avg = sameDayTotals.reduce((a, b) => a + b, 0) / sameDayTotals.length;
  if (avg <= 0) return;
  if (todayRevenue >= avg * 0.6) return;

  await insertAlert({
    business_id: ctx.businessId,
    type: 'INTELLIGENCE',
    severity: 'warning',
    message: `Weekly pattern: today's revenue below 60% of same weekday average (last 4 weeks).`,
    financial_impact: avg - todayRevenue,
    resolved: false,
  });
}

/** ENGINE 16 — Dead product */
async function engineDeadProduct(ctx: DetectionSaleContext) {
  const days: string[] = [];
  for (let i = 1; i <= 7; i++) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push(d.toISOString().slice(0, 10));
  }

  const since = new Date();
  since.setDate(since.getDate() - 7);
  const { data } = await supabase
    .from('sales')
    .select('created_at')
    .eq('business_id', ctx.businessId)
    .eq('product_id', ctx.productId)
    .gte('created_at', since.toISOString());

  const soldDays = new Set(
    (data ?? []).map((s) => (s.created_at as string).slice(0, 10)),
  );

  const soldAll7 = days.every((d) => soldDays.has(d));
  if (!soldAll7) return;

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const soldToday = (data ?? []).some(
    (s) => new Date(s.created_at as string) >= todayStart,
  );
  if (soldToday) return;

  await insertAlert({
    business_id: ctx.businessId,
    type: 'INTELLIGENCE',
    severity: 'warning',
    message: `Dead product signal: ${ctx.productName} sold daily for 7 days but zero sales today.`,
    financial_impact: 0,
    product_id: ctx.productId,
    resolved: false,
  });
}

/** ENGINE 17 — Correlation */
async function engineCorrelation(ctx: DetectionSaleContext) {
  const since = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const { data } = await supabase
    .from('alerts')
    .select('id, staff_id, product_id')
    .eq('business_id', ctx.businessId)
    .eq('resolved', false)
    .gte('created_at', since);

  const staffCount = (data ?? []).filter(
    (a) => a.staff_id && String(a.staff_id) === String(ctx.staffId),
  ).length;
  const productCount = (data ?? []).filter(
    (a) => a.product_id && String(a.product_id) === String(ctx.productId),
  ).length;

  if (staffCount < 3 && productCount < 3) return;

  await insertAlert({
    business_id: ctx.businessId,
    type: 'TRUST',
    severity: 'critical',
    message: `Correlation alert: 3+ unresolved alerts for same staff or product within 2 hours.`,
    financial_impact: 0,
    staff_id: ctx.staffId,
    product_id: ctx.productId,
    resolved: false,
  });
}

/** ENGINE 18 — Expense anomaly */
async function engineExpenseAnomaly(ctx: DetectionSaleContext) {
  const since = new Date();
  since.setDate(since.getDate() - 90);
  const { data } = await supabase
    .from('expenses')
    .select('amount, category')
    .eq('business_id', ctx.businessId)
    .eq('category', 'General')
    .gte('created_at', since.toISOString());

  const amounts = (data ?? []).map((e) => Number(e.amount ?? 0)).filter((a) => a > 0);
  if (amounts.length < 3) return;

  const avg = amounts.reduce((a, b) => a + b, 0) / amounts.length;
  const latest = await supabase
    .from('expenses')
    .select('amount')
    .eq('business_id', ctx.businessId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  const latestAmt = Number(latest.data?.amount ?? 0);
  if (avg <= 0 || latestAmt <= avg * 3) return;

  await insertAlert({
    business_id: ctx.businessId,
    type: 'INTELLIGENCE',
    severity: 'warning',
    message: `Expense anomaly: latest expense exceeds 300% of category average.`,
    financial_impact: latestAmt - avg,
    resolved: false,
  });
}

/** ENGINE 19 — Revenue integrity */
async function engineRevenueIntegrity(ctx: DetectionSaleContext) {
  const expected = saleRevenue(ctx.quantity, ctx.expectedSellingPrice);
  const actual = saleRevenue(ctx.quantity, ctx.sellingPrice);
  if (expected <= 0) return;
  const diffPct = (Math.abs(actual - expected) / expected) * 100;
  if (diffPct <= 5) return;

  await insertAlert({
    business_id: ctx.businessId,
    type: 'TRUST',
    severity: 'critical',
    message: `Revenue integrity: actual revenue differs from expected by ${diffPct.toFixed(1)}%.`,
    financial_impact: Math.abs(actual - expected),
    staff_id: ctx.staffId,
    product_id: ctx.productId,
    resolved: false,
  });
}

/** ENGINE 20 — Opportunity detector */
async function engineOpportunityDetector(ctx: DetectionSaleContext) {
  const { data: products } = await supabase
    .from('products')
    .select('id, name, selling_price, cost_price, stock_quantity')
    .eq('business_id', ctx.businessId);

  const opportunities = (products ?? [])
    .map((p) => {
      const sell = Number(p.selling_price ?? 0);
      const cost = Number(p.cost_price ?? 0);
      const stock = Number(p.stock_quantity ?? 0);
      const margin = sell > 0 ? (sell - cost) / sell : 0;
      return { id: p.id, name: p.name, margin, stock };
    })
    .filter((p) => p.margin >= 0.3 && p.stock > 0 && p.stock < 20)
    .sort((a, b) => b.margin - a.margin)
    .slice(0, 3);

  for (const p of opportunities) {
    await insertAlert({
      business_id: ctx.businessId,
      type: 'OPPORTUNITY',
      severity: 'info',
      message: `Opportunity: ${p.name} has high margin (${(p.margin * 100).toFixed(0)}%) and low stock (${p.stock} units).`,
      financial_impact: 0,
      product_id: p.id,
      resolved: false,
    });
  }
}

const ENGINES: Array<(ctx: DetectionSaleContext) => Promise<void>> = [
  enginePriceIntegrity,
  engineProfitReality,
  engineGhostTransaction,
  engineMarginErosion,
  engineSplitTransaction,
  engineBehavioralBaseline,
  engineVelocityAnomaly,
  engineProductFocus,
  engineRefundIntegrity,
  engineShiftAnomaly,
  engineStockReality,
  enginePhantomInventory,
  engineDeliveryDiscrepancy,
  engineWeeklyPattern,
  engineDeadProduct,
  engineCorrelation,
  engineExpenseAnomaly,
  engineRevenueIntegrity,
  engineOpportunityDetector,
];

/** Run all 20 detection engines silently after a sale */
export async function runAllDetectionEngines(ctx: DetectionSaleContext) {
  await Promise.allSettled(ENGINES.map((fn) => fn(ctx)));
}
