'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase-browser';

interface AuthGuardProps {
  children: React.ReactNode;
  allowedRoles: string[];
  redirectTo?: string;
}

export default function AuthGuard({ children, allowedRoles, redirectTo = '/auth' }: AuthGuardProps) {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [allowed, setAllowed] = useState(false);
  const [verificationError, setVerificationError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    async function verifyAccess() {
      setChecking(true);
      setVerificationError('');
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) {
          router.replace(redirectTo);
          return;
        }

        const { data: profile, error } = await supabase
          .from('users')
          .select('role')
          .eq('id', session.user.id)
          .maybeSingle();
        const role = profile?.role || session.user.user_metadata?.role || session.user.app_metadata?.role || '';

        if (!role) {
          if (active) setVerificationError(error
            ? 'Could not verify your account role. Your session is still saved; try again.'
            : 'Your account role is missing. Contact an administrator for help.');
          return;
        }

        if (allowedRoles.includes(role)) {
          if (active) setAllowed(true);
        } else {
          router.replace(redirectTo);
          return;
        }
      } catch {
        if (active) setVerificationError('Could not verify your sign-in. Your session is still saved; try again.');
      } finally {
        if (active) setChecking(false);
      }
    }
    verifyAccess();
    return () => { active = false; };
  }, [allowedRoles, redirectTo, retry, router]);

  if (checking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="w-8 h-8 border-4 border-sky-600 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
          <p className="text-sm text-gray-500">Verifying access...</p>
        </div>
      </div>
    );
  }

  if (verificationError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
        <div className="max-w-md rounded-xl border border-amber-200 bg-white p-6 text-center shadow-sm">
          <p className="text-sm text-gray-700">{verificationError}</p>
          <button onClick={() => setRetry((attempt) => attempt + 1)}
            className="mt-4 rounded-lg bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800">
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!allowed) return null;
  return <>{children}</>;
}
