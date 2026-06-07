import React, { useState, useEffect } from 'react';
import { RotateCcw } from 'lucide-react';

const EMOJIS = ['🚀','🌟','🎮','⚡','🔥','💎','🎯','🦊','🐼','🐸','🦄','🌈'];

interface Props {
  onClose: () => void;
  themeColor: string;
}

export const MemoryGame: React.FC<Props> = ({ themeColor }) => {
  const [cards, setCards] = useState<{ emoji: string; id: number; flipped: boolean; matched: boolean }[]>([]);
  const [flipped, setFlipped] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);
  const [matched, setMatched] = useState(0);

  const init = () => {
    const selected = EMOJIS.slice(0, 6);
    const pairs = [...selected, ...selected].map((emoji, i) => ({ emoji, id: i, flipped: false, matched: false }));
    for (let i = pairs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pairs[i], pairs[j]] = [pairs[j], pairs[i]]; }
    setCards(pairs);
    setFlipped([]); setMoves(0); setMatched(0);
  };

  useEffect(() => { init(); }, []);

  const click = (id: number) => {
    if (flipped.length === 2 || cards[id].flipped || cards[id].matched) return;
    const nc = [...cards]; nc[id].flipped = true;
    setCards(nc);
    const nf = [...flipped, id];
    setFlipped(nf);
    if (nf.length === 2) {
      setMoves(m => m + 1);
      if (cards[nf[0]].emoji === cards[nf[1]].emoji) {
        setTimeout(() => {
          setCards(prev => { const c = [...prev]; c[nf[0]].matched = true; c[nf[1]].matched = true; return c; });
          setFlipped([]);
          setMatched(m => m + 1);
        }, 400);
      } else {
        setTimeout(() => {
          setCards(prev => { const c = [...prev]; c[nf[0]].flipped = false; c[nf[1]].flipped = false; return c; });
          setFlipped([]);
        }, 800);
      }
    }
  };

  return (
    <div className="flex flex-col items-center justify-center h-full p-6 gap-4">
      <div className="flex items-center gap-4 text-sm text-[#b4b4b4]">
        <span>Movimientos: {moves}</span>
        <span>Pares: {matched}/6</span>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {cards.map((c, i) => (
          <button key={i} onClick={() => click(i)}
            className={`w-16 h-16 rounded-xl text-2xl transition-all duration-200 hover:scale-[1.02] active:scale-95 flex items-center justify-center border border-[rgba(255,255,255,0.06)] ${c.flipped || c.matched ? 'bg-[#3b3b3b]' : 'bg-[#2f2f2f] hover:bg-[#353535]'}`}>
            {(c.flipped || c.matched) ? c.emoji : '?'}
          </button>
        ))}
      </div>
      {matched === 6 && <div className="text-emerald-400 font-medium text-sm animate-bounce">¡Completado!</div>}
      <button onClick={init} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2f2f2f] text-[#b4b4b4] hover:bg-[#3b3b3b] hover:text-[#ececec] transition-all duration-150 hover:scale-105 active:scale-95 text-sm">
        <RotateCcw size={14} /> Nuevo juego
      </button>
    </div>
  );
};
