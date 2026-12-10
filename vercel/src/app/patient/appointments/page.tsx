'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase-browser';
import { apiFetch } from '@/lib/api-fetch';
import MonthCalendar from '@/components/MonthCalendar';

interface Provider {
  id: string;
  name: string;
  specialty?: string;
  hospital?: string;
  county?: string;
}

const TIME_SLOTS = ['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDate(dateStr: string): string {
  const d = new Date(dateStr + 'T12:00:00');
  return d.toLocaleDateString('en-KE', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function isPast(dateStr: string): boolean {
  return new Date(dateStr + 'T23:59:59') < new Date();
}

export default function PatientAppointments() {
  const [userId, setUserId] = useState('');
  const [appointments, setAppointments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('all');
  const [actionId, setActionId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');

  const [showBooking, setShowBooking] = useState(false);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [selectedHospital, setSelectedHospital] = useState('');
  const [selectedProvider, setSelectedProvider] = useState<Provider | null>(null);
  const [anyAvailable, setAnyAvailable] = useState(false);
  const [clinicianSearch, setClinicianSearch] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedTime, setSelectedTime] = useState('');
  const [patientNote, setPatientNote] = useState('');
  const [booking, setBooking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function init() {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { setLoading(false); return; }
      if (!active) return;
      setUserId(session.user.id);
      await Promise.all([loadAppointments(session.user.id), loadProviders()]);
      if (active) setLoading(false);
    }
    init();
    return () => { active = false; };
  }, []);

  async function loadAppointments(uid: string) {
    try {
      const res = await apiFetch('/api/appointments?user_id=' + uid);
      if (res.ok) {
        const d = await res.json();
        setAppointments(Array.isArray(d) ? d : []);
      }
    } catch { }
  }

  async function cancelAppointment(appointment: any) {
    if (!window.confirm('Cancel this appointment?')) return;
    setActionId(String(appointment.id));
    setActionError('');
    setActionSuccess('');
    try {
      const res = await apiFetch(`/api/appointments/${appointment.id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'cancelled' }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || 'Failed to cancel appointment');
      setActionSuccess('Appointment cancelled.');
      await loadAppointments(userId);
    } catch (cancelError: unknown) {
      setActionError(cancelError instanceof Error ? cancelError.message : 'Failed to cancel appointment');
    } finally {
      setActionId(null);
    }
  }

  async function loadProviders() {
    try {
      const res = await apiFetch('/api/providers');
      if (res.ok) {
        const d = await res.json();
        setProviders(Array.isArray(d) ? d : []);
      }
    } catch { }
  }

  const hospitals = useMemo(
    () => Array.from(new Set(providers.map((p) => p.hospital).filter(Boolean))).sort() as string[],
    [providers]
  );
  const visibleProviders = useMemo(() => {
    const q = clinicianSearch.trim().toLowerCase();
    return providers.filter((p) => {
      if (selectedHospital && p.hospital !== selectedHospital) return false;
      if (!q) return true;
      return `${p.name} ${p.specialty || ''} ${p.hospital || ''}`.toLowerCase().includes(q);
    });
  }, [providers, selectedHospital, clinicianSearch]);

  const filtered = filterStatus === 'all' ? appointments : appointments.filter((a) => a.status === filterStatus);
  const activeCount = appointments.filter((a) => a.status === 'upcoming' || a.status === 'pending').length;

  function openBooking() {
    setSelectedHospital('');
    setSelectedProvider(null);
    setAnyAvailable(false);
    setClinicianSearch('');
    setSelectedDate('');
    setSelectedTime('');
    setPatientNote('');
    setError('');
    setShowBooking(true);
  }

  async function book() {
    if (!selectedDate || !selectedTime) { setError('Please select a date and time.'); return; }
    if (!selectedProvider && !anyAvailable) { setError('Select a clinician or choose "Any Available".'); return; }
    setBooking(true);
    setError('');
    try {
      const res = await apiFetch('/api/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: userId,
          provider_id: selectedProvider?.id || '',
          date: selectedDate,
          time: selectedTime,
          title: selectedProvider ? `Appointment with ${selectedProvider.name}` : '',
          notes: '',
          custom_text: patientNote,
          method: anyAvailable ? 'next_available' : 'patient',
        }),
      });
      if (!res.ok) {
        const e = await res.json();
        setError(e.error || 'Failed to book appointment');
        return;
      }
      setShowBooking(false);
      await loadAppointments(userId);
    } catch {
      setError('Failed to book appointment. Please try again.');
    } finally {
      setBooking(false);
    }
  }

  const statusStyles: Record<string, { card: string; date: string; badge: string }> = {
    pending: {
      card: 'border-amber-200 bg-amber-50/50',
      date: 'border-amber-200 bg-white text-amber-700',
      badge: 'bg-amber-100 text-amber-800',
    },
    upcoming: {
      card: 'border-emerald-200 bg-emerald-50/50',
      date: 'border-emerald-200 bg-white text-emerald-700',
      badge: 'bg-emerald-100 text-emerald-800',
    },
    approved: {
      card: 'border-emerald-200 bg-emerald-50/50',
      date: 'border-emerald-200 bg-white text-emerald-700',
      badge: 'bg-emerald-100 text-emerald-800',
    },
    overdue: {
      card: 'border-rose-200 bg-rose-50/50',
      date: 'border-rose-200 bg-white text-rose-700',
      badge: 'bg-rose-100 text-rose-800',
    },
    completed: {
      card: 'border-blue-200 bg-blue-50/50',
      date: 'border-blue-200 bg-white text-blue-700',
      badge: 'bg-blue-100 text-blue-800',
    },
    cancelled: {
      card: 'border-gray-200 bg-gray-50',
      date: 'border-gray-200 bg-white text-gray-500',
      badge: 'bg-gray-200 text-gray-700',
    },
    denied: {
      card: 'border-rose-200 bg-rose-50/50',
      date: 'border-rose-200 bg-white text-rose-700',
      badge: 'bg-rose-100 text-rose-800',
    },
  };

  if (loading) return <div className="flex h-96 items-center justify-center text-gray-500">Loading…</div>;

  return (
    <div className="space-y-6 pb-20">
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-extrabold">Appointments</h1>
          <p className="text-sm text-gray-500">{activeCount} active</p>
        </div>
        <button onClick={openBooking}
          className="rounded-2xl bg-primary px-4 py-2.5 text-sm font-bold text-white shadow-sm transition-colors hover:bg-primary/90">
          + Book
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {['all', 'pending', 'upcoming', 'denied', 'completed', 'cancelled'].map((f) => (
          <button key={f} onClick={() => setFilterStatus(f)}
            className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold capitalize transition-colors ${
              filterStatus === f ? 'border-primary bg-primary text-white' : 'border-gray-200 bg-gray-50 text-gray-600'
            }`}>
            {f}
          </button>
        ))}
      </div>

      {actionError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{actionError}</div>}
      {actionSuccess && <div role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700">{actionSuccess}</div>}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {filtered.map((a) => {
          const past = isPast(a.date) && a.status === 'upcoming';
          const d = a.date ? new Date(a.date + 'T12:00:00') : null;
          const statusStyle = statusStyles[past ? 'overdue' : a.status] || {
            card: 'border-gray-200 bg-white',
            date: 'border-gray-200 bg-primary-light text-primary',
            badge: 'bg-gray-100 text-gray-700',
          };
          const doctor = providers.find((provider) => provider.id === a.provider_id);
          const doctorName = doctor?.name || a.doctor_name ||
            (a.title?.startsWith('Appointment with ') ? a.title.slice('Appointment with '.length) : '');
          return (
            <div key={a.id} className={`rounded-2xl border p-4 shadow-sm ${statusStyle.card}`}>
              <div className="flex items-start gap-3">
                <div className={`flex h-14 w-12 flex-col items-center justify-center rounded-xl border ${statusStyle.date}`}>
                  <span className="text-lg font-extrabold leading-none">{d ? d.getDate() : '—'}</span>
                  <span className="text-[11px] font-semibold opacity-75">{d ? MONTHS[d.getMonth()] : ''}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold">{a.title || 'Appointment'}</p>
                  {doctorName && <p className="truncate text-xs font-medium text-primary">Doctor: {doctorName}</p>}
                  <p className="truncate text-xs text-gray-500">{a.facility_name || 'Facility TBD'}</p>
                  {a.time && <p className="mt-0.5 text-xs text-gray-500">{a.date} at {a.time}{a.end_time ? `–${a.end_time.slice(0, 5)}` : ''}</p>}
                </div>
                <span className={`rounded-lg px-2 py-1 text-[11px] font-bold capitalize ${statusStyle.badge}`}>
                  {past ? 'overdue' : a.status}
                </span>
              </div>
              {a.custom_text && (
                <div className="mt-3 rounded-xl border border-primary/20 bg-primary/5 p-2.5 text-xs font-semibold italic text-primary">
                  {a.custom_text}
                </div>
              )}
              {a.notes && <p className="mt-2 text-xs italic text-gray-500">{a.notes}</p>}
              {a.provider_id && (
                <Link
                  href={`/patient/messages?contact=${encodeURIComponent(a.provider_id)}`}
                  className="mt-3 inline-block rounded-lg border border-primary/30 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/5"
                >
                  Chat with doctor
                </Link>
              )}
              {(a.status === 'pending' || a.status === 'upcoming') && (
                <button
                  type="button"
                  onClick={() => cancelAppointment(a)}
                  disabled={actionId === String(a.id)}
                  className="mt-3 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:opacity-50"
                >
                  {actionId === String(a.id) ? 'Cancelling…' : 'Cancel appointment'}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {!filtered.length && (
        <div className="rounded-2xl border border-dashed p-10 text-center">
          <p className="text-4xl">📅</p>
          <p className="mt-3 font-bold">No appointments</p>
          <p className="text-sm text-gray-500">Book a screening or follow-up visit</p>
        </div>
      )}

      <Link href="/patient/kits" className="inline-block text-sm font-semibold text-primary">
        ← Back to Kit Tracker
      </Link>

      {showBooking && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center">
          <div className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-6 sm:rounded-3xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-xl font-extrabold">New Appointment</h2>
              <button onClick={() => setShowBooking(false)} className="text-2xl leading-none text-gray-400">×</button>
            </div>

            <label className="text-xs font-bold">Search Clinician</label>
            <input
              value={clinicianSearch}
              onChange={(e) => setClinicianSearch(e.target.value)}
              placeholder="Search by name, specialty or hospital…"
              className="mt-2 w-full rounded-2xl border-2 border-gray-200 p-3 text-sm focus:border-primary focus:outline-none"
            />

            <label className="mt-5 block text-xs font-bold">Filter by Hospital (optional)</label>
            <div className="mt-2 flex flex-wrap gap-2">
              {hospitals.map((h) => (
                <button key={h} onClick={() => { setSelectedHospital(selectedHospital === h ? '' : h); setSelectedProvider(null); }}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold ${
                    selectedHospital === h ? 'border-primary bg-primary text-white' : 'border-gray-200 bg-gray-50 text-gray-700'
                  }`}>
                  {h}
                </button>
              ))}
            </div>

            <label className="mt-5 block text-xs font-bold">Select Clinician</label>
            <div className="mt-2 space-y-2">
              <button onClick={() => { setAnyAvailable(!anyAvailable); setSelectedProvider(null); }}
                className={`flex w-full items-center gap-2 rounded-2xl border-2 px-4 py-3 text-sm font-semibold ${
                  anyAvailable ? 'border-primary bg-primary text-white' : 'border-gray-200 bg-gray-50 text-primary'
                }`}>
                <span>❓</span>{anyAvailable ? 'Any Available Selected' : "Any Available — I'll take whoever is free"}
              </button>
              {visibleProviders.length === 0 && (
                <p className="px-1 text-xs text-gray-500">
                  {providers.length === 0 ? 'No clinicians available yet.' : 'No clinicians match your search.'}
                </p>
              )}
              {visibleProviders.map((p) => (
                <button key={p.id} onClick={() => { setSelectedProvider(p); setAnyAvailable(false); }}
                  className={`flex w-full items-center gap-3 rounded-2xl border-2 p-3 text-left ${
                    selectedProvider?.id === p.id ? 'border-primary bg-primary/5' : 'border-gray-200 bg-gray-50'
                  }`}>
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary">
                    {p.name.split(' ').slice(-2).map((n) => n[0]).join('')}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">{p.name}</span>
                    <span className="block truncate text-xs text-gray-500">
                      {[p.specialty, p.hospital].filter(Boolean).join(' · ') || 'Clinician'}
                    </span>
                  </span>
                  {selectedProvider?.id === p.id && <span className="text-primary">✓</span>}
                </button>
              ))}
            </div>

            <label className="mt-5 block text-xs font-bold">Select Date</label>
            <div className="mt-2">
              <MonthCalendar value={selectedDate} onChange={setSelectedDate} />
            </div>

            <label className="mt-5 block text-xs font-bold">Select Time</label>
            <div className="mt-2 flex flex-wrap gap-2">
              {TIME_SLOTS.map((t) => (
                <button key={t} onClick={() => setSelectedTime(t)}
                  className={`rounded-xl border px-4 py-2.5 text-xs font-semibold ${
                    selectedTime === t ? 'border-primary bg-primary text-white' : 'border-gray-200 bg-gray-50 text-gray-700'
                  }`}>
                  {t}
                </button>
              ))}
            </div>

            <label className="mt-5 block text-xs font-bold">Your Note (optional)</label>
            <textarea value={patientNote} onChange={(e) => setPatientNote(e.target.value)} rows={3}
              placeholder="Reason for visit, symptoms, questions…"
              className="mt-2 w-full rounded-2xl border-2 border-gray-200 p-3 text-sm focus:border-primary focus:outline-none" />

            {error && <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

            <button onClick={book} disabled={booking || !selectedDate || !selectedTime}
              className="mt-5 w-full rounded-2xl bg-primary px-6 py-4 font-bold text-white transition-colors hover:bg-primary/90 disabled:bg-gray-300">
              {booking ? 'Requesting…' : 'Request Appointment'}
            </button>
            {selectedDate && <p className="mt-2 text-center text-xs text-gray-500">Requesting for {formatDate(selectedDate)}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
