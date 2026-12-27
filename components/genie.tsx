'use client';

import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import type { Weather } from '@/lib/weather';
import { api, rupees, type Cart, type User } from './api';
import { Feast, Plate } from './art';
import { CartPanel } from './cart-panel';
import { ConnectDialog, OrdersDialog, ProfileDialog } from './dialogs';
import { OrderCard, PreviewCard, Trace, type ToolPartData } from './tool-part';
import { useVoice, type VoiceLang } from './use-voice';

// The server keeps the history, so only the new text is sent.
const transport = new DefaultChatTransport({
  api: '/api/chat',
  prepareSendMessagesRequest: ({ messages }) => ({ body: { id: messages.at(-1)!.id, text: textOf(messages.at(-1)) } }),
});

const textOf = (m?: UIMessage) => m?.parts.map((p) => (p.type === 'text' ? p.text : '')).join('') ?? '';
const toolsOf = (m?: UIMessage) => (m?.parts.filter((p) => p.type === 'dynamic-tool') ?? []) as unknown as ToolPartData[];

function ideas(user: User, returning: boolean, weather: Weather | null): string[] {
  const hour = Number(new Date().toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }));
  const forNow =
    hour >= 5 && hour < 11 ? ['A light South Indian breakfast', 'Kuch garam nashta, 30 minute mein']
    : hour < 16 && hour >= 11 ? ['A filling lunch under ₹300', 'Something healthy that arrives in 30 minutes']
    : hour < 19 && hour >= 16 ? ['Chai-time street food under ₹200', 'Kuch chatpata snack chahiye']
    : hour >= 19 && hour < 23 ? ['A spicy dinner under ₹350', 'Raat ke khane ke liye kuch halka']
    : ['A late-night dessert', 'Bhook lagi hai, sabse jaldi kya aayega?'];
  if (weather?.rain) forNow[1] = 'Baarish ho rahi hai, kuch garam aur spicy';
  else if (weather && weather.temp >= 33) forNow[1] = 'Something light, it is hot outside';
  return [...forNow, user.diet === 'nonveg' ? 'Chicken biryani for two' : 'Veg biryani for two', ...(returning ? ['My usual'] : [])];
}

function errorText(e: Error) {
  try { return JSON.parse(e.message).error.message as string; } catch { return e.message || 'Genie could not answer. Try again.'; }
}

