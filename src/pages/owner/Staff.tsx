import { useCallback, useEffect, useState } from 'react';

import { OwnerLayout } from '../../components/OwnerLayout';
import { supabase } from '../../lib/supabase';

const ROLES = ['Cashier', 'Supervisor', 'Manager'] as const;
type Role = (typeof ROLES)[number];

type StaffMember = {
  id: string | number;
  business_id?: string | number;
  name: string;
  role: string;
  pin?: string | null;
  active?: boolean | null;
  created_at?: string | null;
};

const inputClass =
  'h-12 w-full rounded-xl border border-gray-700 bg-gray-800 px-4 text-base text-white placeholder-gray-500 focus:border-blue-500 focus:outline-none';

const labelClass = 'mb-1 block text-sm text-gray-400';

export default function Staff() {
  const businessId = localStorage.getItem('business_id');

  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [role, setRole] = useState<Role>('Cashier');
  const [pin, setPin] = useState('');

  const fetchStaff = useCallback(async () => {
    if (!businessId) {
      setError('No business_id found. Please log in first.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    const { data, error: fetchError } = await supabase
      .from('staff')
      .select('id, name, role, active, created_at')
      .eq('business_id', businessId)
      .order('created_at', { ascending: false });

    if (fetchError) {
      setError(fetchError.message);
      setStaffList([]);
    } else {
      setStaffList((data as StaffMember[]) || []);
    }

    setLoading(false);
  }, [businessId]);

  useEffect(() => {
    fetchStaff();
  }, [fetchStaff]);

  async function handleAddStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!businessId) return;

    if (!name.trim()) {
      setError('Name is required.');
      return;
    }

    const pinValue = pin.replace(/\D/g, '');
    if (pinValue.length !== 4) {
      setError('PIN must be exactly 4 digits.');
      return;
    }

    setSubmitting(true);
    setError(null);

    const { error: insertError } = await supabase.from('staff').insert({
      business_id: businessId,
      name: name.trim(),
      role,
      pin: pinValue,
      active: true,
    });

    setSubmitting(false);

    if (insertError) {
      setError(insertError.message);
      return;
    }

    setName('');
    setRole('Cashier');
    setPin('');
    await fetchStaff();
  }

  async function toggleActive(member: StaffMember) {
    if (!businessId) return;

    const nextActive = !member.active;

    const { error: updateError } = await supabase
      .from('staff')
      .update({ active: nextActive })
      .eq('business_id', businessId)
      .eq('id', member.id);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    await fetchStaff();
  }

  async function deleteStaff(id: string | number) {
    if (!businessId) return;
    if (!window.confirm('Delete this staff member?')) return;

    const { error: deleteError } = await supabase
      .from('staff')
      .delete()
      .eq('business_id', businessId)
      .eq('id', id);

    if (deleteError) {
      setError(deleteError.message);
      return;
    }

    await fetchStaff();
  }

  return (
    <OwnerLayout>
      <div className="mb-6">
        <p className="text-sm font-semibold tracking-[0.2em] text-gray-400">
          TEAM
        </p>
        <h1 className="mt-2 text-2xl font-black text-white md:text-3xl">
          Staff
        </h1>
      </div>

      {error ? (
        <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-base text-red-200">
          {error}
        </div>
      ) : null}

      <section className="mb-8 rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
        <h2 className="mb-4 text-lg font-bold text-white">Add Staff</h2>
        <form
          onSubmit={handleAddStaff}
          className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4"
        >
          <div className="md:col-span-2 lg:col-span-1">
            <label className={labelClass}>Name *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={inputClass}
              placeholder="Staff name"
            />
          </div>
          <div>
            <label className={labelClass}>Role</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
              className={inputClass}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>4 digit PIN *</label>
            <input
              type="password"
              inputMode="numeric"
              required
              maxLength={4}
              value={pin}
              onChange={(e) =>
                setPin(e.target.value.replace(/\D/g, '').slice(0, 4))
              }
              className={inputClass}
              placeholder="0000"
            />
          </div>
          <div className="flex items-end md:col-span-2 lg:col-span-4">
            <button
              type="submit"
              disabled={submitting}
              className="h-12 w-full rounded-xl bg-blue-600 text-base font-bold text-white transition hover:bg-blue-500 disabled:opacity-60 md:w-auto md:px-8"
            >
              {submitting ? 'Adding…' : 'Add Staff'}
            </button>
          </div>
        </form>
      </section>

      <section className="rounded-2xl border border-gray-800 bg-gray-900 p-4 md:p-6">
        <h2 className="mb-4 text-lg font-bold text-white">Staff List</h2>

        {loading ? (
          <p className="text-base text-gray-400">Loading staff…</p>
        ) : staffList.length === 0 ? (
          <p className="text-base text-gray-400">No staff added yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-gray-800">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-gray-800/80 text-xs uppercase text-gray-400">
                <tr>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody>
                {staffList.map((member) => {
                  const isActive = member.active !== false;
                  return (
                    <tr
                      key={String(member.id)}
                      className="border-t border-gray-800"
                    >
                      <td className="px-4 py-3 font-medium text-white">
                        {member.name}
                      </td>
                      <td className="px-4 py-3 text-gray-300">
                        {member.role}
                      </td>
                      <td className="px-4 py-3">
                        {isActive ? (
                          <span className="font-semibold text-green-400">
                            Active
                          </span>
                        ) : (
                          <span className="font-semibold text-red-400">
                            Inactive
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-gray-300">
                        {member.created_at
                          ? new Date(member.created_at).toLocaleDateString()
                          : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <button
                            type="button"
                            onClick={() => toggleActive(member)}
                            className="h-10 rounded-lg bg-gray-700 px-3 text-sm font-semibold text-white hover:bg-gray-600"
                          >
                            {isActive ? 'Deactivate' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteStaff(member.id)}
                            className="h-10 rounded-lg bg-red-600/80 px-3 text-sm font-semibold text-white hover:bg-red-600"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </OwnerLayout>
  );
}
