'use client';

import { useEffect, useRef, useState } from 'react';

export type VoiceLang = 'en-IN' | 'hi-IN';

/** Speech in and out using the browser's own engines. Chrome, Edge and Safari support input. */
export function useVoice(onText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [supported, setSupported] = useState(false);
  const [error, setError] = useState('');
  const recognition = useRef<any>(null);
  useEffect(() => {
    const w = window as any;
    setSupported(!!(w.SpeechRecognition || w.webkitSpeechRecognition));
    return () => { recognition.current?.abort(); window.speechSynthesis?.cancel(); };
  }, []);

  function listen(lang: VoiceLang) {
    if (listening) return recognition.current?.stop();
    window.speechSynthesis?.cancel(); // do not transcribe Genie's own voice
    const w = window as any;
    const r = new (w.SpeechRecognition || w.webkitSpeechRecognition)();
    r.lang = lang;
    r.onresult = (e: any) => onText(e.results[0][0].transcript);
    r.onerror = (e: any) => setError(e.error === 'not-allowed' ? 'Allow the microphone to speak to Genie.' : 'I did not catch that. Try again.');
    r.onend = () => setListening(false);
    recognition.current = r;
    setError('');
    setListening(true);
    r.start();
  }
  function speak(text: string, lang: VoiceLang) {
    const u = new SpeechSynthesisUtterance(text.replace(/₹\s?/g, 'rupees '));
    u.lang = lang;
    window.speechSynthesis?.cancel();
    window.speechSynthesis?.speak(u);
  }
  return { listening, supported, error, listen, speak };
}
