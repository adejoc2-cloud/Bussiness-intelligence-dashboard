import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { supabase } from '../../lib/supabase';

export type StaffSession = {
  id: string | number;
  name: string;
  role: string;
  business_id: string | number;
};

function saveStaffSession(session: StaffSession) {
  localStorage.setItem('staffSession', JSON.stringify(session));
}

export default function StaffLogin() {
  const navigate = useNavigate();

  const [staffName, setStaffName] = useState('');
  const [businessCode, setBusinessCode] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const pinSlots = Array.from({ length: 4 }, (_, i) =>
    i < pin.length ? '●' : '○',
  );

  function appendPin(digit: string) {
    if (pin.length >= 4) return;
    setPin((p) => p + digit);
    setError(null);
  }

  function deletePin() {
    setPin((p) => p.slice(0, -1));
    setError(null);
  }

  async function handleLogin() {
    if (!staffName.trim()) {
      setError('Please enter your name.');
      return;
    }
    if (!businessCode.trim()) {
      setError('Please enter the business code.');
      return;
    }
    if (pin.length !== 4) {
      setError('Please enter your 4 digit PIN.');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      // First, find the business by business_code
      const { data: business, error: businessError } = await supabase
        .from('businesses')
        .select('id')
        .eq('business_code', businessCode.trim().toUpperCase())
        .single();

      if (businessError || !business) {
        setError('Invalid business code. Please check with your manager.');
        setSubmitting(false);
        return;
      }

      // Then find staff by name and PIN in that business
      const { data: staff, error: staffError } = await supabase
        .from('staff')
        .select('*')
        .eq('business_id', business.id)
        .eq('name', staffName.trim())
        .eq('pin', pin)
        .eq('active', true)
        .single();

      if (staffError || !staff) {
        setError('Invalid name or PIN. Please try again.');
        setSubmitting(false);
        return;
      }

      const session: StaffSession = {
        id: staff.id,
        name: staff.name,
        role: staff.role,
        business_id: staff.business_id,
      };

      saveStaffSession(session);
      localStorage.setItem('business_id', staff.business_id.toString());
      navigate('/staff/sales');
    } catch (e) {
      setError('Login failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-gray-950 text-white">
      <div className="mx-auto flex min-h-screen w-full max-w-md flex-col px-4 py-8">
        <h1 className="text-center text-3xl font-bold text-white">Staff Login</h1>

        <div className="mt-8 flex flex-1 flex-col">
          <div className="mb-6">
            <label className="mb-2 block text-base text-gray-400">
              Step 1 — Enter Business Code
            </label>
            <input
              type="text"
              value={businessCode}
              onChange={(e) => {
                setBusinessCode(e.target.value.toUpperCase());
                setError(null);
              }}
              placeholder="Enter 6-digit code"
              maxLength={6}
              className="h-14 w-full rounded-xl border border-gray-700 bg-gray-800 px-4 text-base text-white uppercase focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="mb-6">
            <label className="mb-2 block text-base text-gray-400">
              Step 2 — Enter Your Name
            </label>
            <input
              type="text"
              value={staffName}
              onChange={(e) => {
                setStaffName(e.target.value);
                setError(null);
              }}
              placeholder="Enter your full name"
              className="h-14 w-full rounded-xl border border-gray-700 bg-gray-800 px-4 text-base text-white focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="mb-6">
            <label className="mb-3 block text-base text-gray-400">
              Step 3 — Enter PIN
            </label>
            <div
              className="mb-6 flex justify-center gap-3 text-3xl tracking-[0.5em] text-white"
              aria-label="PIN entry"
            >
              {pinSlots.map((char, i) => (
                <span
                  key={i}
                  className={`w-6 text-center ${char === '○' ? 'text-gray-600' : ''}`}
                >
                  {char}
                </span>
              ))}
            </div>

            <div className="mx-auto grid max-w-[280px] grid-cols-3 gap-3">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => appendPin(d)}
                  className="flex min-h-[64px] min-w-[64px] items-center justify-center rounded-2xl bg-gray-800 text-2xl font-bold text-white transition active:bg-gray-700 hover:bg-gray-700"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={deletePin}
                className="flex min-h-[64px] min-w-[64px] items-center justify-center rounded-2xl bg-gray-700 text-lg font-semibold text-white transition active:bg-gray-600 hover:bg-gray-600"
              >
                Del
              </button>
              <button
                type="button"
                onClick={() => appendPin('0')}
                className="flex min-h-[64px] min-w-[64px] items-center justify-center rounded-2xl bg-gray-800 text-2xl font-bold text-white transition active:bg-gray-700 hover:bg-gray-700"
              >
                0
              </button>
              <div className="min-h-[64px]" />
            </div>
          </div>

          {error ? (
            <p className="mb-4 text-center text-base text-red-400">{error}</p>
          ) : null}

          <button
            type="button"
            onClick={handleLogin}
            disabled={submitting}
            className="mb-6 h-14 w-full rounded-xl bg-blue-600 text-lg font-bold text-white transition hover:bg-blue-500 disabled:opacity-60"
          >
            {submitting ? 'Signing in…' : 'Sign In'}
          </button>

          <Link
            to="/"
            className="flex h-12 items-center justify-center text-base text-blue-400 hover:text-blue-300"
          >
            Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}
