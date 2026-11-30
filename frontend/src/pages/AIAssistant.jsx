import { useEffect, useRef, useState } from 'react';
import { Plus, Trash2, Send, ChevronDown, ChevronRight, Bot, Brain, Users, X, Loader2, Crown, MessageSquare } from 'lucide-react';
import { api } from '../api.js';
import { useToast } from '../toast.jsx';
import { useFetch } from '../utils.js';
import { Spinner, ErrorBox, Empty } from '../ui.jsx';
import Markdown from '../markdown.jsx';

function Consulted({ list }) {
  const [open, setOpen] = useState(false);
  if (!list || list.length === 0) return null;
  return (
    <div className="mt-2 rounded-lg border border-slate-200 bg-white/70">
      <button className="flex w-full items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-600" onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />} Consulted specialists ({list.length})
      </button>
      {open && (
        <div className="space-y-2 border-t border-slate-200 p-3">
          {list.map((c, i) => (
            <div key={`${c.key}-${i}`}>
              <div className="mb-0.5 text-xs font-bold text-indigo-700">{c.name}</div>
              <div className="rounded-md bg-slate-50 p-2 text-slate-700"><Markdown text={c.answer} /></div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Message({ m }) {
  const user = m.role === 'user';
  return (
    <div className={`flex ${user ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[88%] rounded-2xl px-4 py-2.5 ${user ? 'bg-indigo-600 text-white' : 'border border-slate-200 bg-slate-50 text-slate-800'}`}>
        {user ? <div className="whitespace-pre-wrap text-sm">{m.content}</div> : <Markdown text={m.content} />}
        {!user && <Consulted list={m.consulted} />}
        {!user && m.memory_updates && m.memory_updates.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {m.memory_updates.map((u, i) => (
              <span key={i} title={u.text} className="inline-flex items-center gap-1 rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-700">
                <Brain size={12} /> Memory updated: {u.agent}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function AgentCard({ a, onChanged }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const add = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    try { await api.post(`/ai/agents/${a.key}/memory`, { text: text.trim() }); setText(''); onChanged(); } catch (ex) { toast.error(ex); }
  };
  const del = async (id) => {
    try { await api.del(`/ai/agents/${a.key}/memory/${id}`); onChanged(); } catch (ex) { toast.error(ex); }
  };
  return (
    <div className={`rounded-xl border p-3 ${a.is_lead ? 'border-indigo-300 bg-indigo-50' : 'border-slate-200 bg-white'}`}>
      <button className="flex w-full items-start gap-2 text-left" onClick={() => setOpen(!open)}>
        <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${a.is_lead ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{a.is_lead ? <Crown size={16} /> : <Bot size={16} />}</div>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold leading-tight">{a.name}</div>
          <div className="text-xs text-slate-500">{a.title}</div>
          <div className="mt-1 text-[11px] text-slate-400">{a.interactions} interactions · {a.memory.length} memories</div>
        </div>
        {open ? <ChevronDown size={16} className="mt-1" /> : <ChevronRight size={16} className="mt-1" />}
      </button>
      {open && (
        <div className="mt-3 space-y-2">
          {a.description && <p className="text-xs text-slate-500">{a.description}</p>}
          {a.memory.length === 0 && <div className="text-xs italic text-slate-400">No memories yet.</div>}
          {a.memory.map((mem) => (
            <div key={mem.id} className="flex items-start gap-2 rounded-lg bg-white p-2 text-xs ring-1 ring-slate-200">
              <span className="flex-1 break-words">{mem.text}</span>
              <span className={`shrink-0 rounded px-1 text-[10px] ${mem.source === 'manual' ? 'bg-sky-100 text-sky-700' : 'bg-slate-100 text-slate-500'}`}>{mem.source}</span>
              <button className="text-slate-400 hover:text-red-600" onClick={() => del(mem.id)} aria-label="Delete memory"><X size={14} /></button>
            </div>
          ))}
          <form onSubmit={add} className="flex gap-1.5">
            <input className="input py-1.5 text-xs" placeholder="Add a memory…" value={text} onChange={(e) => setText(e.target.value)} />
            <button className="btn-secondary px-2 py-1.5" aria-label="Add memory"><Plus size={14} /></button>
          </form>
        </div>
      )}
    </div>
  );
}

export default function AIAssistant() {
  const toast = useToast();
  const chats = useFetch(() => api.get('/ai/chats'));
  const agents = useFetch(() => api.get('/ai/agents'));
  const [activeId, setActiveId] = useState(null);
  const [chat, setChat] = useState(null);
  const [loadingChat, setLoadingChat] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [showTeam, setShowTeam] = useState(false);
  const endRef = useRef(null);

  useEffect(() => {
    if (!activeId) { setChat(null); return undefined; }
    let alive = true;
    setLoadingChat(true);
    api.get(`/ai/chats/${activeId}`).then((c) => alive && setChat(c)).catch((e) => toast.error(e)).finally(() => alive && setLoadingChat(false));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [chat, sending]);

  const newChat = async () => {
    try {
      const c = await api.post('/ai/chats', {});
      chats.reload();
      setActiveId(c.id);
    } catch (ex) { toast.error(ex); }
  };
  const delChat = async (id) => {
    if (!window.confirm('Delete this chat?')) return;
    try { await api.del(`/ai/chats/${id}`); if (activeId === id) setActiveId(null); chats.reload(); } catch (ex) { toast.error(ex); }
  };

  const send = async () => {
    const content = input.trim();
    if (!content || sending) return;
    let id = activeId;
    setSending(true);
    try {
      if (!id) {
        const c = await api.post('/ai/chats', {});
        id = c.id;
        setChat(c);
        setActiveId(id);
      }
      setInput('');
      setChat((c) => ({ ...(c || { id, title: 'New chat', messages: [] }), messages: [...((c && c.messages) || []), { role: 'user', content }] }));
      const r = await api.post(`/ai/chats/${id}/message`, { content });
      setChat((c) => ({ ...c, title: r.title || c.title, messages: [...c.messages, r.message] }));
      chats.reload();
      agents.reload();
    } catch (ex) {
      toast.error(ex);
    } finally { setSending(false); }
  };

  const onKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  };

  const list = chats.data || [];
  const team = agents.data || [];
  const lead = team.filter((a) => a.is_lead);
  const specialists = team.filter((a) => !a.is_lead);

  return (
    <div className="grid h-[calc(100vh-7.5rem)] min-h-[480px] gap-4 lg:grid-cols-[230px_1fr] xl:grid-cols-[230px_1fr_300px]">
      {/* chats */}
      <div className="card flex min-h-0 flex-col">
        <div className="flex items-center justify-between border-b border-slate-200 p-3">
          <h2 className="text-sm font-semibold">Chats</h2>
          <button className="btn-primary px-2.5 py-1.5" onClick={newChat}><Plus size={14} /> New</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {chats.error ? <ErrorBox message={chats.error} onRetry={chats.reload} /> : chats.loading && !chats.data ? <Spinner /> : list.length === 0 ? (
            <Empty title="No chats" hint="Start a new one." />
          ) : list.map((c) => (
            <div key={c.id} className={`group flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm ${c.id === activeId ? 'bg-indigo-50 text-indigo-700' : 'hover:bg-slate-100'}`} onClick={() => setActiveId(c.id)}>
              <MessageSquare size={14} className="shrink-0" />
              <span className="flex-1 truncate">{c.title || 'New chat'}</span>
              <button className="opacity-0 hover:text-red-600 group-hover:opacity-100" onClick={(e) => { e.stopPropagation(); delChat(c.id); }} aria-label="Delete chat"><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      </div>

      {/* conversation */}
      <div className="card flex min-h-0 flex-col">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2 font-semibold"><Bot size={18} className="text-indigo-600" /> {chat?.title || 'AI Assistant'}</div>
          <button className="btn-secondary xl:hidden" onClick={() => setShowTeam(!showTeam)}><Users size={14} /> Team</button>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {loadingChat ? <Spinner label="Loading chat…" /> : !chat || chat.messages.length === 0 ? (
            <Empty title="Ask the Senior Developer" hint="Questions about the system, rules, reports or setup. The lead consults specialist agents for you." />
          ) : chat.messages.map((m, i) => <Message key={i} m={m} />)}
          {sending && (
            <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" /> Senior Developer is consulting specialists…</div>
          )}
          <div ref={endRef} />
        </div>
        <div className="border-t border-slate-200 p-3">
          <div className="flex items-end gap-2">
            <textarea className="input max-h-40 min-h-[44px] resize-y" rows={2} placeholder="Type a message. Enter to send, Shift+Enter for a new line." value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={onKey} disabled={sending} />
            <button className="btn-primary h-11 px-4" disabled={sending || !input.trim()} onClick={send}><Send size={16} /></button>
          </div>
        </div>
      </div>

      {/* team */}
      <div className={`card min-h-0 flex-col ${showTeam ? 'flex lg:col-span-2 xl:col-span-1' : 'hidden xl:flex'}`}>
        <div className="border-b border-slate-200 p-3 text-sm font-semibold">Agent Team</div>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
          {agents.error ? <ErrorBox message={agents.error} onRetry={agents.reload} /> : agents.loading && !agents.data ? <Spinner /> : (
            <>
              {lead.map((a) => <AgentCard key={a.key} a={a} onChanged={agents.reload} />)}
              {specialists.length > 0 && <div className="pt-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Specialists</div>}
              {specialists.map((a) => <AgentCard key={a.key} a={a} onChanged={agents.reload} />)}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
