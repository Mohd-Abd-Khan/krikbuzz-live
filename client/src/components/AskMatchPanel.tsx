import React, { useState } from 'react';
import { Bot, Loader2, Mic, MicOff, Send, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';

interface AskMatchPanelProps {
  matchId: string;
}

interface QaItem {
  id: number;
  question: string;
  answer: string;
  source: 'ai' | 'fallback';
  provider: string;
  seq: number;
}

const SUGGESTED_QUESTIONS = [
  'Who is the top scorer?',
  'Who has taken the most wickets?',
  'What is the current run rate?',
  'How many extras have been conceded?',
];

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

export function AskMatchPanel({ matchId }: AskMatchPanelProps) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<QaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ask = async (q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 2) return;
    setError(null);
    setLoading(true);
    try {
      const res = await api.askMatch(matchId, trimmed);
      setHistory((prev) => [
        {
          id: Date.now(),
          question: trimmed,
          answer: res.answer,
          source: res.source,
          provider: res.provider,
          seq: res.evidenceUsed.lastSeq,
        },
        ...prev,
      ]);
      setQuestion('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to answer question');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void ask(question);
  };

  const toggleVoice = () => {
    const w = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setError('Voice input is not supported in this browser.');
      return;
    }

    const recognition = new Ctor();
    recognition.lang = 'en-US';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    setListening(true);

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setQuestion(transcript);
        void ask(transcript);
      }
    };
    recognition.onerror = () => {
      setListening(false);
    };
    recognition.onend = () => {
      setListening(false);
    };
    recognition.start();
  };

  return (
    <div className="kb-panel rounded-2xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm sm:text-base font-bold text-white">
            <Bot className="h-4 w-4 text-sky-400" />
            Ask the Match (Evidence-Grounded)
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Answered strictly from persisted ball-by-ball database records — no invented stats.
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
          <ShieldCheck className="h-3 w-3" />
          Stored Data Only
        </span>
      </div>

      <form onSubmit={handleSubmit} className="flex gap-2">
        <input
          type="text"
          maxLength={300}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about top scorer, run rate, wickets, extras..."
          aria-label="Ask a question about this match"
          className="flex-1 rounded-xl border border-white/15 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-sky-400"
        />
        <button
          type="button"
          onClick={toggleVoice}
          disabled={listening || loading}
          title="Ask using voice"
          aria-label="Voice input"
          className={`inline-flex items-center justify-center rounded-xl border px-3 py-2.5 transition ${
            listening
              ? 'border-rose-400 bg-rose-500/20 text-rose-300'
              : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
          }`}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
        <button
          type="submit"
          disabled={loading || question.trim().length < 2}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          <span className="hidden sm:inline">Ask</span>
        </button>
      </form>

      <div className="flex flex-wrap gap-1.5">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => void ask(q)}
            className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] font-medium text-slate-300 transition hover:border-sky-400/40 hover:text-sky-200 disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1 kb-scroll">
        {history.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] p-5 text-center text-xs text-slate-400">
            Ask a match question above to query verified database statistics.
          </div>
        ) : (
          history.map((item) => (
            <div
              key={item.id}
              className="kb-animate-in rounded-xl border border-white/10 bg-slate-950/60 p-3.5 space-y-2"
            >
              <div className="text-xs font-semibold text-sky-300">Q: {item.question}</div>
              <div className="text-sm text-slate-100 leading-relaxed">{item.answer}</div>
              <div className="flex items-center justify-between text-[10px] text-slate-500 uppercase tracking-wide tabular-nums">
                <span>
                  {item.source === 'ai' ? `LLM (${item.provider})` : `Deterministic (${item.provider})`}
                </span>
                <span>Verified at seq #{item.seq}</span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