export function Genie({ user, onUser }: { user: User; onUser: (u: User | null) => void }) {
  const { messages, sendMessage, setMessages, status, error, stop } = useChat({ transport });
  const [cart, setCart] = useState<Cart | null>(null);
  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState('');
  // 'chat': the saved chat is loading. 'reply': Genie is answering on the server, but not to this page.
  const [waiting, setWaiting] = useState<'' | 'chat' | 'reply'>('');
  const [dialog, setDialog] = useState<'profile' | 'connect' | 'orders' | null>(null);
  const [weather, setWeather] = useState<Weather | null>(null);
  const [returning, setReturning] = useState(false);
  const [aloud, setAloud] = useState(false);
  const [lang, setLang] = useState<VoiceLang>('en-IN');
  const end = useRef<HTMLDivElement>(null);
  const streaming = status === 'submitted' || status === 'streaming';
  const busy = streaming || waiting !== '';

  // A slow answer to an earlier request must not bring back an old cart.
  const newest = useRef(0);
  const showCart = useCallback((c: Cart) => { newest.current++; setCart(c); }, []);
  const refresh = useCallback(() => {
    const mine = ++newest.current;
    api<Cart>('/api/cart').then((c) => { if (mine === newest.current) setCart(c); }, () => {});
  }, []);

  /** Shows the saved chat. If Genie is still answering there, waits for the reply. */
  const load = useCallback(async () => {
    const saved: { messages: UIMessage[]; answering: boolean } = await api('/api/chat');
    setMessages(saved.messages);
    setWaiting(saved.answering ? 'reply' : '');
    return saved.messages;
  }, [setMessages]);
  const loaded = useRef<Promise<unknown>>(undefined);
  useEffect(() => { loaded.current = load().catch(() => {}); }, [load]);
  useEffect(() => {
    if (waiting !== 'reply') return;
    const t = setInterval(() => { load().catch(() => {}); }, 3000);
    return () => clearInterval(t);
  }, [waiting, load]);

  const send = useCallback(async (text: string) => {
    if (!text.trim()) return;
    setDraft('');
    setNotice('');
    setWaiting('chat');
    await loaded.current; // or the saved chat would arrive later and replace this message
    setWaiting('');
    void sendMessage({ text });
  }, [sendMessage]);
  const review = () => send('Show me the bill for this cart');
  const voice = useVoice(send);

  useEffect(() => { api('/api/orders').then((r) => setReturning(r.orders.length > 0), () => {}); }, []);
  useEffect(() => { api('/api/weather').then((r) => setWeather(r.weather), () => {}); }, [user.city]);
  // The cart follows each tool result, and is polled so that friends' additions show up.
  const last = messages.at(-1);

  // The connection dropped, or has been silent for too long. The server finishes and saves the reply anyway, so get it from there.
  const recover = useEffectEvent(async () => {
    const sent = messages.findLast((m) => m.role === 'user');
    setWaiting('chat');
    void stop();
    try {
      const saved = await load();
      if (saved.some((m) => m.id === sent?.id)) return;
      setDraft(textOf(sent));
      setNotice('Your message did not reach Genie. Send it again.');
    } catch {
      setWaiting('');
      setNotice('No connection to Genie. Check your internet, then reload the page.');
    }
  });
  const dropped = error instanceof TypeError; // what fetch throws when the network fails
  useEffect(() => { if (dropped) void recover(); }, [dropped]);
  useEffect(() => {
    if (!streaming) return;
    const t = setTimeout(() => void recover(), 25_000);
    return () => clearTimeout(t);
  }, [streaming, messages]);
  const problem = notice || (error && !dropped ? errorText(error) : !busy && last && (last.role === 'user' || !textOf(last)) ? 'Genie did not finish that reply. Try again.' : '');

  const finished = toolsOf(last).filter((t) => t.state === 'output-available').length;
  useEffect(refresh, [refresh, finished, status, user]);
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) refresh(); }, 8000);
    return () => clearInterval(t);
  }, [refresh]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [messages, status]);

  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy && aloud && last?.role === 'assistant') voice.speak(textOf(last), lang);
    wasBusy.current = busy;
  }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="shell">
      <header className="topbar">
        <h1 className="brand">Twiggy <span>Genie</span></h1>
        <nav>
          <button onClick={() => setDialog('orders')}>Orders</button>
          <button onClick={() => setDialog('profile')}>Profile</button>
          <button onClick={() => setDialog('connect')}>Connect</button>
          <button onClick={() => api('/api/chat', 'DELETE').then(() => setMessages([]))} disabled={busy}>New chat</button>
          <button onClick={() => api('/api/auth/logout', 'POST').then(() => onUser(null))}>Log out</button>
        </nav>
      </header>

      <main className="chat">
        <div className="messages">
          {!messages.length && (
            <section className="empty">
              <Feast />
              <h2>What are you in the mood for, {user.name.split(' ')[0] || 'friend'}?</h2>
              <div className="ideas">{ideas(user, returning, weather).map((i) => <button key={i} onClick={() => send(i)}><Plate name={i} />{i}</button>)}</div>
            </section>
          )}
          {messages.map((m) => (
            <article key={m.id} className={m.role} aria-label={m.role === 'user' ? 'You' : 'Genie'}>
              {m.parts.map((p, i) => {
                if (p.type === 'text') return p.text ? <p key={i} className="bubble">{p.text}</p> : null;
                if (p.type !== 'dynamic-tool') return null;
                const part = p as unknown as ToolPartData;
                const out = part.output;
                const ok = part.state === 'output-available' && !out?.error;
                return (
                  <div key={part.toolCallId}>
                    <Trace part={part} />
                    {ok && part.toolName === 'preview_order' && (
                      <PreviewCard cart={out.cart} warnings={out.warnings} active={m === last && !busy} changed={!!cart && cart.total !== out.cart.total} onYes={() => send('Yes, place the order')} onReview={review} />
                    )}
                    {out?.error?.code === 'SECOND_CONFIRMATION_REQUIRED' && m === last && !busy && (
                      <button className="primary" onClick={() => send('Yes, place the order')}>Yes, place this {rupees(out.error.total)} order</button>
                    )}
                    {ok && ['place_order', 'track_order'].includes(part.toolName) && <OrderCard initial={out} />}
                  </div>
                );
              })}
            </article>
          ))}
          {(status === 'submitted' || waiting) && <p className="thinking" role="status">Genie is looking…</p>}
          {problem && <p className="error" role="alert">{problem}</p>}
          <div ref={end} />
        </div>

        <form className="composer" onSubmit={(e) => { e.preventDefault(); if (!busy) send(draft); }}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={1000} placeholder="What are you craving?" aria-label="Message" autoComplete="off" />
          {voice.supported && (
            <button type="button" className={voice.listening ? 'mic on' : 'mic'} onClick={() => voice.listen(lang)} disabled={busy}>{voice.listening ? 'Stop' : 'Speak'}</button>
          )}
          <button className="primary" disabled={busy || !draft.trim()}>Send</button>
          <div className="voice-options">
            <label><input type="checkbox" checked={aloud} onChange={(e) => setAloud(e.target.checked)} />Read replies aloud</label>
            <label>Voice <select value={lang} onChange={(e) => setLang(e.target.value as VoiceLang)}><option value="en-IN">English / Hinglish</option><option value="hi-IN">हिन्दी</option></select></label>
            {voice.error && <span className="error" role="alert">{voice.error}</span>}
          </div>
        </form>
      </main>

      <CartPanel cart={cart} onCart={showCart} onCheckout={review} busy={busy} />

      {dialog === 'profile' && <ProfileDialog user={user} onUser={onUser} onClose={() => setDialog(null)} />}
      {dialog === 'orders' && <OrdersDialog onAgain={(t) => { if (!busy) send(t); }} onClose={() => setDialog(null)} />}
      {dialog === 'connect' && <ConnectDialog onClose={() => setDialog(null)} />}
    </div>
  );
}
