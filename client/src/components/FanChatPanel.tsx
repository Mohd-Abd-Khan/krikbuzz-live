import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, ShieldAlert, Loader2 } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { api, ApiError } from '../lib/api';
import type { ChatMessage } from '../types/api';

interface FanChatPanelProps {
  matchId: string;
  messages: ChatMessage[];
}

export function FanChatPanel({ matchId, messages }: FanChatPanelProps) {
  const { user, openAuthModal } = useAuth();
  const { showToast } = useToast();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      openAuthModal('login');
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    setError(null);
    setSending(true);
    try {
      await api.sendChat(matchId, trimmed);
      setText('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        setError(`Blocked by moderation: ${err.message}`);
        showToast('Message blocked by moderation', 'error');
      } else if (err instanceof ApiError && err.status === 429) {
        setError(err.message);
        showToast('Slow down — max 5 messages per 10 seconds', 'error');
      } else {
        setError(err instanceof Error ? err.message : 'Failed to send message');
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="kb-panel flex h-[540px] flex-col rounded-2xl overflow-hidden">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-sky-400" />
          <h3 className="text-sm font-bold text-white">Live Fan Chat</h3>
        </div>
        <span className="text-[11px] text-slate-400">Moderated • 5 msgs / 10s</span>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-3 kb-scroll" aria-live="polite">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-slate-500">
            <MessageSquare className="h-8 w-8 mb-2 opacity-50" />
            <p className="text-sm font-medium text-slate-300">Start the conversation</p>
            <p className="text-xs mt-1">Share reactions to every boundary and wicket.</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMe = msg.userId === user?.id;
            return (
              <div
                key={msg.id}
                className={`kb-animate-in flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
              >
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mb-0.5 px-1">
                  <span className="font-semibold text-slate-300">{msg.userName}</span>
                  {msg.userRole === 'admin' && (
                    <span className="rounded bg-amber-500/20 px-1 text-[9px] font-bold uppercase text-amber-300">
                      Admin
                    </span>
                  )}
                  <span className="tabular-nums">
                    {new Date(msg.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed break-words ${
                    isMe
                      ? 'bg-sky-500 text-slate-950 font-medium'
                      : 'bg-slate-800/90 text-slate-100 border border-white/10'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      <div className="border-t border-white/10 p-3 bg-slate-950/50">
        {error && (
          <div
            className="mb-2 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
            role="alert"
          >
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {user ? (
          <form onSubmit={(e) => void handleSend(e)} className="flex gap-2">
            <input
              type="text"
              maxLength={300}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="React to the match..."
              aria-label="Chat message"
              className="flex-1 rounded-xl border border-white/15 bg-slate-900/90 px-3.5 py-2 text-sm text-white placeholder-slate-500 outline-none focus:border-sky-400"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              aria-label="Send chat message"
              className="inline-flex items-center justify-center rounded-xl bg-sky-500 px-3.5 py-2 text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => openAuthModal('login')}
            className="w-full rounded-xl border border-white/15 bg-white/5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/10"
          >
            Log in to join the live fan chat
          </button>
        )}
      </div>
    </div>
  );
}
