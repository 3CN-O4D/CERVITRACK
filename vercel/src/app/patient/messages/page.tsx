'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase-browser';
import { apiFetch } from '@/lib/api-fetch';
import PatientConversation from './PatientConversation';

const avatarColors = ['#6C5CE7', '#00C853', '#FF4D4D', '#FFB800', '#8B5CF6', '#06B6D4', '#F97316', '#EC4899'];

function initials(name: string) {
  return name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase();
}

export default function PatientMessages() {
  const router = useRouter();
  const [user, setUser] = useState({ id: '' });
  const [conversations, setConversations] = useState<any[]>([]);
  const [contacts, setContacts] = useState<any[]>([]);
  const [selectedConversationId, setSelectedConversationId] = useState('');
  const [showPicker, setShowPicker] = useState(true);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [messageError, setMessageError] = useState('');

  useEffect(() => {
    async function init() {
      const { data: { session} } = await supabase.auth.getSession();
      if (!session) {
        router.push('/auth?redirect=/patient');
        return;
      }
      setUser({ id: session.user.id });
      let target: string | null = null;
      try {
        target = new URLSearchParams(window.location.search).get('contact');
        const [convRes, providersRes] = await Promise.all([
          apiFetch('/api/chats/conversations?user_id=' + session.user.id),
          apiFetch('/api/providers'),
        ]);
        if (convRes.ok) {
          const d = await convRes.json();
          setConversations(Array.isArray(d) ? d : []);
        } else {
          const result = await convRes.json().catch(() => ({}));
          throw new Error(result.error || 'Could not load conversations');
        }
        if (providersRes.ok) {
          const d = await providersRes.json();
          setContacts(Array.isArray(d) ? d : []);
        } else {
          const result = await providersRes.json().catch(() => ({}));
          throw new Error(result.error || 'Could not load doctors');
        }
      } catch (error: unknown) {
        setMessageError(error instanceof Error ? error.message : 'Could not load messages');
      }
      setLoading(false);

      // Deep link: ?contact=<providerId> opens a conversation with that doctor
      if (target) {
        try {
          const res = await apiFetch('/api/chats/conversations/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_id: session.user.id, provider_id: target }),
          });
          if (res.ok) {
            const conv = await res.json();
            setConversations((current) => [conv, ...current.filter((item) => String(item.id) !== String(conv.id))]);
            setSelectedConversationId(String(conv.id));
            router.replace('/patient/messages');
          } else {
            const result = await res.json().catch(() => ({}));
            setMessageError(result.error || 'Could not open a chat with this doctor');
          }
        } catch (error: unknown) {
          setMessageError(error instanceof Error ? error.message : 'Could not open a chat with this doctor');
        }
      }
    }
    init();
  }, [router]);

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) =>
      `${c.name} ${c.specialty || ''} ${c.hospital || ''} ${c.role || ''}`.toLowerCase().includes(q)
    );
  }, [contacts, search]);

  async function startConversation(contact: any) {
    setMessageError('');
    try {
      const res = await apiFetch('/api/chats/conversations/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.id, provider_id: contact.id }),
      });
      if (res.ok) {
        const conv = await res.json();
        setConversations((current) => [conv, ...current.filter((item) => String(item.id) !== String(conv.id))]);
        setSelectedConversationId(String(conv.id));
      } else {
        const result = await res.json().catch(() => ({}));
        setMessageError(result.error || 'Could not start a conversation');
      }
    } catch (error: unknown) {
      setMessageError(error instanceof Error ? error.message : 'Could not start a conversation');
    }
  }

  if (loading) return <div className="h-96 flex items-center justify-center text-gray-500">Loading…</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Messages</h1>
        <button
          onClick={() => { setShowPicker((v) => !v); setSearch(''); }}
          className="rounded bg-primary px-4 py-2 text-white font-medium text-sm hover:bg-primary/90 transition-colors"
        >
          {showPicker ? 'Close' : 'New message'}
        </button>
      </div>

      {messageError && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{messageError}</div>}
      <div className="grid min-h-[65vh] gap-4 lg:grid-cols-[minmax(18rem,0.85fr)_minmax(0,1.5fr)]">
        <aside className="space-y-4">
          <section className="rounded-lg border bg-white p-3 shadow-sm">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold text-gray-900">Doctors</h2>
              <button
                type="button"
                onClick={() => { setShowPicker((value) => !value); setSearch(''); }}
                aria-expanded={showPicker}
                className="text-sm font-semibold text-primary"
              >
                {showPicker ? 'Hide' : 'Find a doctor'}
              </button>
            </div>
            {showPicker && (
              <div className="space-y-3">
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search doctors by name, specialty or hospital…"
                  className="w-full rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm outline-none focus:border-primary focus:bg-white"
                />
                {contacts.length === 0 ? (
                  <p className="py-5 text-center text-sm text-gray-500">No healthcare providers available yet.</p>
                ) : filteredContacts.length === 0 ? (
                  <p className="py-5 text-center text-sm text-gray-500">No doctors match &quot;{search}&quot;.</p>
                ) : (
                  <ul className="max-h-72 space-y-1 overflow-y-auto">
                    {filteredContacts.map((contact, index) => (
                      <li key={contact.id}>
                        <button
                          type="button"
                          onClick={() => startConversation(contact)}
                          className="flex w-full items-center gap-3 rounded px-3 py-2 text-left transition-colors hover:bg-gray-50"
                        >
                          <span
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold text-white"
                            style={{ backgroundColor: avatarColors[index % avatarColors.length] }}
                          >
                            {initials(contact.name)}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium">{contact.name}</span>
                            <span className="block truncate text-xs text-gray-500">
                              {[contact.specialty, contact.hospital].filter(Boolean).join(' · ') || contact.role || 'Healthcare provider'}
                            </span>
                          </span>
                          <span className="shrink-0 text-xs font-semibold text-primary">Message</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>

          <section className="rounded-lg border bg-white p-3 shadow-sm">
            <h2 className="mb-3 font-semibold text-gray-900">Your conversations</h2>
            {conversations.length === 0 ? (
              <p className="py-4 text-center text-sm text-gray-500">No conversations yet.</p>
            ) : (
              <ul className="max-h-64 space-y-1 overflow-y-auto">
                {conversations.map((conversation) => (
                  <li key={conversation.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedConversationId(String(conversation.id))}
                      aria-pressed={selectedConversationId === String(conversation.id)}
                      className={`flex w-full items-center gap-3 rounded-lg p-3 text-left transition-colors ${
                        selectedConversationId === String(conversation.id) ? 'bg-primary/10' : 'hover:bg-gray-50'
                      }`}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">💬</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{conversation.contact_name || 'Contact'}</span>
                        <span className="block truncate text-xs text-gray-500">{conversation.last_message || 'No messages yet'}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <Link href="/patient/consent" className="block rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm font-semibold text-blue-900 hover:bg-blue-100">
            Manage who can access your chats
          </Link>
        </aside>

        <section className="h-[calc(100vh-12rem)] min-h-[32rem] overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm">
          {selectedConversationId ? (
            <PatientConversation key={selectedConversationId} conversationId={selectedConversationId} embedded />
          ) : (
            <div className="flex h-full min-h-[32rem] flex-col items-center justify-center p-8 text-center">
              <p className="text-3xl">💬</p>
              <p className="mt-2 font-semibold text-gray-700">Choose a conversation or find a doctor</p>
              <p className="mt-1 text-sm text-gray-500">Your doctor list and conversations stay available here while you chat.</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}