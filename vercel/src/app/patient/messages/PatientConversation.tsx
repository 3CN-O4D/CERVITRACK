'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase-browser';
import { apiFetch } from '@/lib/api-fetch';

interface AdminStaff {
  id: string;
  name: string;
  role: string;
  county?: string;
}

const ADMIN_ROLES = new Set(['admin', 'facility_admin', 'county_admin', 'national_admin', 'system_admin', 'super_admin']);

function dayLabel(ts: number) {
  const d = new Date(ts);
  const today = new Date();
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOfDay(today) - startOfDay(d)) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

function sameDay(a: number, b: number) {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

function timeLabel(ts: string) {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function PatientConversation({ conversationId: embeddedConversationId, embedded = false }: {
  conversationId?: string;
  embedded?: boolean;
}) {
  const params = useParams<{ id?: string }>();
  const router = useRouter();
  const routeId = Array.isArray(params.id) ? params.id[0] : params.id;
  const conversationId = embeddedConversationId || routeId || '';
  const [sessionUserId, setSessionUserId] = useState('');
  const [messages, setMessages] = useState<any[]>([]);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [contactName, setContactName] = useState('Consultation');
  const [adminStaff, setAdminStaff] = useState<AdminStaff[]>([]);
  const [adminAccess, setAdminAccess] = useState<Record<string, boolean>>({});
  const [adminBusy, setAdminBusy] = useState<Record<string, boolean>>({});
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminLoaded, setAdminLoaded] = useState(false);
  const [adminError, setAdminError] = useState('');
  const [adminPanelOpen, setAdminPanelOpen] = useState(false);

  const loadAdminAccess = useCallback(async () => {
    setAdminLoading(true);
    setAdminError('');
    try {
      const response = await apiFetch('/api/consent/grants');
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'Could not load administrator access');
      setAdminStaff((Array.isArray(result.staff) ? result.staff : []).filter((staff: AdminStaff) => ADMIN_ROLES.has(staff.role)));
      const access: Record<string, boolean> = {};
      for (const grant of Array.isArray(result.grants) ? result.grants : []) {
        if (grant.status === 'granted') access[grant.staff_id] = true;
      }
      setAdminAccess(access);
      setAdminLoaded(true);
    } catch (error: unknown) {
      setAdminError(error instanceof Error ? error.message : 'Could not load administrator access');
    } finally {
      setAdminLoading(false);
    }
  }, []);

  async function toggleAdminAccess(staffId: string) {
    const shouldGrant = !adminAccess[staffId];
    setAdminBusy((current) => ({ ...current, [staffId]: true }));
    setAdminError('');
    try {
      const response = shouldGrant
        ? await apiFetch('/api/consent/grants', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ staff_id: staffId }),
        })
        : await apiFetch(`/api/consent/grants/${staffId}`, { method: 'DELETE' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || `Could not ${shouldGrant ? 'grant' : 'revoke'} access`);
      setAdminAccess((current) => ({ ...current, [staffId]: shouldGrant }));
    } catch (error: unknown) {
      setAdminError(error instanceof Error ? error.message : 'Could not update administrator access');
    } finally {
      setAdminBusy((current) => ({ ...current, [staffId]: false }));
    }
  }

  useEffect(() => {
    if (!conversationId) return;
    async function init() {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        router.push('/auth?redirect=/patient');
        return;
      }
      setSessionUserId(session.user.id);
      try {
        await apiFetch('/api/chats/conversations/' + conversationId + '/read', { method: 'PUT' });
      } catch { }
      try {
        const res = await apiFetch('/api/chats/messages?conversation_id=' + conversationId);
        if (res.ok) {
          const d = await res.json();
          setMessages(Array.isArray(d) ? d : []);
        }
      } catch { }
      try {
        const res = await apiFetch('/api/chats/conversations?user_id=' + session.user.id);
        if (res.ok) {
          const conversations = await res.json();
          const conversation = Array.isArray(conversations)
            ? conversations.find((item) => String(item.id) === String(conversationId))
            : null;
          if (conversation?.contact_name) setContactName(conversation.contact_name);
        }
      } catch { }
      setLoading(false);
    }
    init();
  }, [conversationId, router]);

  async function send() {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      const res = await apiFetch('/api/chats/messages/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          conversation_id: conversationId,
          sender_id: sessionUserId,
          sender_type: 'patient',
          content: text,
        }),
      });
      if (res.ok) {
        const msg = await res.json();
        setMessages((prev) => [...prev, msg]);
        setDraft('');
      }
    } catch { }
    setSending(false);
  }

  async function confirmEdit() {
    if (!editing || !draft.trim()) return;
    const id = editing;
    setEditing(null);
    setSending(true);
    try {
      const res = await apiFetch('/api/chats/messages/' + id, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: draft.trim() }),
      });
      if (res.ok) {
        const updated = await res.json();
        setMessages((prev) => prev.map((m) => (m.id === id ? updated : m)));
        setDraft('');
      }
    } catch { }
    setSending(false);
  }

  async function deleteMessage(m: any, forEveryone: boolean) {
    if (forEveryone) {
      const ok = window.confirm('Delete this message for everyone? This cannot be undone.');
      if (!ok) return;
      try {
        const res = await apiFetch('/api/chats/messages/' + m.id, { method: 'DELETE' });
        if (res.ok) {
          const updated = await res.json();
          setMessages((prev) => prev.map((x) => (x.id === m.id ? updated : x)));
        }
      } catch { }
      return;
    }
    try {
      const res = await apiFetch('/api/chats/messages/' + m.id + '/hide', { method: 'POST' });
      if (res.ok) {
        setMessages((prev) => prev.filter((x) => x.id !== m.id));
      }
    } catch { }
  }

  if (loading) return <div className="h-96 flex items-center justify-center text-gray-500">Loading…</div>;

  return (
    <div className={embedded ? 'flex h-full flex-col gap-3 p-4' : 'space-y-6'}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {!embedded && (
            <Link href="/patient/messages" className="shrink-0 rounded-lg bg-gray-100 px-3 py-2 text-sm text-gray-700 hover:bg-gray-200">
              ← Messages
            </Link>
          )}
          <h1 className="truncate text-2xl font-bold">{contactName}</h1>
        </div>
        <button
          type="button"
          onClick={() => {
            const opening = !adminPanelOpen;
            setAdminPanelOpen(opening);
            if (opening && !adminLoaded && !adminLoading) void loadAdminAccess();
          }}
          aria-expanded={adminPanelOpen}
          className="shrink-0 rounded-lg border border-primary/20 bg-primary-light px-3 py-2 text-sm font-semibold text-primary hover:bg-primary/10"
        >
          Admin access
        </button>
      </div>

      {adminPanelOpen && (
        <section className="rounded-lg border border-blue-200 bg-blue-50 p-3">
          <p className="text-sm font-semibold text-blue-950">Choose an administrator to access your chats</p>
          <p className="mt-1 text-xs leading-5 text-blue-900">
            Granting consent lets that administrator read and reply to all your consultation chats. You can revoke access at any time.
          </p>
          {adminError && (
            <p role="alert" className="mt-2 flex items-center gap-2 text-xs text-red-700">
              {adminError}
              <button type="button" onClick={() => void loadAdminAccess()} className="font-semibold underline">Retry</button>
            </p>
          )}
          {adminLoading ? (
            <p className="mt-3 text-sm text-blue-900">Loading administrators…</p>
          ) : adminStaff.length === 0 ? (
            <p className="mt-3 text-sm text-blue-900">No administrators are available to grant access.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {adminStaff.map((staff) => (
                <li key={staff.id} className="flex items-center justify-between gap-3 rounded-md bg-white p-2.5">
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-gray-900">{staff.name || 'Administrator'}</span>
                    <span className="block text-xs text-gray-500">{staff.role.replace(/_/g, ' ')}{staff.county ? ` · ${staff.county}` : ''}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleAdminAccess(staff.id)}
                    disabled={adminBusy[staff.id]}
                    aria-pressed={!!adminAccess[staff.id]}
                    className={`shrink-0 rounded px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ${
                      adminAccess[staff.id] ? 'bg-red-50 text-red-700 hover:bg-red-100' : 'bg-primary text-white hover:bg-primary/90'
                    }`}
                  >
                    {adminBusy[staff.id] ? 'Saving…' : adminAccess[staff.id] ? 'Revoke access' : 'Grant access'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className={`rounded-lg border bg-white shadow-sm p-4 overflow-y-auto space-y-1 ${embedded ? 'min-h-0 flex-1' : 'max-h-96'}`}>
        {messages.length === 0 ? (
          <p className="text-gray-500 text-center py-4">No messages yet. Say hello.</p>
        ) : (
          messages.map((m, i) => {
            const mine = m.sender_id === sessionUserId || m.sender_type === 'patient';
            const prev = i > 0 ? messages[i - 1] : null;
            const showDay = !prev || !sameDay(new Date(prev.created_at).getTime(), new Date(m.created_at).getTime());
            const deleted = !!m.deleted_at;
            return (
              <div key={m.id}>
                {showDay && (
                  <div className="flex justify-center py-2">
                    <span className="rounded-full bg-primary text-white text-[10px] font-semibold px-3 py-1">
                      {dayLabel(new Date(m.created_at).getTime())}
                    </span>
                  </div>
                )}
                <div className={mine ? 'text-right' : 'text-left'}>
                  <span
                    className={
                      'inline-block max-w-[75%] rounded-lg px-3 py-2 text-sm text-left ' +
                      (mine ? 'bg-primary text-white' : 'bg-gray-100 text-gray-800')
                    }
                  >
                    {deleted ? (
                      <em className="text-xs opacity-70">{mine ? 'You deleted this message' : 'Message deleted'}</em>
                    ) : (
                      m.content
                    )}
                  </span>
                  {mine && !deleted && !editing && (
                    <div className="mt-0.5 space-x-3 text-[10px] text-gray-400">
                      <button onClick={() => { setEditing(m.id); setDraft(m.content); }}>Edit</button>
                      <button onClick={() => deleteMessage(m, false)}>Delete for me</button>
                      <button className="text-red-400" onClick={() => deleteMessage(m, true)}>Delete for everyone</button>
                    </div>
                  )}
                  <p className="text-[10px] text-gray-400 mt-0.5">
                    {timeLabel(m.created_at)}
                    {!!m.edited_at && <span className="italic ml-1">edited</span>}
                    {mine && (m.status === 'read'
                      ? <span className="ml-1">✓✓</span>
                      : m.status === 'delivered'
                        ? <span className="ml-1">✓✓</span>
                        : <span className="ml-1">✓</span>)}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              if (editing) confirmEdit();
              else send();
            }
          }}
          placeholder={editing ? 'Edit message…' : 'Type a message…'}
          className="flex-1 rounded-lg border px-3 py-2 text-sm"
        />
        <button
          onClick={editing ? confirmEdit : send}
          disabled={sending || !draft.trim()}
          className="rounded bg-primary px-4 py-2 text-white font-medium text-sm hover:bg-primary/90 transition-colors disabled:opacity-50"
        >
          {editing ? 'Save' : 'Send'}
        </button>
        {editing && (
          <button
            onClick={() => { setEditing(null); setDraft(''); }}
            className="rounded bg-gray-200 px-3 py-2 text-sm text-gray-700 hover:bg-gray-300 transition-colors"
          >
            Cancel
          </button>
        )}
      </div>

      {!embedded && <div>
        <Link href="/patient/messages" className="rounded bg-gray-200 px-4 py-2 text-sm text-gray-700 hover:bg-gray-300 transition-colors">
          Back to Messages
        </Link>
      </div>}
    </div>
  );
}

export default PatientConversation;