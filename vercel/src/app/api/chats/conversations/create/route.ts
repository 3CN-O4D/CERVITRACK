import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { getRequestUser, resolveUserScope, forbidden } from '@/lib/api-auth';
import { getOrCreateChatContact } from '@/lib/chat-contacts';

export async function POST(request: NextRequest) {
  try {
    const user = await getRequestUser(request);
    if (!user) return forbidden();
    const body = await request.json();
    const { user_id, contact_id, provider_id } = body;

    if (!contact_id && !provider_id) {
      return NextResponse.json({ error: 'contact_id or provider_id is required' }, { status: 400 });
    }

    const scopedId = resolveUserScope(user, user_id);
    if (!scopedId) return forbidden();

    let contact: any = null;

    if (contact_id) {
      const { data, error } = await supabaseAdmin
        .from('chat_contacts')
        .select('id, name, role, online')
        .eq('id', contact_id)
        .maybeSingle();
      if (error) throw error;
      contact = data;
    } else if (provider_id) {
      const { data: provider, error: pErr } = await supabaseAdmin
        .from('providers')
        .select('id, name, specialty, hospital, email')
        .eq('id', provider_id)
        .maybeSingle();
      if (pErr) throw pErr;
      if (!provider) {
        return NextResponse.json({ error: 'Unknown provider' }, { status: 404 });
      }
      if (!provider.email) {
        return NextResponse.json({ error: 'This doctor does not have a chat-enabled account yet' }, { status: 409 });
      }

      const { data: providerUser, error: userError } = await supabaseAdmin
        .from('users')
        .select('id, name, role')
        .ilike('email', provider.email)
        .maybeSingle();
      if (userError) throw userError;
      if (!providerUser || providerUser.role === 'patient') {
        return NextResponse.json({ error: 'This doctor does not have a chat-enabled account yet' }, { status: 409 });
      }
      contact = await getOrCreateChatContact({
        userId: providerUser.id,
        name: provider.name || providerUser.name || '',
        role: providerUser.role || 'clinician',
        specialty: provider.specialty,
        hospital: provider.hospital,
      });
    }

    if (!contact) {
      return NextResponse.json({ error: 'Unknown contact' }, { status: 404 });
    }

    const { data: existing, error: existErr } = await supabaseAdmin
      .from('chat_conversations')
      .select('*')
      .eq('user_id', scopedId)
      .eq('contact_id', contact.id)
      .maybeSingle();

    if (existErr) throw existErr;
    if (existing) return NextResponse.json(existing);

    const { data, error } = await supabaseAdmin
      .from('chat_conversations')
      .insert({
        user_id: scopedId,
        contact_id: contact.id,
        contact_name: contact.name,
        contact_role: contact.role,
        online: contact.online,
        last_message: '',
        last_time: new Date().toISOString(),
        unread: 0,
      })
      .select()
      .single();

    if (error) throw error;
    return NextResponse.json(data, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}