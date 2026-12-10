'use client';

import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase-browser';

interface NavItem {
  label: string;
  href: string;
  disabled?: boolean;
  icon?: string;
}

export default function PatientLayout({
  children,
}: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<Session | null>(null);
  const [userRole, setUserRole] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  const ROLE_PORTALS: Record<string, string> = {
    admin: '/admin',
    national_admin: '/admin',
    system_admin: '/admin',
    county_admin: '/county',
    clinician: '/workspace',
    provider: '/workspace',
    lab_technician: '/lab',
    facility_admin: '/admin',
  };

  useEffect(() => {
    async function init() {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        router.push('/auth?redirect=/patient');
        return;
      }
      const { data: profile } = await supabase
        .from('users')
        .select('role')
        .eq('id', session.user.id)
        .maybeSingle();
      const role = profile?.role || '';
      setUserRole(role);
      setSession(session);
      if (role && role !== 'patient') {
        router.push(ROLE_PORTALS[role] || '/auth');
      }
    }
    init();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        router.push('/auth?redirect=/patient');
      }
      setSession(session ?? null);
    });
    return () => subscription?.unsubscribe();
  }, [router]);

  if (!session) return null;

  const nav: NavItem[] = [
    { label: 'Dashboard', href: '/patient', icon: '🏠', disabled: userRole !== 'patient' },
    { label: 'Self-Assessment', href: '/patient/screening', icon: '📋', disabled: userRole !== 'patient' },
    { label: 'My Results', href: '/patient/results', icon: '📊', disabled: userRole !== 'patient' },
    { label: 'Self-Sampling', href: '/patient/self-sampling', icon: '🧪', disabled: userRole !== 'patient' },
    { label: 'Sample & Submit', href: '/patient/test', icon: '📦', disabled: userRole !== 'patient' },
    { label: 'Kit Tracker', href: '/patient/kits', icon: '🔎', disabled: userRole !== 'patient' },
    { label: 'Vaccinations', href: '/patient/vaccines', icon: '💉', disabled: userRole !== 'patient' },
    { label: 'Appointments', href: '/patient/appointments', icon: '📅', disabled: userRole !== 'patient' },
    { label: 'Notifications', href: '/patient/notifications', icon: '🔔', disabled: userRole !== 'patient' },
    { label: 'Messages', href: '/patient/messages', icon: '💬', disabled: userRole !== 'patient' },
    { label: 'Care Team', href: '/patient/consent', icon: '🩺', disabled: userRole !== 'patient' },
    { label: 'Profile', href: '/patient/profile', icon: '👤', disabled: userRole !== 'patient' },
    { label: 'Health', href: '/patient/health', icon: '❤️', disabled: userRole !== 'patient' },
    { label: 'Library', href: '/patient/library', icon: '📖', disabled: userRole !== 'patient' },
    { label: 'Telehealth', href: '/patient/telehealth', icon: '🖥️', disabled: userRole !== 'patient' },
    { label: 'Reminders', href: '/patient/reminders', icon: '⏰', disabled: userRole !== 'patient' },
    { label: 'Clinicians', href: '/patient/clinicians', icon: '👩‍⚕️', disabled: userRole !== 'patient' },
    { label: 'AI Assistant', href: '/patient/assistant', icon: '✨', disabled: userRole !== 'patient' },
    { label: 'Feedback', href: '/patient/feedback', icon: '✉️', disabled: userRole !== 'patient' },
  ];

  const active = (href: string) => (href === '/patient' ? pathname === '/patient' : pathname.startsWith(href));

  return (
    <div className="min-h-screen bg-gray-50">
      {menuOpen && <button aria-label="Close navigation" className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setMenuOpen(false)} />}
      <aside className={`fixed inset-y-0 left-0 z-50 flex ${collapsed ? 'w-[4.5rem]' : 'w-64'} flex-col border-r border-gray-200 bg-white transition-all duration-200 print:hidden ${menuOpen ? 'translate-x-0' : '-translate-x-full'} lg:translate-x-0`}>
        <div className={`flex h-16 items-center border-b border-gray-100 ${collapsed ? 'justify-center px-2' : 'justify-between px-4'}`}>
          <Link href="/patient" onClick={() => setMenuOpen(false)} title="CerviTrack" className={`font-bold text-primary ${collapsed ? 'hidden' : 'text-lg'}`}>CerviTrack</Link>
          <button
            type="button"
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
            aria-expanded={!collapsed}
            className="hidden rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-900 lg:block"
          >
            <span aria-hidden="true">{collapsed ? '→' : '←'}</span>
          </button>
          <button type="button" onClick={() => setMenuOpen(false)} aria-label="Close menu" className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 lg:hidden">×</button>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-3" aria-label="Patient navigation">
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              title={collapsed ? item.label : undefined}
              aria-disabled={item.disabled || undefined}
              onClick={(event) => {
                if (item.disabled) {
                  event.preventDefault();
                  return;
                }
                setMenuOpen(false);
              }}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                item.disabled
                  ? 'cursor-not-allowed text-gray-300'
                  : active(item.href)
                    ? 'bg-primary/10 text-primary'
                    : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
              } ${collapsed ? 'justify-center px-2' : ''}`}
            >
              <span className="w-6 shrink-0 text-center text-lg" aria-hidden="true">{item.icon}</span>
              <span className={collapsed ? 'hidden' : 'truncate'}>{item.label}</span>
            </Link>
          ))}
        </nav>
        <div className="border-t border-gray-100 p-3">
          <button
            type="button"
            onClick={async () => {
              await supabase.auth.signOut();
              router.push('/auth?redirect=/patient');
            }}
            title={collapsed ? 'Sign Out' : undefined}
            className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-gray-600 hover:bg-red-50 hover:text-red-600 ${collapsed ? 'justify-center px-2' : ''}`}
          >
            <span className="w-6 shrink-0 text-center" aria-hidden="true">↪</span>
            <span className={collapsed ? 'hidden' : ''}>Sign Out</span>
          </button>
        </div>
      </aside>

      <div className={`min-h-screen transition-[margin] duration-200 ${collapsed ? 'lg:ml-[4.5rem]' : 'lg:ml-64'}`}>
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-gray-200 bg-white px-4 print:hidden">
          <button type="button" onClick={() => setMenuOpen(true)} aria-label="Open menu" className="rounded-lg p-2 text-gray-600 hover:bg-gray-100 lg:hidden">
            <span aria-hidden="true">☰</span>
          </button>
          <Link href="/patient" className="font-bold text-primary lg:hidden">CerviTrack</Link>
          <div className="ml-auto hidden text-sm text-gray-500 lg:block">Patient Portal</div>
        </header>
        <main className="mx-auto max-w-7xl p-4 sm:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}