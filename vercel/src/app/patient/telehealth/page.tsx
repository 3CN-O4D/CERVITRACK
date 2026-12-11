'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api-fetch';

interface Message {
  id: string;
  text: string;
  sender: 'user' | 'ai';
}

const WELCOME_MESSAGE: Message = {
  id: 'welcome',
  text: "Hello! I'm CerviTrack's AI health education assistant. Ask me about HPV, cervical cancer prevention, screening, or vaccines.",
  sender: 'ai',
};

const SUGGESTIONS = [
  'What is HPV?',
  'How to prevent cervical cancer?',
  'When should I screen?',
  'HPV vaccine in Kenya',
  'Cervical cancer symptoms',
];

export default function TelehealthPage() {
  const [messages, setMessages] = useState<Message[]>([WELCOME_MESSAGE]);
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, typing]);

  const ask = useCallback(async (question: string) => {
    const text = question.trim();
    if (!text || typing) return;

    const userMessage: Message = { id: `user-${Date.now()}`, text, sender: 'user' };
    const conversation = [...messages.filter((message) => message.id !== 'welcome'), userMessage]
      .slice(-12)
      .map((message) => ({
        role: message.sender === 'ai' ? 'assistant' : 'user',
        content: message.text,
      }));

    setInput('');
    setError('');
    setMessages((current) => [...current, userMessage]);
    setTyping(true);
    try {
      const response = await apiFetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: conversation }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(result.error || `Assistant request failed (${response.status})`);
      }
      if (!result || typeof result.reply !== 'string' || !result.reply.trim()) {
        throw new Error('The assistant returned an empty response. Please try again.');
      }
      setMessages((current) => [...current, { id: `assistant-${Date.now()}`, text: result.reply.trim(), sender: 'ai' }]);
    } catch (requestError: unknown) {
      setMessages((current) => current.filter((message) => message.id !== userMessage.id));
      setInput(text);
      setError(requestError instanceof Error ? requestError.message : 'Could not reach the assistant. Please try again.');
    } finally {
      setTyping(false);
    }
  }, [messages, typing]);

  return (
    <div className="mx-auto flex h-[calc(100vh-9rem)] max-w-3xl flex-col rounded-3xl border border-gray-200 bg-white">
      <div className="flex items-center gap-3 border-b border-gray-100 p-4">
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-primary text-xl">🩺</div>
        <div>
          <p className="font-extrabold">Telehealth AI Assistant</p>
          <p className="text-xs font-semibold text-success">CerviTrack health education</p>
        </div>
      </div>

      <div className="border-b border-blue-100 bg-blue-50 px-4 py-2 text-xs leading-5 text-blue-900">
        Replies are AI-generated for general education, not diagnosis. Avoid sharing names, ID numbers, phone numbers, or other identifying details.
      </div>

      {error && <div role="alert" className="border-b border-red-100 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>}

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {messages.map((message) => (
          <div key={message.id} className={`flex items-end ${message.sender === 'ai' ? 'justify-start' : 'justify-end'}`}>
            {message.sender === 'ai' && (
              <span className="mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-extrabold text-white">
                AI
              </span>
            )}
            <div className={`max-w-[80%] px-4 py-2.5 text-sm font-medium leading-5 ${
              message.sender === 'ai'
                ? 'rounded-3xl rounded-bl-sm bg-gray-100 text-gray-900'
                : 'rounded-3xl rounded-br-sm bg-primary text-white'
            }`}>
              {message.text}
            </div>
          </div>
        ))}
        {typing && (
          <div className="flex items-end justify-start">
            <span className="mr-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-extrabold text-white">AI</span>
            <div className="flex gap-1.5 rounded-3xl rounded-bl-sm bg-gray-100 px-5 py-3.5">
              {[0, 1, 2].map((index) => (
                <span key={index} className="h-2 w-2 animate-bounce rounded-full bg-gray-400" style={{ animationDelay: `${index * 0.15}s` }} />
              ))}
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="flex flex-wrap gap-1.5 border-t border-gray-100 px-3 py-2">
        {SUGGESTIONS.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            disabled={typing}
            onClick={() => ask(suggestion)}
            className="rounded-2xl border border-primary/40 bg-primary-light px-3 py-1.5 text-xs font-bold text-primary disabled:opacity-50">
            {suggestion}
          </button>
        ))}
      </div>

      <div className="flex items-end gap-2 border-t border-gray-100 p-3">
        <textarea
          value={input}
          onChange={(event) => setInput(event.target.value)}
          disabled={typing}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              ask(input);
            }
          }}
          rows={1}
          maxLength={2000}
          placeholder="Ask about HPV, screening..."
          className="max-h-24 flex-1 resize-none rounded-3xl border border-gray-200 bg-white px-4 py-2.5 text-sm outline-none focus:border-primary"
        />
        <button
          type="button"
          onClick={() => ask(input)}
          disabled={!input.trim() || typing}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-white disabled:bg-gray-300">
          ➤
        </button>
      </div>
    </div>
  );
}
