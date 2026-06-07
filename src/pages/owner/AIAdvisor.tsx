import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import Groq from 'groq-sdk';

import { OwnerLayout } from '../../components/OwnerLayout';
import { supabase } from '../../lib/supabase';

function startOfTodayISO() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function parseAIResponse(text: string) {
  const sections = {
    critical: '',
    warnings: '',
    opportunities: '',
    recommendation: ''
  };

  const criticalMatch = text.match(/CRITICAL[:\s]*([\s\S]*?)(?=WARNING[:\s]|$)/i);
  const warningsMatch = text.match(/WARNING[:\s]*([\s\S]*?)(?=OPPORTUNITY[:\s]|$)/i);
  const opportunitiesMatch = text.match(/OPPORTUNITY[:\s]*([\s\S]*?)(?=RECOMMENDATION[:\s]|$)/i);
  const recommendationMatch = text.match(/RECOMMENDATION[:\s]*([\s\S]*?)$/i);

  sections.critical = criticalMatch?.[1]?.trim() || 'No critical issues';
  sections.warnings = warningsMatch?.[1]?.trim() || 'No warnings';
  sections.opportunities = opportunitiesMatch?.[1]?.trim() || 'No opportunities';
  sections.recommendation = recommendationMatch?.[1]?.trim() || 'No recommendation';

  return sections;
}

export default function AIAdvisor() {
  const businessId = localStorage.getItem('business_id');
  const todayISO = useMemo(() => startOfTodayISO(), []);

  const [loading, setLoading] = useState(true);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiResult, setAiResult] = useState('');
  const [parsedAI, setParsedAI] = useState({
    critical: '',
    warnings: '',
    opportunities: '',
    recommendation: ''
  });

  const fetchOperationalData = useCallback(async () => {
    if (!businessId) {
      setAiError('No business_id found. Please log in first.');
      setLoading(false);
      return null;
    }

    const [salesRes, productsRes] = await Promise.all([
      supabase
        .from('sales')
        .select('id, created_at, quantity, selling_price')
        .eq('business_id', businessId)
        .gte('created_at', todayISO),
      supabase
        .from('products')
        .select('id, name, stock_quantity, cost_price, selling_price')
        .eq('business_id', businessId),
    ]);

    if (salesRes.error) throw new Error(salesRes.error.message);
    if (productsRes.error) throw new Error(productsRes.error.message);

    return true;
  }, [businessId, todayISO]);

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

      const promptText = `You are a CFO analyzing this retail business. Respond with exactly 4 sections using this format:

CRITICAL: [max 3 sentences, real data only]
WARNING: [max 3 sentences, real data only]
OPPORTUNITY: [max 3 sentences, real data only]
RECOMMENDATION: [max 3 sentences, real data only]

Rules:
- No markdown symbols (no ##, no bullet dots)
- Use real sales numbers, real product names, real staff names from the data
- Maximum 3 sentences per section
- Sound like a real CFO talking directly to the owner
- Be specific with actual data points
- If no data exists, say "No data available"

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
      setAiResult(result);
      setParsedAI(parseAIResponse(result));
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : String(e);
      setAiError(message);
    } finally {
      setAiLoading(false);
    }
  };

  const loadPage = useCallback(async () => {
    setLoading(true);
    setAiError('');
    try {
      const ok = await fetchOperationalData();
      if (!ok) return;
      setLoading(false);
      await loadAIAnalysis();
    } catch (e) {
      setAiError(e instanceof Error ? e.message : 'Failed to load data.');
      setLoading(false);
    }
  }, [fetchOperationalData]);

  useEffect(() => {
    loadPage();
  }, [loadPage]);

  async function handleRefreshFull() {
    setLoading(true);
    setAiError('');
    try {
      const ok = await fetchOperationalData();
      if (ok) {
        setLoading(false);
        await loadAIAnalysis();
      }
    } catch (e) {
      setAiError(e instanceof Error ? e.message : 'Failed to load data.');
      setLoading(false);
    }
  }

  const showSpinner = loading || aiLoading;

  return (
    <OwnerLayout>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-sm font-semibold tracking-[0.2em] text-gray-400">
            INTELLIGENCE
          </p>
          <h1 className="mt-2 text-2xl font-black text-white md:text-3xl">
            AI Advisor
          </h1>
          <p className="mt-1 text-base text-gray-400">CFO Brief</p>
        </div>
        <button
          type="button"
          onClick={handleRefreshFull}
          disabled={showSpinner}
          className="flex h-12 items-center justify-center gap-2 rounded-xl border border-gray-700 bg-gray-800 px-5 text-base font-semibold text-white transition hover:bg-gray-700 disabled:opacity-60"
        >
          <RefreshCw className={`h-5 w-5 ${aiLoading ? 'animate-spin' : ''}`} />
          Refresh analysis
        </button>
      </div>


      {showSpinner ? (
        <div className="flex flex-col items-center justify-center gap-4 py-20">
          <Loader2 className="h-12 w-12 animate-spin text-blue-400" />
          <p className="text-base text-gray-400">
            {loading ? 'Loading operational data…' : 'Analyzing…'}
          </p>
        </div>
      ) : aiResult ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
          <div className="bg-gray-800 border border-red-500 rounded-xl p-4 overflow-auto max-h-64">
            <h3 className="text-sm font-bold uppercase tracking-wider text-red-400 mb-2">
              Critical Issues
            </h3>
            <p className="text-sm text-gray-300 whitespace-pre-wrap">
              {aiError ? aiError : parsedAI.critical}
            </p>
          </div>
          <div className="bg-gray-800 border border-yellow-500 rounded-xl p-4 overflow-auto max-h-64">
            <h3 className="text-sm font-bold uppercase tracking-wider text-yellow-400 mb-2">
              Warnings
            </h3>
            <p className="text-sm text-gray-300 whitespace-pre-wrap">
              {aiError ? aiError : parsedAI.warnings}
            </p>
          </div>
          <div className="bg-gray-800 border border-blue-500 rounded-xl p-4 overflow-auto max-h-64">
            <h3 className="text-sm font-bold uppercase tracking-wider text-blue-400 mb-2">
              Opportunities
            </h3>
            <p className="text-sm text-gray-300 whitespace-pre-wrap">
              {aiError ? aiError : parsedAI.opportunities}
            </p>
          </div>
          <div className="bg-gray-800 border border-green-500 rounded-xl p-4 overflow-auto max-h-64">
            <h3 className="text-sm font-bold uppercase tracking-wider text-green-400 mb-2">
              One Recommendation
            </h3>
            <p className="text-sm text-gray-300 whitespace-pre-wrap">
              {aiError ? aiError : parsedAI.recommendation}
            </p>
          </div>
        </div>
      ) : null}
    </OwnerLayout>
  );
}
