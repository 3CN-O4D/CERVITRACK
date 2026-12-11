import { NextRequest, NextResponse } from 'next/server';
import { forbidden, getRequestUser } from '@/lib/api-auth';

export const maxDuration = 30;

const NVIDIA_CHAT_COMPLETIONS_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';
const DEFAULT_MODEL = 'thinkingmachines/inkling-2-mini';
const MAX_MESSAGES = 12;
const MAX_MESSAGE_LENGTH = 2000;

const SYSTEM_PROMPT = `You are CerviTrack's health education assistant, focused on HPV, cervical cancer prevention, screening, vaccines, and navigating CerviTrack, with a Kenya-aware perspective.
Give concise, empathetic, plain-language general education. Do not diagnose, interpret an individual's test results, prescribe treatment, or claim to replace a clinician. Do not invent current local screening guidelines, medicine doses, or statistics; when unsure, say so and recommend checking with a qualified clinician or an official health authority.
If someone describes severe or urgent symptoms, advise them to seek prompt care from a qualified health professional or local emergency service. Do not request names, identity numbers, phone numbers, passwords, or other identifying details.`;

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export async function POST(request: NextRequest) {
  const user = await getRequestUser(request);
  if (!user || user.role !== 'patient') return forbidden();

  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: 'The AI assistant is not configured yet. Ask the administrator to add NVIDIA_API_KEY in Vercel.' },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  if (!body || typeof body !== 'object' || !('messages' in body)) {
    return NextResponse.json({ error: 'A messages array is required' }, { status: 400 });
  }
  const messagesInput = body.messages;
  if (!Array.isArray(messagesInput) || messagesInput.length === 0 || messagesInput.length > MAX_MESSAGES) {
    return NextResponse.json({ error: `Send between 1 and ${MAX_MESSAGES} messages` }, { status: 400 });
  }

  const messages: ChatMessage[] = [];
  for (const item of messagesInput) {
    if (
      !item ||
      typeof item !== 'object' ||
      !('role' in item) ||
      !('content' in item) ||
      (item.role !== 'user' && item.role !== 'assistant') ||
      typeof item.content !== 'string' ||
      item.content.trim().length === 0 ||
      item.content.length > MAX_MESSAGE_LENGTH
    ) {
      return NextResponse.json({ error: 'A message is invalid or too long' }, { status: 400 });
    }
    messages.push({ role: item.role, content: item.content.trim() });
  }

  if (messages[messages.length - 1]?.role !== 'user') {
    return NextResponse.json({ error: 'The last message must be from the patient' }, { status: 400 });
  }

  const model = process.env.NVIDIA_MODEL?.trim() || DEFAULT_MODEL;
  let nvidiaResponse: Response;
  try {
    nvidiaResponse = await fetch(NVIDIA_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...messages],
        temperature: 0.3,
        max_tokens: 600,
        stream: false,
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(25_000),
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    return NextResponse.json(
      { error: timedOut ? 'The AI assistant took too long to respond. Please try again.' : 'Could not reach the AI service. Please try again.' },
      { status: timedOut ? 504 : 502 }
    );
  }

  const result = await nvidiaResponse.json().catch(() => null);
  if (!nvidiaResponse.ok) {
    console.error('NVIDIA assistant request failed', { status: nvidiaResponse.status, model });
    const error = nvidiaResponse.status === 401 || nvidiaResponse.status === 403
      ? 'NVIDIA rejected the API key. Check NVIDIA_API_KEY in Vercel and redeploy.'
      : nvidiaResponse.status === 429
        ? 'The AI service is busy. Please wait a moment and try again.'
        : nvidiaResponse.status === 410
          ? 'The configured NVIDIA model is no longer available. Set NVIDIA_MODEL to thinkingmachines/inkling-2-mini in Vercel, then redeploy.'
        : `The AI service returned an error (${nvidiaResponse.status}). Please try again later.`;
    return NextResponse.json({ error }, { status: 502 });
  }

  const reply = result?.choices?.[0]?.message?.content;
  if (typeof reply !== 'string' || !reply.trim()) {
    console.error('NVIDIA assistant returned an empty or unexpected response');
    return NextResponse.json({ error: 'The AI service returned an empty response. Please try again.' }, { status: 502 });
  }

  return NextResponse.json({ reply: reply.trim() });
}
