import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

const ADMIN_PASSWORD = import.meta.env.VITE_ADMIN_PASSWORD || 'opsiq_secure_admin_2024';
const ADMIN_SESSION_KEY = 'opsiq_admin_session';

export default function AdminLogin() {
  const navigate = useNavigate();

  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Check if already logged in
  if (localStorage.getItem(ADMIN_SESSION_KEY) === 'authenticated') {
    navigate('/admin/dashboard');
    return null;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    if (password === ADMIN_PASSWORD) {
      localStorage.setItem(ADMIN_SESSION_KEY, 'authenticated');
      navigate('/admin/dashboard');
    } else {
      setError('Invalid password');
    }

    setLoading(false);
  }

  return (
    <div className="min-h-screen bg-gray-950 flex items-center justify-center px-4 py-8">
      <div className="bg-gray-900 border border-gray-800 rounded-2xl p-6 md:p-10 w-full max-w-md">
        <div className="text-2xl md:text-3xl font-bold text-white">Super Admin</div>
        <div className="mt-2 text-base text-gray-400">
          Enter admin password to continue
        </div>

        {error ? (
          <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">
            {error}
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="mt-8 space-y-4">
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Admin password"
            className="h-12 w-full bg-gray-800 border border-gray-700 rounded-xl px-4 text-base text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
            required
          />

          <button
            type="submit"
            disabled={loading}
            className="h-12 w-full bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-base transition-all duration-200 px-6 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
}
