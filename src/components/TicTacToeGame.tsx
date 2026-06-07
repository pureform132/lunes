import React, { useState } from 'react';
import { X, RotateCcw } from 'lucide-react';

interface Props {
  onClose: () => void;
  themeColor: string;
}

export const TicTacToeGame: React.FC<Props> = ({ onClose, themeColor }) => {
  const [board, setBoard] = useState<string[]>(Array(9).fill(''));
  const [turn, setTurn] = useState<'X' | 'O'>('X');
  const [winner, setWinner] = useState<string | null>(null);

  const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];

  const check = (b: string[]) => {
    for (const [a,bc,c] of lines) if (b[a] && b[a] === b[bc] && b[a] === b[c]) return b[a];
    if (b.every(v => v)) return 'draw';
    return null;
  };

  const click = (i: number) => {
    if (board[i] || winner) return;
    const nb = [...board]; nb[i] = turn;
    setBoard(nb);
    const w = check(nb);
    if (w) { setWinner(w); return; }
    setTurn(turn === 'X' ? 'O' : 'X');
  };

  const aiMove = () => {
    if (winner || turn !== 'O') return;
    const empty = board.map((v, i) => v === '' ? i : -1).filter(v => v >= 0);
    if (empty.length === 0) return;
    // Simple AI: try to win, then block
    for (const i of empty) {
      const nb = [...board]; nb[i] = 'O';
      if (check(nb) === 'O') { click(i); return; }
    }
    for (const i of empty) {
      const nb = [...board]; nb[i] = 'X';
      if (check(nb) === 'X') { click(i); return; }
    }
    click(empty[0]);
  };

  React.useEffect(() => { if (turn === 'O' && !winner) { const t = setTimeout(aiMove, 400); return () => clearTimeout(t); } }, [turn, winner]);

  const reset = () => { setBoard(Array(9).fill('')); setTurn('X'); setWinner(null); };

  return (
    <div className="flex flex-col items-center justify-center h-full p-6 gap-4">
      <div className="text-sm font-medium text-[#ececec]">
        {winner === 'draw' ? '¡Empate!' : winner ? `¡${winner} gana!` : `Turno: ${turn}`}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {board.map((v, i) => (
          <button key={i} onClick={() => click(i)}
            className="w-20 h-20 rounded-xl bg-[#2f2f2f] hover:bg-[#3b3b3b] text-3xl font-bold text-[#ececec] transition-all duration-150 hover:scale-[1.02] active:scale-95 border border-[rgba(255,255,255,0.06)] flex items-center justify-center"
            style={v === 'X' ? { color: themeColor } : v === 'O' ? { color: '#ff5f56' } : {}}>
            {v}
          </button>
        ))}
      </div>
      <button onClick={reset} className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2f2f2f] text-[#b4b4b4] hover:bg-[#3b3b3b] hover:text-[#ececec] transition-all duration-150 hover:scale-105 active:scale-95 text-sm">
        <RotateCcw size={14} /> Reiniciar
      </button>
    </div>
  );
};
