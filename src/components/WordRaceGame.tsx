import React, { useState, useEffect, useRef, useCallback } from 'react';
import { RotateCcw } from 'lucide-react';

const WORDS = ['javascript','typescript','python','react','lunes','vercel','gemini','deepseek','arduino','robot','sensor','circuito','android','quantum','holograma','neural','cosmos','sonic','vortex','stellar'];

interface Props {
  onClose: () => void;
  themeColor: string;
}

export const WordRaceGame: React.FC<Props> = ({ themeColor }) => {
  const [word, setWord] = useState('');
  const [input, setInput] = useState('');
  const [score, setScore] = useState(0);
  const [timeLeft, setTimeLeft] = useState(30);
  const [playing, setPlaying] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const newWord = useCallback(() => setWord(WORDS[Math.floor(Math.random() * WORDS.length)]), []);

  const start = () => {
    setPlaying(true); setScore(0); setTimeLeft(30); setInput(''); newWord();
    setTimeout(() => inputRef.current?.focus(), 100);
  };

  useEffect(() => {
    if (!playing || timeLeft <= 0) return;
    const t = setInterval(() => setTimeLeft(t => {
      if (t <= 1) { setPlaying(false); return 0; }
      return t - 1;
    }), 1000);
    return () => clearInterval(t);
  }, [playing]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (input.toLowerCase() === word) { setScore(s => s + 1); setInput(''); newWord(); }
  };

  return (
    <div className="flex flex-col items-center justify-center h-full p-6 gap-4">
      {!playing && timeLeft === 0 && (
        <div className="text-sm font-medium text-[#ececec]">Puntuación final: {score}</div>
      )}
      {playing && (
        <>
          <div className="flex items-center gap-4 text-sm text-[#b4b4b4]">
            <span>Score: {score}</span>
            <span>Tiempo: <span className={timeLeft <= 5 ? 'text-red-400' : 'text-[#ececec]'}>{timeLeft}s</span></span>
          </div>
          <div className="text-4xl font-bold tracking-widest text-[#ececec] select-none" style={{ color: themeColor }}>
            {word}
          </div>
          <form onSubmit={submit} className="flex gap-2">
            <input ref={inputRef} value={input} onChange={e => setInput(e.target.value)}
              className="bg-[#2f2f2f] border border-[rgba(255,255,255,0.08)] rounded-xl px-4 py-2.5 text-[#ececec] text-center text-lg outline-none focus:border-[rgba(255,255,255,0.2)]"
              autoFocus autoComplete="off" />
          </form>
        </>
      )}
      {!playing && (
        <button onClick={start} className="flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-medium text-[#ececec] transition-all duration-150 hover:scale-105 active:scale-95"
          style={{ backgroundColor: themeColor, color: '#131313' }}>
          <RotateCcw size={16} /> {timeLeft === 0 ? 'Jugar de nuevo' : 'Empezar'}
        </button>
      )}
    </div>
  );
};
