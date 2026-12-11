'use client';

import { apiFetch } from '@/lib/api-fetch';
import { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase-browser';
import PatientSearch from '@/components/PatientSearch';

interface Patient {
  id: string;
  name: string;
  email: string;
  phone: string;
  county: string;
  sub_county: string;
  ward: string;
  patient_id: string;
  photo: string | null;
  created_at: string;
}

interface Screening {
  id: string;
  profile_id: string;
  screening_type: string;
  screening_date: string;
  result: string;
  risk_level: string;
  notes: string;
  created_at: string;
}

interface Appointment {
  id: string;
  user_id: string;
  patient_name?: string;
  patient_id?: string;
  title: string;
  date: string;
  time: string;
  end_time?: string | null;
  status: string;
  notes: string;
  created_at: string;
}

interface ChatConversation {
  id: string;
  user_id: string;
  contact_name: string;
  last_message: string;
  last_time: string;
  unread: number;
  patient_name?: string;
  patient_id?: string;
}

interface ChatMessage {
  id: string;
  sender_id: string;
  content: string;
  created_at: string;
}

interface PatientRecord {
  id: string;
  patient_id: string | null;
  name: string | null;
  phone: string | null;
  county: string | null;
  dob: string | null;
  screenings: Array<{
    id: string;
    verdict: string | null;
    risk_tier: string | null;
    hpv_result: string | null;
    created_at: string;
  }>;
  vaccines: Array<{
    id: string;
    name: string;
    date: string | null;
    status: string;
  }>;
  appointments: Array<{
    id: string;
    title: string;
    date: string;
    time: string;
    status: string;
  }>;
  test_results: unknown[];
  lab_results: unknown[];
}

interface AvailabilityBlock {
  id: number;
  date: string;
  all_day: boolean;
  start_time: string | null;
  end_time: string | null;
  reason: string;
}

const SCREENING_TYPES = ['VIA', 'Pap Smear', 'HPV DNA Test', 'Colposcopy'];
const RESULTS = ['Normal', 'Abnormal', 'Inconclusive', 'Positive', 'Negative'];
const RISK_LEVELS = ['low', 'medium', 'high', 'critical'];

function localDateInputValue() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

export default function WorkspaceDashboard() {
  const router = useRouter();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [screeningPatients, setScreeningPatients] = useState<Patient[]>([]);
  const [screeningPatientError, setScreeningPatientError] = useState('');
  const [screenings, setScreenings] = useState<Screening[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeConversation, setActiveConversation] = useState<ChatConversation | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [chatError, setChatError] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatSending, setChatSending] = useState(false);
  const [patientRecordOpen, setPatientRecordOpen] = useState(false);
  const [patientRecordLoading, setPatientRecordLoading] = useState(false);
  const [patientRecordError, setPatientRecordError] = useState('');
  const [patientRecord, setPatientRecord] = useState<PatientRecord | null>(null);
  const patientRecordRequestId = useRef(0);
  const [providerId, setProviderId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'dashboard' | 'patients' | 'screenings' | 'new-screening' | 'appointments' | 'messages' | 'availability'>('dashboard');
  const [menuOpen, setMenuOpen] = useState(false);
  const [doctorId, setDoctorId] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [doctorEmail, setDoctorEmail] = useState('');
  const [doctorHospital, setDoctorHospital] = useState('');
  const [doctorSpecialty, setDoctorSpecialty] = useState('');
  const [search, setSearch] = useState('');
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);

  // New screening form
  const [screeningPatient, setScreeningPatient] = useState('');
  const [screeningType, setScreeningType] = useState('VIA');
  const [screeningResult, setScreeningResult] = useState('');
  const [screeningRisk, setScreeningRisk] = useState('low');
  const [screeningNotes, setScreeningNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formSuccess, setFormSuccess] = useState('');
  const [formError, setFormError] = useState('');

  // New appointment form
  const [apptPatient, setApptPatient] = useState('');
  const [apptTitle, setApptTitle] = useState('');
  const [apptDate, setApptDate] = useState('');
  const [apptTime, setApptTime] = useState('');
  const [apptNotes, setApptNotes] = useState('');
  const [appointmentFilter, setAppointmentFilter] = useState('active');
  const [appointmentActionId, setAppointmentActionId] = useState<string | null>(null);
  const [availabilityBlocks, setAvailabilityBlocks] = useState<AvailabilityBlock[]>([]);
  const [appointmentDurationMinutes, setAppointmentDurationMinutes] = useState('30');
  const [durationSaving, setDurationSaving] = useState(false);
  const [availabilityDate, setAvailabilityDate] = useState('');
  const [availabilityAllDay, setAvailabilityAllDay] = useState(true);
  const [availabilityStart, setAvailabilityStart] = useState('');
  const [availabilityEnd, setAvailabilityEnd] = useState('');
  const [availabilityReason, setAvailabilityReason] = useState('');
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilitySaving, setAvailabilitySaving] = useState(false);
  const [availabilityActionId, setAvailabilityActionId] = useState<number | null>(null);
  const [availabilityError, setAvailabilityError] = useState('');
  const [availabilitySuccess, setAvailabilitySuccess] = useState('');

  useEffect(() => {
    checkAuth();
    fetchData();
  }, []);

  async function checkAuth() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      router.push('/login/clinician');
      return;
    }
    setDoctorId(session.user.id);
    const { data: profile } = await supabase
      .from('users')
      .select('name, email')
      .eq('id', session.user.id)
      .maybeSingle();
    setDoctorName(profile?.name || session.user.user_metadata?.name || 'Clinician');
    setDoctorEmail(profile?.email || session.user.email || '');
  }

  async function fetchData() {
    setLoading(true);
    setError('');
    try {
      const providerRes = await apiFetch('/api/providers/me');
      let linkedProviderId = '';
      if (providerRes.ok) {
        const provider = await providerRes.json();
        linkedProviderId = provider?.id || '';
        if (provider?.name) setDoctorName(provider.name);
        if (provider?.hospital) setDoctorHospital(provider.hospital);
        if (provider?.specialty) setDoctorSpecialty(provider.specialty);
      }
      setProviderId(linkedProviderId);
      const [patientsRes, screeningsRes, appointmentsRes, consentRes] = await Promise.all([
        apiFetch('/api/patients'),
        apiFetch('/api/screenings'),
        apiFetch(`/api/appointments?provider_id=${encodeURIComponent(linkedProviderId)}`),
        apiFetch('/api/consent/grants'),
      ]);
      let patientRows: Patient[] = [];
      if (patientsRes.ok) {
        const d = await patientsRes.json();
        patientRows = d.patients || d.data || [];
        setPatients(patientRows);
      } else {
        setPatients([]);
      }
      if (consentRes.ok) {
        const d = await consentRes.json();
        const grantedPatientIds = new Set<string>(
          (d.grants || []).map((grant: { patient_id: string }) => grant.patient_id)
        );
        setScreeningPatients(patientRows.filter((patient) => grantedPatientIds.has(patient.id)));
        setScreeningPatientError('');
      } else {
        const result = await consentRes.json().catch(() => ({}));
        setScreeningPatients([]);
        setScreeningPatientError(result.error || `Could not load patient consent (${consentRes.status})`);
      }
      if (screeningsRes.ok) {
        const d = await screeningsRes.json();
        setScreenings(d.screenings || d.data || []);
      }
      if (appointmentsRes.ok) {
        const d = await appointmentsRes.json();
        setAppointments(Array.isArray(d) ? d : d.appointments || d.data || []);
      } else {
        const result = await appointmentsRes.json().catch(() => ({}));
        throw new Error(result.error || `Could not load appointments (${appointmentsRes.status})`);
      }
      try {
        await loadChatConversations();
      } catch (chatLoadError: unknown) {
        setChatError(chatLoadError instanceof Error ? chatLoadError.message : 'Could not load messages');
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }

  async function loadChatConversations() {
    const res = await apiFetch('/api/chats/conversations');
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(result.error || 'Could not load messages');
    setConversations(Array.isArray(result) ? result : []);
  }

  async function loadAvailability() {
    setAvailabilityLoading(true);
    setAvailabilityError('');
    try {
      const [blocksResponse, settingsResponse] = await Promise.all([
        apiFetch('/api/providers/availability'),
        apiFetch('/api/providers/appointment-settings'),
      ]);
      const [blocks, settings] = await Promise.all([
        blocksResponse.json().catch(() => ({})),
        settingsResponse.json().catch(() => ({})),
      ]);
      if (!blocksResponse.ok) throw new Error(blocks.error || 'Could not load availability blocks');
      if (!settingsResponse.ok) throw new Error(settings.error || 'Could not load appointment settings');
      if (!Array.isArray(blocks) || !Number.isInteger(settings.appointment_duration_minutes)) {
        throw new Error('The availability response was invalid');
      }
      setAvailabilityBlocks(blocks);
      setAppointmentDurationMinutes(String(settings.appointment_duration_minutes));
    } catch (availabilityLoadError: unknown) {
      setAvailabilityError(availabilityLoadError instanceof Error ? availabilityLoadError.message : 'Could not load availability blocks');
    } finally {
      setAvailabilityLoading(false);
    }
  }

  async function saveAppointmentDuration(event: React.FormEvent) {
    event.preventDefault();
    const duration = Number(appointmentDurationMinutes);
    if (!Number.isInteger(duration) || duration < 1 || duration > 720) {
      setAvailabilityError('Session length must be between 1 and 720 whole minutes');
      return;
    }

    setDurationSaving(true);
    setAvailabilityError('');
    setAvailabilitySuccess('');
    try {
      const res = await apiFetch('/api/providers/appointment-settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointment_duration_minutes: duration }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || 'Could not save appointment length');
      setAppointmentDurationMinutes(String(result.appointment_duration_minutes));
      setAvailabilitySuccess('Default appointment length saved. New appointments will use this length.');
    } catch (durationError: unknown) {
      setAvailabilityError(durationError instanceof Error ? durationError.message : 'Could not save appointment length');
    } finally {
      setDurationSaving(false);
    }
  }

  async function createAvailabilityBlock(event: React.FormEvent) {
    event.preventDefault();
    setAvailabilitySaving(true);
    setAvailabilityError('');
    setAvailabilitySuccess('');
    try {
      const res = await apiFetch('/api/providers/availability', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: availabilityDate,
          all_day: availabilityAllDay,
          start_time: availabilityStart,
          end_time: availabilityEnd,
          reason: availabilityReason,
        }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || 'Could not block this time');
      setAvailabilitySuccess('Availability block saved.');
      setAvailabilityStart('');
      setAvailabilityEnd('');
      setAvailabilityReason('');
      await loadAvailability();
    } catch (availabilityCreateError: unknown) {
      setAvailabilityError(availabilityCreateError instanceof Error ? availabilityCreateError.message : 'Could not block this time');
    } finally {
      setAvailabilitySaving(false);
    }
  }

  async function removeAvailabilityBlock(block: AvailabilityBlock) {
    if (!window.confirm(`Remove this availability block? ${block.reason}`)) return;
    setAvailabilityActionId(block.id);
    setAvailabilityError('');
    setAvailabilitySuccess('');
    try {
      const res = await apiFetch(`/api/providers/availability/${block.id}`, { method: 'DELETE' });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || 'Could not remove availability block');
      setAvailabilitySuccess('Availability block removed.');
      await loadAvailability();
    } catch (availabilityRemoveError: unknown) {
      setAvailabilityError(availabilityRemoveError instanceof Error ? availabilityRemoveError.message : 'Could not remove availability block');
    } finally {
      setAvailabilityActionId(null);
    }
  }

  async function openConversation(conversation: ChatConversation) {
    patientRecordRequestId.current += 1;
    setActiveConversation(conversation);
    setChatMessages([]);
    setChatLoading(true);
    setChatError('');
    setPatientRecordOpen(false);
    setPatientRecordLoading(false);
    setPatientRecord(null);
    setPatientRecordError('');
    try {
      const res = await apiFetch(`/api/chats/messages?conversation_id=${encodeURIComponent(conversation.id)}`);
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || 'Could not load this conversation');
      setChatMessages(Array.isArray(result) ? result : []);
      const readRes = await apiFetch(`/api/chats/conversations/${conversation.id}/read`, { method: 'PUT' });
      if (!readRes.ok) {
        const readError = await readRes.json().catch(() => ({}));
        throw new Error(readError.error || 'Messages loaded, but could not mark them as read');
      }
      setConversations((items) => items.map((item) =>
        item.id === conversation.id ? { ...item, unread: 0 } : item
      ));
    } catch (conversationError: unknown) {
      setChatError(conversationError instanceof Error ? conversationError.message : 'Could not load this conversation');
    } finally {
      setChatLoading(false);
    }
  }

  async function togglePatientRecord() {
    if (patientRecordOpen) {
      patientRecordRequestId.current += 1;
      setPatientRecordOpen(false);
      setPatientRecordLoading(false);
      return;
    }
    if (!activeConversation) return;

    const requestId = ++patientRecordRequestId.current;
    setPatientRecordOpen(true);
    setPatientRecordLoading(true);
    setPatientRecordError('');
    try {
      const response = await apiFetch(`/api/providers/patient/${encodeURIComponent(activeConversation.user_id)}`);
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 403) {
          throw new Error('The patient has not granted you access to their records. Ask them to grant consent in Care Team.');
        }
        throw new Error(result.error || `Could not load patient records (${response.status})`);
      }
      if (requestId !== patientRecordRequestId.current) return;
      setPatientRecord(result as PatientRecord);
    } catch (recordError: unknown) {
      if (requestId === patientRecordRequestId.current) {
        setPatientRecordError(recordError instanceof Error ? recordError.message : 'Could not load patient records');
      }
    } finally {
      if (requestId === patientRecordRequestId.current) setPatientRecordLoading(false);
    }
  }

  async function sendChatMessage() {
    if (!activeConversation || !chatDraft.trim()) return;
    setChatSending(true);
    setChatError('');
    try {
      const res = await apiFetch('/api/chats/messages/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversation_id: activeConversation.id,
          content: chatDraft.trim(),
        }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || 'Could not send message');
      setChatDraft('');
      await openConversation(activeConversation);
      await loadChatConversations();
    } catch (sendError: unknown) {
      setChatError(sendError instanceof Error ? sendError.message : 'Could not send message');
    } finally {
      setChatSending(false);
    }
  }

  const patientMap = useMemo(() => {
    const m: Record<string, Patient> = {};
    patients.forEach(p => { m[p.id] = p; });
    return m;
  }, [patients]);

  const filteredPatients = useMemo(() => {
    if (!search) return patients;
    const q = search.toLowerCase();
    return patients.filter(p =>
      p.name?.toLowerCase().includes(q) ||
      p.patient_id?.toLowerCase().includes(q) ||
      p.county?.toLowerCase().includes(q) ||
      p.phone?.includes(q)
    );
  }, [patients, search]);

  const patientScreenings = useMemo(() => {
    if (!selectedPatient) return [];
    return screenings.filter(s => s.profile_id === selectedPatient.id)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [screenings, selectedPatient]);

  const upcomingAppointments = useMemo(
    () => appointments
      .filter((appointment) => appointment.status === 'upcoming' || appointment.status === 'pending')
      .sort((a, b) => new Date(`${a.date}T${a.time || '00:00'}`).getTime() - new Date(`${b.date}T${b.time || '00:00'}`).getTime()),
    [appointments]
  );
  const cancelledAppointments = useMemo(
    () => appointments.filter((appointment) => appointment.status === 'cancelled'),
    [appointments]
  );

  const filteredAppointments = useMemo(() => {
    const filtered = appointmentFilter === 'active'
      ? appointments.filter((appointment) => appointment.status === 'pending' || appointment.status === 'upcoming')
      : appointmentFilter === 'all'
        ? appointments
        : appointments.filter((appointment) => appointment.status === appointmentFilter);
    return [...filtered].sort((a, b) =>
      new Date(`${a.date}T${a.time || '00:00'}`).getTime() -
      new Date(`${b.date}T${b.time || '00:00'}`).getTime()
    );
  }, [appointments, appointmentFilter]);

  async function handleNewScreening(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFormError('');
    setFormSuccess('');
    try {
      const res = await apiFetch('/api/screenings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientId: screeningPatient,
          type: screeningType,
          result: screeningResult || 'Pending',
          riskLevel: screeningRisk,
          notes: screeningNotes,
          date: new Date().toISOString(),
        }),
      });
      if (res.ok) {
        setFormSuccess('Screening recorded successfully');
        setScreeningPatient('');
        setScreeningResult('');
        setScreeningNotes('');
        await fetchData();
      } else {
        const err = await res.json().catch(() => ({}));
        setFormError(err.error || err.message || 'Failed to record screening');
      }
    } catch {
      setFormError('Network error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleNewAppointment(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFormError('');
    setFormSuccess('');
    try {
      const res = await apiFetch('/api/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: apptPatient,
          provider_id: providerId,
          title: apptTitle,
          date: apptDate,
          time: apptTime,
          notes: apptNotes,
          method: 'doctor',
          status: 'upcoming',
        }),
      });
      if (res.ok) {
        setFormSuccess('Appointment booked');
        setApptPatient('');
        setApptTitle('');
        setApptDate('');
        setApptTime('');
        setApptNotes('');
        fetchData();
      } else {
        const err = await res.json();
        setFormError(err.error || err.message || 'Failed to book appointment');
      }
    } catch {
      setFormError('Network error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAppointmentAction(appointment: Appointment, action: 'approve' | 'deny' | 'cancel' | 'complete') {
    if (
      (action === 'deny' && !window.confirm('Decline this appointment request?')) ||
      (action === 'cancel' && !window.confirm('Cancel this appointment?'))
    ) return;
    setAppointmentActionId(appointment.id);
    setFormError('');
    setFormSuccess('');
    try {
      const res = action === 'approve'
        ? await apiFetch(`/api/appointments/${appointment.id}/accept`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
          })
        : await apiFetch(`/api/appointments/${appointment.id}/status`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              status: action === 'deny' ? 'denied' : action === 'cancel' ? 'cancelled' : 'completed',
            }),
          });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || 'Could not update appointment');
      setFormSuccess(
        action === 'approve' ? 'Appointment approved.'
          : action === 'deny' ? 'Appointment declined.'
            : action === 'cancel' ? 'Appointment cancelled.'
              : 'Appointment marked completed.'
      );
      await fetchData();
    } catch (actionError: unknown) {
      setFormError(actionError instanceof Error ? actionError.message : 'Could not update appointment');
    } finally {
      setAppointmentActionId(null);
    }
  }

  async function handleLogout() {
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) {
      setError('Unable to sign out. Please try again.');
      return;
    }
    router.push('/login/clinician');
  }

  const tabs: { key: typeof tab; label: string; icon: string }[] = [
    { key: 'dashboard', label: 'Dashboard', icon: 'M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z' },
    { key: 'messages', label: 'Messages', icon: 'M2.25 12c0 1.48.57 2.82 1.5 3.82V21l4.08-2.04c1.23.52 2.61.81 4.17.81 5.38 0 9.75-3.49 9.75-7.8s-4.37-7.8-9.75-7.8S2.25 7.69 2.25 12z' },
    { key: 'availability', label: 'Availability', icon: 'M12 6v6l4 2m6-2a10 10 0 11-20 0 10 10 0 0120 0z' },
    { key: 'patients', label: 'Patients', icon: 'M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z' },
    { key: 'screenings', label: 'Screenings', icon: 'M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z' },
    { key: 'new-screening', label: 'New Screening', icon: 'M12 4.5v15m7.5-7.5h-15' },
    { key: 'appointments', label: 'Appointments', icon: 'M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 012.25-2.25h13.5A2.25 2.25 0 0121 7.5v11.25m-18 0A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75m-18 0v-7.5A2.25 2.25 0 015.25 9h13.5A2.25 2.25 0 0121 11.25v7.5' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 lg:flex">
      {menuOpen && <button aria-label="Close navigation" onClick={() => setMenuOpen(false)} className="fixed inset-0 z-30 bg-black/40 lg:hidden" />}
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col bg-emerald-950 text-white transition-transform duration-200 lg:static lg:translate-x-0 ${menuOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex h-16 items-center gap-3 border-b border-white/10 px-6">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 font-bold">C</div>
          <div>
            <div className="font-bold">CerviTrack</div>
            <div className="text-xs text-emerald-300">Clinician workspace</div>
          </div>
        </div>
        <nav className="flex-1 space-y-1 px-3 py-5">
          {tabs.map(t => (
            <button key={t.key} onClick={() => { setTab(t.key); setMenuOpen(false); if (t.key === 'availability') loadAvailability(); }}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors ${
                tab === t.key ? 'bg-emerald-700 text-white' : 'text-emerald-100 hover:bg-white/10'
              }`}>
              <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d={t.icon} />
              </svg>
              {t.label}
              {t.key === 'messages' && conversations.some((conversation) => conversation.unread > 0) && (
                <span className="ml-auto rounded-full bg-rose-500 px-2 py-0.5 text-xs">
                  {conversations.reduce((total, conversation) => total + (conversation.unread || 0), 0)}
                </span>
              )}
              {t.key === 'appointments' && upcomingAppointments.length > 0 && (
                <span className="ml-auto rounded-full bg-emerald-500 px-2 py-0.5 text-xs">{upcomingAppointments.length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="border-t border-white/10 p-4">
          <div className="mb-3 rounded-lg bg-white/5 p-3">
            <div className="truncate text-sm font-semibold">{doctorName || 'Clinician'}</div>
            <div className="truncate text-xs text-emerald-300">{doctorSpecialty || 'Healthcare provider'}</div>
            {doctorHospital && <div className="mt-1 truncate text-xs text-emerald-200">{doctorHospital}</div>}
            {doctorEmail && <div className="mt-1 truncate text-xs text-emerald-400">{doctorEmail}</div>}
          </div>
          <button onClick={handleLogout} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm text-emerald-100 hover:bg-white/10">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6A2.25 2.25 0 005.25 5.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3-3H9m0 0l3-3m-3 3l3 3" />
            </svg>
            Log out
          </button>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-gray-200 bg-white px-4 sm:px-6">
        <div className="flex items-center gap-3">
          <button aria-label="Open navigation" onClick={() => setMenuOpen(true)} className="rounded-lg p-2 text-gray-600 hover:bg-gray-100 lg:hidden">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
            </svg>
          </button>
          <div>
            <h1 className="font-semibold text-gray-900">{tabs.find(t => t.key === tab)?.label || 'Dashboard'}</h1>
            <p className="hidden text-xs text-gray-500 sm:block">Welcome, {doctorName || 'Clinician'}</p>
          </div>
        </div>
        <Link href="/" className="text-sm font-medium text-emerald-700 hover:text-emerald-900">Home</Link>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">

        {error && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl mb-6 text-sm">{error}</div>}
        {formSuccess && <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-xl mb-6 text-sm">{formSuccess}</div>}
        {formError && <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl mb-6 text-sm">{formError}</div>}

        {tab === 'dashboard' && (
          <div className="space-y-6">
            <section className="rounded-2xl bg-gradient-to-r from-emerald-800 to-teal-700 p-6 text-white sm:p-8">
              <p className="text-sm text-emerald-100">Clinician dashboard</p>
              <h2 className="mt-1 text-2xl font-bold">Welcome back, {doctorName || 'Clinician'}</h2>
              <p className="mt-2 text-sm text-emerald-100">
                {[doctorSpecialty, doctorHospital].filter(Boolean).join(' · ') || doctorEmail || 'Your clinical workspace'}
              </p>
            </section>
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[
                { label: 'Patients', value: patients.length },
                { label: 'Upcoming appointments', value: upcomingAppointments.length },
                { label: 'Screenings recorded', value: screenings.length },
                { label: 'Pending requests', value: upcomingAppointments.filter(a => a.status === 'pending').length },
              ].map(metric => (
                <div key={metric.label} className="rounded-xl border border-gray-200 bg-white p-5">
                  <div className="text-sm text-gray-500">{metric.label}</div>
                  <div className="mt-2 text-3xl font-semibold text-gray-900">{metric.value}</div>
                </div>
              ))}
            </section>
            {cancelledAppointments.length > 0 && (
              <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-5 py-4">
                <div>
                  <h2 className="font-semibold text-amber-950">Cancelled appointments</h2>
                  <p className="mt-1 text-sm text-amber-800">
                    {cancelledAppointments.length} appointment{cancelledAppointments.length === 1 ? '' : 's'} cancelled, including patient cancellations.
                  </p>
                </div>
                <button type="button" onClick={() => { setTab('appointments'); setAppointmentFilter('cancelled'); }}
                  className="rounded-lg border border-amber-300 px-3 py-2 text-sm font-semibold text-amber-950 hover:bg-amber-100">
                  Review cancellations
                </button>
              </section>
            )}
            <section className="rounded-xl border border-gray-200 bg-white">
              <div className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
                <h2 className="font-semibold text-gray-900">Next appointments</h2>
                <button onClick={() => setTab('appointments')} className="text-sm font-medium text-emerald-700 hover:text-emerald-900">View all</button>
              </div>
              {upcomingAppointments.slice(0, 5).length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-gray-400">No upcoming appointments</p>
              ) : upcomingAppointments.slice(0, 5).map(a => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-50 px-5 py-4 last:border-0">
                  <div>
                    <div className="text-sm font-medium text-gray-900">{a.title}</div>
                    <div className="text-xs text-gray-500">{a.patient_name || patientMap[a.user_id]?.name || a.user_id}</div>
                  </div>
                  <div className="text-right text-xs text-gray-500">
                    {a.date} at {a.time}{a.end_time ? `–${a.end_time.slice(0, 5)}` : ''}
                  </div>
                </div>
              ))}
            </section>
          </div>
        )}

        {tab === 'patients' && (
          loading ? (
            <div className="text-center py-20 text-gray-400">Loading...</div>
          ) : (
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="px-6 py-4 border-b border-gray-100">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-semibold text-gray-900">Patients ({filteredPatients.length})</h2>
                </div>
                <div className="relative">
                  <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
                  </svg>
                  <input type="text" value={search} onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by name, ID, county, or phone..."
                    className="w-full border border-gray-200 rounded-lg pl-10 pr-4 py-2 text-sm focus:outline-none focus:border-emerald-500" />
                </div>
              </div>
              <div className="divide-y divide-gray-50">
                {filteredPatients.length === 0 ? (
                  <div className="px-6 py-8 text-center text-gray-400 text-sm">No patients found</div>
                ) : filteredPatients.map((p) => (
                  <div key={p.id} className="px-6 py-4 flex items-center justify-between hover:bg-gray-50 transition-colors">
                    <div>
                      <div className="font-medium text-sm text-gray-900">{p.name}</div>
                      <div className="text-xs text-gray-500">{p.patient_id} &middot; {p.county} &middot; {p.phone}</div>
                    </div>
                    <button onClick={() => setSelectedPatient(p)}
                      className="text-emerald-600 text-sm font-medium hover:text-emerald-700">View Record</button>
                  </div>
                ))}
              </div>
            </div>
          )
        )}

        {tab === 'screenings' && (
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-gray-100">
              <h2 className="font-semibold text-gray-900">Recent Screenings ({screenings.length})</h2>
            </div>
            <div className="divide-y divide-gray-50">
              {screenings.length === 0 ? (
                <div className="px-6 py-8 text-center text-gray-400 text-sm">No screenings recorded yet</div>
              ) : screenings.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 50).map(s => (
                <div key={s.id} className="px-6 py-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-medium text-sm text-gray-900">{s.screening_type}</span>
                      {patientMap[s.profile_id] && (
                        <span className="text-xs text-emerald-600 ml-2">{patientMap[s.profile_id].name}</span>
                      )}
                      <span className="text-xs text-gray-500 ml-2">{s.screening_date || new Date(s.created_at).toLocaleDateString()}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                        s.result === 'Normal' ? 'bg-green-100 text-green-700' :
                        s.result === 'Abnormal' || s.result === 'Positive' ? 'bg-red-100 text-red-700' :
                        'bg-gray-100 text-gray-700'
                      }`}>{s.result}</span>
                      {s.risk_level && (
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                          s.risk_level === 'low' ? 'bg-blue-100 text-blue-700' :
                          s.risk_level === 'medium' ? 'bg-amber-100 text-amber-700' :
                          s.risk_level === 'high' ? 'bg-orange-100 text-orange-700' :
                          'bg-red-100 text-red-700'
                        }`}>{s.risk_level}</span>
                      )}
                    </div>
                  </div>
                  {s.notes && <p className="text-xs text-gray-500 mt-1">{s.notes}</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'new-screening' && (
          <div className="max-w-2xl">
            <div className="bg-white rounded-xl border border-gray-200 p-6">
              <h2 className="text-lg font-semibold text-gray-900 mb-4">Record New Screening</h2>
              <form onSubmit={handleNewScreening} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Patient</label>
                  <PatientSearch patients={screeningPatients} value={screeningPatient} onChange={setScreeningPatient} />
                  {screeningPatientError ? (
                    <p role="alert" className="mt-2 text-sm text-red-600">{screeningPatientError}</p>
                  ) : screeningPatients.length === 0 ? (
                    <p className="mt-2 text-sm text-gray-500">Patients will appear here after granting you access in Care Team.</p>
                  ) : null}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Screening Type</label>
                    <select value={screeningType} onChange={(e) => setScreeningType(e.target.value)}
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm">
                      {SCREENING_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Result</label>
                    <select value={screeningResult} onChange={(e) => setScreeningResult(e.target.value)}
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm">
                      <option value="">Select result...</option>
                      {RESULTS.map(r => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Risk Level</label>
                  <div className="flex gap-2">
                    {RISK_LEVELS.map(r => (
                      <button key={r} type="button" onClick={() => setScreeningRisk(r)}
                        className={`flex-1 py-2 rounded-lg text-sm font-medium border transition-colors ${
                          screeningRisk === r
                            ? r === 'low' ? 'bg-blue-100 border-blue-300 text-blue-700'
                            : r === 'medium' ? 'bg-amber-100 border-amber-300 text-amber-700'
                            : r === 'high' ? 'bg-orange-100 border-orange-300 text-orange-700'
                            : 'bg-red-100 border-red-300 text-red-700'
                            : 'border-gray-200 text-gray-500 hover:bg-gray-50'
                        }`}>
                        {r.charAt(0).toUpperCase() + r.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Clinical Notes</label>
                  <textarea value={screeningNotes} onChange={(e) => setScreeningNotes(e.target.value)}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm resize-none" rows={3}
                    placeholder="Findings, observations, follow-up instructions..." />
                </div>
                <button type="submit" disabled={submitting || !screeningPatient}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white py-3 rounded-lg font-medium transition-colors">
                  {submitting ? 'Saving...' : 'Record Screening'}
                </button>
              </form>
            </div>
          </div>
        )}

        {tab === 'messages' && (
          <>
            {chatError && !activeConversation && (
              <p role="alert" className="mb-4 rounded-lg border border-red-100 bg-red-50 px-4 py-2 text-sm text-red-700">{chatError}</p>
            )}
            <div className={`grid min-h-[480px] gap-4 transition-[grid-template-columns] duration-300 ${
              patientRecordOpen
                ? 'lg:grid-cols-[320px_minmax(0,1fr)_360px]'
                : 'lg:grid-cols-[320px_minmax(0,1fr)_0px]'
            }`}>
              <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
              <div className="border-b border-gray-100 px-5 py-4">
                <h2 className="font-semibold text-gray-900">Patient conversations</h2>
                <p className="mt-1 text-xs text-gray-500">Patients must grant Care Team consent before their messages appear here.</p>
              </div>
              <div className="max-h-[65vh] divide-y divide-gray-50 overflow-y-auto">
                {conversations.map((conversation) => (
                  <button key={conversation.id} type="button" onClick={() => openConversation(conversation)}
                    className={`w-full px-4 py-3 text-left hover:bg-emerald-50 ${activeConversation?.id === conversation.id ? 'bg-emerald-50' : ''}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-gray-900">{conversation.patient_name || 'Patient'}</span>
                      {conversation.unread > 0 && (
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700">{conversation.unread}</span>
                      )}
                    </div>
                    <p className="mt-1 truncate text-xs text-gray-500">{conversation.last_message || 'No messages yet'}</p>
                  </button>
                ))}
                {!conversations.length && (
                  <p className="px-5 py-8 text-center text-sm text-gray-500">
                    No patient conversations yet. Patients can start a chat after granting you consent in Care Team.
                  </p>
                )}
              </div>
              </section>

              <section className="flex min-h-[480px] flex-col overflow-hidden rounded-xl border border-gray-200 bg-white">
              {activeConversation ? (
                <>
                  <div className="border-b border-gray-100 px-5 py-4">
                    <h2 className="font-semibold text-gray-900">{activeConversation.patient_name || 'Patient conversation'}</h2>
                    <button
                      type="button"
                      onClick={togglePatientRecord}
                      aria-expanded={patientRecordOpen}
                      className="mt-1 inline-block text-xs font-medium text-emerald-700 hover:underline"
                    >
                      {patientRecordOpen ? 'Hide patient record' : 'View patient record'}
                    </button>
                  </div>
                  {chatError && <p role="alert" className="border-b border-red-100 bg-red-50 px-5 py-2 text-sm text-red-700">{chatError}</p>}
                  <div className="flex-1 space-y-3 overflow-y-auto p-5">
                    {chatLoading ? (
                      <p className="text-center text-sm text-gray-400">Loading conversation…</p>
                    ) : chatMessages.map((message) => (
                      <div key={message.id} className={`flex ${message.sender_id === doctorId ? 'justify-end' : 'justify-start'}`}>
                        <div className={`max-w-[80%] rounded-2xl px-4 py-2.5 ${
                          message.sender_id === doctorId ? 'bg-emerald-700 text-white' : 'bg-gray-100 text-gray-900'
                        }`}>
                          <p className="text-sm">{message.content}</p>
                          <p className={`mt-1 text-[10px] ${message.sender_id === doctorId ? 'text-emerald-100' : 'text-gray-400'}`}>
                            {new Date(message.created_at).toLocaleString()}
                          </p>
                        </div>
                      </div>
                    ))}
                    {!chatLoading && chatMessages.length === 0 && (
                      <p className="text-center text-sm text-gray-400">Start the conversation with a message.</p>
                    )}
                  </div>
                  <form onSubmit={(event) => { event.preventDefault(); sendChatMessage(); }} className="flex gap-2 border-t border-gray-100 p-4">
                    <input value={chatDraft} onChange={(event) => setChatDraft(event.target.value)}
                      placeholder="Type a message…" className="min-w-0 flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500" />
                    <button type="submit" disabled={chatSending || !chatDraft.trim()}
                      className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                      {chatSending ? 'Sending…' : 'Send'}
                    </button>
                  </form>
                </>
              ) : (
                <div className="flex flex-1 items-center justify-center px-6 text-center text-sm text-gray-500">
                  Select a patient conversation to view and reply.
                </div>
              )}
              </section>
              <aside
                aria-label="Patient record"
                aria-hidden={!patientRecordOpen}
                inert={!patientRecordOpen}
                className={`min-w-0 overflow-hidden rounded-xl bg-white ${
                  patientRecordOpen ? 'border border-gray-200 opacity-100' : 'max-lg:hidden border-0 opacity-0'
                }`}
              >
                <div className="h-full w-full overflow-y-auto">
                  <div className="sticky top-0 flex items-center justify-between border-b border-gray-100 bg-white px-4 py-3">
                    <h2 className="font-semibold text-gray-900">Patient record</h2>
                    <button
                      type="button"
                      onClick={() => setPatientRecordOpen(false)}
                      aria-label="Close patient record"
                      className="rounded px-2 py-1 text-gray-500 hover:bg-gray-100"
                    >
                      ×
                    </button>
                  </div>
                  <div className="space-y-5 p-4">
                    {patientRecordLoading && <p className="text-sm text-gray-500">Loading patient record…</p>}
                    {patientRecordError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{patientRecordError}</p>}
                    {patientRecord && (
                      <>
                        <section>
                          <h3 className="font-semibold text-gray-900">{patientRecord.name || activeConversation?.patient_name || 'Patient'}</h3>
                          <p className="mt-1 text-xs text-gray-500">ID: {patientRecord.patient_id || '—'}</p>
                          <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
                            <div><dt className="text-gray-500">Date of birth</dt><dd className="mt-0.5 font-medium text-gray-800">{patientRecord.dob || '—'}</dd></div>
                            <div><dt className="text-gray-500">County</dt><dd className="mt-0.5 font-medium text-gray-800">{patientRecord.county || '—'}</dd></div>
                            <div className="col-span-2"><dt className="text-gray-500">Phone</dt><dd className="mt-0.5 font-medium text-gray-800">{patientRecord.phone || '—'}</dd></div>
                          </dl>
                        </section>
                        <section>
                          <h3 className="mb-2 text-sm font-semibold text-gray-900">Screenings ({patientRecord.screenings?.length || 0})</h3>
                          {patientRecord.screenings?.length ? patientRecord.screenings.map((screening) => (
                            <div key={screening.id} className="border-t border-gray-100 py-2 text-xs">
                              <p className="font-medium text-gray-800">{screening.verdict || 'Screening'} · {screening.risk_tier || 'Risk not recorded'}</p>
                              <p className="mt-1 text-gray-500">HPV: {screening.hpv_result || '—'} · {screening.created_at ? new Date(screening.created_at).toLocaleDateString() : 'Date unknown'}</p>
                            </div>
                          )) : <p className="text-xs text-gray-500">No screening records</p>}
                        </section>
                        <section>
                          <h3 className="mb-2 text-sm font-semibold text-gray-900">Vaccines ({patientRecord.vaccines?.length || 0})</h3>
                          {patientRecord.vaccines?.length ? patientRecord.vaccines.map((vaccine) => (
                            <div key={vaccine.id} className="flex justify-between gap-3 border-t border-gray-100 py-2 text-xs">
                              <span className="text-gray-800">{vaccine.name || 'Vaccine'} · {vaccine.date || 'Date unknown'}</span>
                              <span className="shrink-0 font-medium text-gray-600">{vaccine.status || '—'}</span>
                            </div>
                          )) : <p className="text-xs text-gray-500">No vaccine records</p>}
                        </section>
                        <section>
                          <h3 className="mb-2 text-sm font-semibold text-gray-900">Appointments ({patientRecord.appointments?.length || 0})</h3>
                          {patientRecord.appointments?.length ? patientRecord.appointments.map((appointment) => (
                            <div key={appointment.id} className="border-t border-gray-100 py-2 text-xs">
                              <p className="font-medium text-gray-800">{appointment.title || 'Appointment'}</p>
                              <p className="mt-1 text-gray-500">{appointment.date || 'Date unknown'} {appointment.time || ''} · {appointment.status || '—'}</p>
                            </div>
                          )) : <p className="text-xs text-gray-500">No appointment records</p>}
                        </section>
                        <p className="border-t border-gray-100 pt-3 text-xs text-gray-500">
                          Tests: {patientRecord.test_results?.length || 0} · Lab results: {patientRecord.lab_results?.length || 0}
                        </p>
                      </>
                    )}
                  </div>
                </div>
              </aside>
            </div>
          </>
        )}

        {tab === 'availability' && (
          <div className="space-y-5">
            <section className="rounded-xl border border-emerald-100 bg-emerald-50 px-5 py-4">
              <h2 className="font-semibold text-emerald-950">Manage your availability</h2>
              <p className="mt-1 text-sm text-emerald-800">
                Block a full day or a time range. Patients cannot book during a block. Existing appointments must be cancelled or moved first.
              </p>
            </section>

            {(availabilityError || availabilitySuccess) && (
              <div>
                {availabilityError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{availabilityError}</p>}
                {availabilitySuccess && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{availabilitySuccess}</p>}
              </div>
            )}

            <section className="rounded-xl border border-gray-200 bg-white p-5">
              <form onSubmit={saveAppointmentDuration} className="flex flex-wrap items-end gap-4">
                <div className="max-w-xs flex-1">
                  <label htmlFor="appointment-duration" className="mb-1 block text-sm font-medium text-gray-700">
                    Default session length (minutes)
                  </label>
                  <input id="appointment-duration" type="number" min={1} max={720} step={1} required
                    value={appointmentDurationMinutes}
                    onChange={(event) => setAppointmentDurationMinutes(event.target.value)}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm" />
                  <p className="mt-1 text-xs text-gray-500">Each appointment ends this many minutes after its start time.</p>
                </div>
                <button type="submit" disabled={durationSaving || availabilityLoading}
                  className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
                  {durationSaving ? 'Saving…' : 'Save session length'}
                </button>
              </form>
            </section>

            <div className="grid gap-5 lg:grid-cols-[minmax(0,420px)_1fr]">
              <section className="rounded-xl border border-gray-200 bg-white p-5">
                <h3 className="font-semibold text-gray-900">Add unavailable time</h3>
                <form onSubmit={createAvailabilityBlock} className="mt-4 space-y-4">
                  <div>
                    <label htmlFor="availability-date" className="mb-1 block text-sm font-medium text-gray-700">Date</label>
                    <input id="availability-date" type="date" min={localDateInputValue()} required
                      value={availabilityDate} onChange={(event) => setAvailabilityDate(event.target.value)}
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm" />
                  </div>
                  <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                    <input type="checkbox" checked={availabilityAllDay}
                      onChange={(event) => setAvailabilityAllDay(event.target.checked)}
                      className="h-4 w-4 rounded border-gray-300 text-emerald-700 focus:ring-emerald-600" />
                    Unavailable all day
                  </label>
                  {!availabilityAllDay && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="availability-start" className="mb-1 block text-sm font-medium text-gray-700">From</label>
                        <input id="availability-start" type="time" required value={availabilityStart}
                          onChange={(event) => setAvailabilityStart(event.target.value)}
                          className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm" />
                      </div>
                      <div>
                        <label htmlFor="availability-end" className="mb-1 block text-sm font-medium text-gray-700">Until</label>
                        <input id="availability-end" type="time" required value={availabilityEnd}
                          onChange={(event) => setAvailabilityEnd(event.target.value)}
                          className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm" />
                      </div>
                    </div>
                  )}
                  <div>
                    <label htmlFor="availability-reason" className="mb-1 block text-sm font-medium text-gray-700">Reason</label>
                    <textarea id="availability-reason" required maxLength={250} rows={3}
                      value={availabilityReason} onChange={(event) => setAvailabilityReason(event.target.value)}
                      placeholder="e.g. Clinic closed, training, or leave"
                      className="w-full resize-none rounded-lg border border-gray-200 px-3 py-2 text-sm" />
                    <p className="mt-1 text-right text-xs text-gray-400">{availabilityReason.length}/250</p>
                  </div>
                  <button type="submit" disabled={availabilitySaving || !availabilityDate || !availabilityReason.trim()}
                    className="w-full rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
                    {availabilitySaving ? 'Saving…' : 'Block this time'}
                  </button>
                </form>
              </section>

              <section className="rounded-xl border border-gray-200 bg-white">
                <div className="border-b border-gray-100 px-5 py-4">
                  <h3 className="font-semibold text-gray-900">Upcoming blocks ({availabilityBlocks.length})</h3>
                </div>
                {availabilityLoading ? (
                  <p className="px-5 py-8 text-center text-sm text-gray-400">Loading availability…</p>
                ) : availabilityBlocks.length === 0 ? (
                  <p className="px-5 py-8 text-center text-sm text-gray-400">No upcoming availability blocks</p>
                ) : (
                  <div className="divide-y divide-gray-100">
                    {availabilityBlocks.map((block) => (
                      <div key={block.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                        <div>
                          <p className="text-sm font-semibold text-gray-900">
                            {new Date(`${block.date}T12:00:00`).toLocaleDateString('en-KE', {
                              weekday: 'short',
                              day: 'numeric',
                              month: 'short',
                              year: 'numeric',
                            })}
                            <span className="ml-2 font-medium text-gray-600">
                              {block.all_day ? 'All day' : `${block.start_time?.slice(0, 5)}–${block.end_time?.slice(0, 5)}`}
                            </span>
                          </p>
                          <p className="mt-1 text-sm text-gray-600">{block.reason}</p>
                        </div>
                        <button type="button" onClick={() => removeAvailabilityBlock(block)}
                          disabled={availabilityActionId === block.id}
                          className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">
                          {availabilityActionId === block.id ? 'Removing…' : 'Remove'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {tab === 'appointments' && (
          <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="px-6 py-4 border-b border-gray-100">
                <h2 className="font-semibold text-gray-900">Appointments</h2>
                {cancelledAppointments.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <span>{cancelledAppointments.length} cancelled appointment{cancelledAppointments.length === 1 ? '' : 's'} to review (including patient cancellations).</span>
                    <button type="button" onClick={() => setAppointmentFilter('cancelled')} className="font-semibold underline">
                      View cancelled
                    </button>
                  </div>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {['active', 'all', 'pending', 'upcoming', 'denied', 'cancelled', 'completed'].map((filter) => (
                    <button key={filter} type="button" onClick={() => setAppointmentFilter(filter)}
                      className={`rounded-full px-3 py-1 text-xs font-medium capitalize ${
                        appointmentFilter === filter ? 'bg-blue-700 text-white' : 'border border-gray-200 text-gray-600 hover:bg-gray-50'
                      }`}>
                      {filter === 'active' ? 'Pending & upcoming' : filter}
                    </button>
                  ))}
                </div>
              </div>
              {(formError || formSuccess) && (
                <div className="px-6 pt-4">
                  {formError && <p role="alert" className="text-sm text-red-600">{formError}</p>}
                  {formSuccess && <p role="status" className="text-sm text-emerald-700">{formSuccess}</p>}
                </div>
              )}
              <div className="divide-y divide-gray-50">
                {filteredAppointments.length === 0 ? (
                  <div className="px-6 py-8 text-center text-gray-400 text-sm">No appointments in this view</div>
                ) : filteredAppointments.map(a => (
                  <div key={a.id} className="px-6 py-4">
                    <div className="font-medium text-sm text-gray-900">{a.title}</div>
                    <div className="text-xs text-gray-500">{a.patient_name || patientMap[a.user_id]?.name || a.user_id}</div>
                    <div className="text-xs text-gray-500">
                      {a.date} at {a.time}{a.end_time ? `–${a.end_time.slice(0, 5)}` : ''}
                    </div>
                    <span className={`mt-1 inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                      a.status === 'pending' ? 'bg-amber-100 text-amber-700' :
                      a.status === 'upcoming' ? 'bg-blue-100 text-blue-700' :
                      a.status === 'denied' ? 'bg-rose-100 text-rose-700' :
                      a.status === 'cancelled' ? 'bg-red-100 text-red-700' :
                      'bg-emerald-100 text-emerald-700'
                    }`}>{a.status}</span>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {a.status === 'pending' && (
                        <>
                          <button type="button" onClick={() => handleAppointmentAction(a, 'approve')}
                            disabled={appointmentActionId === a.id}
                            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                            {appointmentActionId === a.id ? 'Saving…' : 'Approve'}
                          </button>
                          <button type="button" onClick={() => handleAppointmentAction(a, 'deny')}
                            disabled={appointmentActionId === a.id}
                            className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">
                            Deny
                          </button>
                        </>
                      )}
                      {a.status === 'upcoming' && (
                        <>
                          <button type="button" onClick={() => handleAppointmentAction(a, 'complete')}
                            disabled={appointmentActionId === a.id}
                            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                            {appointmentActionId === a.id ? 'Saving…' : 'Mark completed'}
                          </button>
                          <button type="button" onClick={() => handleAppointmentAction(a, 'cancel')}
                            disabled={appointmentActionId === a.id}
                            className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">
                            {appointmentActionId === a.id ? 'Saving…' : 'Cancel'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-gray-200 p-6">
              <h2 className="text-lg font-semibold text-gray-900 mb-4">Book Appointment</h2>
              <form onSubmit={handleNewAppointment} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Patient</label>
                  <PatientSearch patients={patients} value={apptPatient} onChange={setApptPatient} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Reason</label>
                  <input type="text" value={apptTitle} onChange={(e) => setApptTitle(e.target.value)} required
                    placeholder="e.g., Follow-up screening, HPV vaccination..."
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Date</label>
                    <input type="date" value={apptDate} onChange={(e) => setApptDate(e.target.value)} required
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Time</label>
                    <input type="time" value={apptTime} onChange={(e) => setApptTime(e.target.value)} required
                      className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm" />
                    <p className="mt-1 text-xs text-gray-500">
                      Ends after {appointmentDurationMinutes} minutes.
                    </p>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
                  <textarea value={apptNotes} onChange={(e) => setApptNotes(e.target.value)}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm resize-none" rows={2}
                    placeholder="Additional instructions..." />
                </div>
                <button type="submit" disabled={submitting || !apptPatient}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 disabled:bg-gray-300 text-white py-3 rounded-lg font-medium transition-colors">
                  {submitting ? 'Booking...' : 'Book Appointment'}
                </button>
              </form>
            </div>
          </div>
        )}
      </main>

      {selectedPatient && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg p-6 max-h-[80vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-lg font-bold text-gray-900">{selectedPatient.name}</h3>
                <p className="text-sm text-gray-500">{selectedPatient.patient_id} &middot; {selectedPatient.county}</p>
              </div>
              <button onClick={() => setSelectedPatient(null)} className="text-gray-400 hover:text-gray-600">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="space-y-2 mb-6 text-sm">
              <div className="flex justify-between"><span className="text-gray-500">Phone</span><span className="text-gray-900">{selectedPatient.phone || 'N/A'}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Email</span><span className="text-gray-900">{selectedPatient.email || 'N/A'}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Sub-County</span><span className="text-gray-900">{selectedPatient.sub_county || 'N/A'}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Ward</span><span className="text-gray-900">{selectedPatient.ward || 'N/A'}</span></div>
              <div className="flex justify-between"><span className="text-gray-500">Registered</span><span className="text-gray-900">{new Date(selectedPatient.created_at).toLocaleDateString()}</span></div>
            </div>

            <div className="border-t border-gray-100 pt-4">
              <h4 className="font-medium text-gray-900 mb-3">Screening History</h4>
              {patientScreenings.length === 0 ? (
                <p className="text-xs text-gray-400">No screenings recorded</p>
              ) : (
                <div className="space-y-2">
                  {patientScreenings.map(s => (
                    <div key={s.id} className="bg-gray-50 rounded-lg p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium text-gray-900">{s.screening_type}</span>
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                          s.result === 'Normal' ? 'bg-green-100 text-green-700' :
                          s.result === 'Abnormal' || s.result === 'Positive' ? 'bg-red-100 text-red-700' :
                          'bg-gray-100 text-gray-700'
                        }`}>{s.result}</span>
                      </div>
                      <div className="text-xs text-gray-500 mt-1">{s.screening_date || new Date(s.created_at).toLocaleDateString()}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button onClick={() => setSelectedPatient(null)}
              className="w-full bg-gray-100 hover:bg-gray-200 text-gray-700 px-4 py-2.5 rounded-lg text-sm font-medium mt-4">Close</button>
          </div>
        </div>
      )}
    </div>
    </div>
  );
}
