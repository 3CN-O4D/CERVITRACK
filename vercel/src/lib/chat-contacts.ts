import { supabaseAdmin } from '@/lib/supabase-admin';

interface ChatContactProfile {
  userId: string;
  name: string;
  role: string;
  specialty?: string | null;
  hospital?: string | null;
}

export async function getOrCreateChatContact(profile: ChatContactProfile) {
  const columns = 'id, name, role, online';
  const { data: existing, error: lookupError } = await supabaseAdmin
    .from('chat_contacts')
    .select(columns)
    .eq('user_id', profile.userId)
    .maybeSingle();
  if (lookupError) throw lookupError;
  if (existing) return existing;

  const { data, error } = await supabaseAdmin
    .from('chat_contacts')
    .insert({
      user_id: profile.userId,
      name: profile.name,
      role: profile.role,
      specialty: profile.specialty || '',
      hospital: profile.hospital || '',
      online: false,
    })
    .select(columns)
    .single();
  if (!error) return data;
  if (error.code !== '23505') throw error;

  const { data: concurrent, error: concurrentLookupError } = await supabaseAdmin
    .from('chat_contacts')
    .select(columns)
    .eq('user_id', profile.userId)
    .maybeSingle();
  if (concurrentLookupError) throw concurrentLookupError;
  if (!concurrent) throw error;
  return concurrent;
}
