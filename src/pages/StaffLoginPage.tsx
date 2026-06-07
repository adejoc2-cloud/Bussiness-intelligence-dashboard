import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';

export function StaffLoginPage() {
  const navigate = useNavigate();
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pin.trim()) {
      setError('Please enter your PIN');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const { data, error } = await supabase
        .from('staff')
        .select('id, name, role, business_id')
        .eq('pin', pin.trim())
        .eq('active', true)
        .single();

      if (error || !data) {
        setError('Invalid PIN');
        return;
      }

      // Save session to localStorage
      localStorage.setItem('staffSession', JSON.stringify({
        id: data.id,
        name: data.name,
        role: data.role,
        business_id: data.business_id
      }));

      // Navigate to sales page
      navigate('/staff/sales');
    } catch (err) {
      setError('Invalid PIN');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-gray-950 text-white">
      <div className="mx-auto flex min-h-screen w-full max-w-lg flex-col justify-center px-4 py-8">
        <h1 className="text-2xl md:text-3xl font-black text-white mb-2 text-center">
          Staff Login
        </h1>
        <p className="text-base text-gray-400 text-center mb-8">
          Sign in to record sales
        </p>

        {error && (
          <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-base text-red-200 text-center">
            {error}
          </div>
        )}

        <form onSubmit={handleLogin} className="flex w-full flex-col gap-4">
          <label className="text-base text-gray-400">PIN</label>
          <input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="Enter PIN"
            className="h-12 w-full rounded-xl border border-gray-700 bg-gray-800 px-4 text-base text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="h-12 w-full rounded-xl bg-blue-600 text-base font-bold text-white transition hover:bg-blue-500 disabled:opacity-60"
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
