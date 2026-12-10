'use client';

import { supabase } from '@/lib/supabase-browser';

export async function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const inputHeaders = input instanceof Request ? input.headers : undefined;
    const headers = new Headers(init?.headers || inputHeaders || {});
    if (session?.access_token) headers.set('Authorization', `Bearer ${session.access_token}`);

    const firstInput = input instanceof Request ? input.clone() : input;
    const retryInput = input instanceof Request ? input.clone() : input;
    const res = await fetch(firstInput, { ...init, headers });
    if (res.status !== 401) return res;

    const { data: { session: refreshedSession }, error: refreshError } = await supabase.auth.refreshSession();
    let activeSession = refreshedSession;
    if (!activeSession) {
      const { data: { session: currentSession } } = await supabase.auth.getSession();
      if (currentSession?.access_token !== session?.access_token) activeSession = currentSession;
    }

    if (!activeSession) {
      if (session && refreshError?.status === 400) await supabase.auth.signOut();
      return res;
    }

    const retryHeaders = new Headers(init?.headers || inputHeaders || {});
    retryHeaders.set('Authorization', `Bearer ${activeSession.access_token}`);
    return await fetch(retryInput, { ...init, headers: retryHeaders });
  } catch (err) {
    return new Response(null, {
      status: 503,
      statusText: (err as Error)?.message || 'Network error',
    });
  }
}