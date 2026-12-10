'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api-fetch';

const ROLES = [
  { value: 'patient', label: 'Patient' },
  { value: 'clinician', label: 'Clinician / Nurse' },
  { value: 'provider', label: 'Provider' },
  { value: 'lab_technician', label: 'Lab Technician' },
  { value: 'facility_admin', label: 'Facility Administrator' },
  { value: 'county_admin', label: 'County Administrator' },
  { value: 'national_admin', label: 'National Administrator' },
  { value: 'system_admin', label: 'System Administrator' },
  { value: 'admin', label: 'Administrator' },
];

export default function CreateAdminUserPage() {
  const router = useRouter();
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    county: '',
    password: '',
    role: 'patient',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  function update(field: keyof typeof form, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function createUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    setSuccess('');

    try {
      const response = await apiFetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to create user.');
      setSuccess(`Created ${result.user.name} with the ${ROLES.find((role) => role.value === result.user.role)?.label || result.user.role} role.`);
      setForm({ name: '', email: '', phone: '', county: '', password: '', role: 'patient' });
    } catch (submitError: unknown) {
      setError(submitError instanceof Error ? submitError.message : 'Unable to create user.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl p-6 sm:p-8">
      <div className="mb-6">
        <Link href="/admin/users" className="text-sm font-medium text-sky-700 hover:text-sky-900">← Users</Link>
        <h1 className="mt-3 text-2xl font-bold text-gray-900">Create User</h1>
        <p className="mt-1 text-sm text-gray-500">Create a sign-in account and assign its portal role.</p>
      </div>

      <form onSubmit={createUser} className="space-y-5 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        {success && (
          <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <p>{success}</p>
            <button type="button" onClick={() => router.push('/admin/users')} className="mt-2 font-semibold underline">View users</button>
          </div>
        )}

        <div className="grid gap-5 sm:grid-cols-2">
          <label className="block text-sm font-medium text-gray-700">
            Full name
            <input required autoComplete="name" value={form.name} onChange={(event) => update('name', event.target.value)}
              className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100" />
          </label>
          <label className="block text-sm font-medium text-gray-700">
            Email address
            <input required type="email" autoComplete="email" value={form.email} onChange={(event) => update('email', event.target.value)}
              className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100" />
          </label>
          <label className="block text-sm font-medium text-gray-700">
            Phone <span className="font-normal text-gray-400">(optional)</span>
            <input type="tel" autoComplete="tel" value={form.phone} onChange={(event) => update('phone', event.target.value)}
              className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100" />
          </label>
          <label className="block text-sm font-medium text-gray-700">
            County <span className="font-normal text-gray-400">(optional)</span>
            <input value={form.county} onChange={(event) => update('county', event.target.value)}
              className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100" />
          </label>
          <label className="block text-sm font-medium text-gray-700">
            Role
            <select value={form.role} onChange={(event) => update('role', event.target.value)}
              className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100">
              {ROLES.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium text-gray-700">
            Temporary password
            <input required type="password" autoComplete="new-password" minLength={8} value={form.password}
              onChange={(event) => update('password', event.target.value)}
              className="mt-1.5 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-100" />
            <span className="mt-1 block text-xs font-normal text-gray-500">At least 8 characters. Share it securely with the new user.</span>
          </label>
        </div>

        <div className="flex flex-col-reverse justify-end gap-3 border-t border-gray-100 pt-5 sm:flex-row">
          <Link href="/admin/users" className="rounded-lg border border-gray-300 px-4 py-2.5 text-center text-sm font-medium text-gray-700 hover:bg-gray-50">Cancel</Link>
          <button type="submit" disabled={submitting}
            className="rounded-lg bg-sky-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-800 disabled:cursor-not-allowed disabled:opacity-60">
            {submitting ? 'Creating account…' : 'Create User'}
          </button>
        </div>
      </form>
    </div>
  );
}
