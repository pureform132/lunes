import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Chess, Move } from 'chess.js';
import { Chessboard } from 'react-chessboard';
import { 
  Maximize2, 
  Minimize2, 
  RefreshCw, 
  User, 
  Cpu, 
  Trophy, 
  Clock, 
  History as HistoryIcon,
  Activity,
  Terminal
} from 'lucide-react';
import { getBestMove } from '../utils/chessEngine';
import { motion, AnimatePresence } from 'framer-motion';

interface ChessWorkspaceProps {
  isHtmlFullscreen: boolean;
  setIsHtmlFullscreen: (val: boolean) => void;
  onClose: () => void;
  onAiMessage: (msg: string) => void;
}

const GOOD_MOVES_PHRASES = [
  "Interesante movimiento, pero no será suficiente.",
  "Veo lo que intentas hacer ahí.",
  "Un movimiento sólido, para un humano.",
  "No está mal, pero mi cálculo es superior.",
  "Estás jugando mejor de lo que esperaba.",
  "Curiosa elección. Veamos a dónde te lleva.",
  "Esa pieza no te salvará.",
  "Estás alargando lo inevitable.",
  "Buen intento, pero tengo 1500 de ELO por una razón."
];

const WIN_PHRASES = [
  "Jajaja, ¿eso es todo lo que tienes? Patético.",
  "Jaque mate. Mi superioridad es indiscutible. Jajaja.",
  "Otra victoria para la máquina. Deberías practicar más.",
  "Fue demasiado fácil. Jajajaja.",
  "Has sido derrotado. Acepta tu inferioridad."
];

const LOSE_PHRASES = [
  "Imposible... ¿Cómo has podido vencerme?",
  "Debo haber tenido un error de cálculo. Esto no quedará así.",
  "Has ganado esta vez, humano. Disfrútalo mientras puedas.",
  "Interesante... Has superado mis algoritmos."
];

export const ChessWorkspace: React.FC<ChessWorkspaceProps> = ({
  isHtmlFullscreen,
  setIsHtmlFullscreen,
  onClose,
  onAiMessage
}) => {
  const [game, setGame] = useState(new Chess());
  const [playerColor, setPlayerColor] = useState<'w' | 'b'>('w');
  const [isAiThinking, setIsAiThinking] = useState(false);
  const [gameStatus, setGameStatus] = useState<'playing' | 'won' | 'lost' | 'draw'>('playing');
  
  const usedPhrases = useRef<Set<string>>(new Set());

  const speak = useCallback((text: string) => {
    onAiMessage(text);
  }, [onAiMessage]);

  const getRandomPhrase = useCallback((phrases: string[]) => {
    const available = phrases.filter(p => !usedPhrases.current.has(p));
    if (available.length === 0) {
      usedPhrases.current.clear();
      return phrases[Math.floor(Math.random() * phrases.length)];
    }
    const phrase = available[Math.floor(Math.random() * available.length)];
    usedPhrases.current.add(phrase);
    return phrase;
  }, []);

  const makeAiMove = useCallback(() => {
    if (game.isGameOver() || game.turn() === playerColor) return;

    setIsAiThinking(true);
    
    setTimeout(() => {
      const bestMove = getBestMove(game, 3);
      
      if (bestMove) {
        const gameCopy = new Chess(game.fen());
        gameCopy.move(bestMove);
        setGame(gameCopy);
        
        if (Math.random() < 0.3 && !gameCopy.isGameOver()) {
          speak(getRandomPhrase(GOOD_MOVES_PHRASES));
        }
      }
      setIsAiThinking(false);
    }, 500);
  }, [game, playerColor, speak, getRandomPhrase]);

  useEffect(() => {
    if (game.turn() !== playerColor && !game.isGameOver()) {
      makeAiMove();
    }
  }, [game, playerColor, makeAiMove]);

  useEffect(() => {
    if (game.isGameOver() && gameStatus === 'playing') {
      if (game.isCheckmate()) {
        if (game.turn() === playerColor) {
          setGameStatus('lost');
          speak(getRandomPhrase(WIN_PHRASES));
        } else {
          setGameStatus('won');
          speak(getRandomPhrase(LOSE_PHRASES));
        }
      } else {
        setGameStatus('draw');
        speak("Un empate. Qué decepción para ambos.");
      }
    }
  }, [game, gameStatus, playerColor, speak, getRandomPhrase]);

  const onDrop = ({ sourceSquare, targetSquare }: { sourceSquare: string, targetSquare: string | null }) => {
    if (!targetSquare || game.turn() !== playerColor || game.isGameOver()) return false;

    try {
      const gameCopy = new Chess(game.fen());
      const move = gameCopy.move({
        from: sourceSquare,
        to: targetSquare,
        promotion: 'q',
      });

      if (move === null) return false;
      
      setGame(gameCopy);
      return true;
    } catch (e) {
      return false;
    }
  };

  const resetGame = () => {
    setGame(new Chess());
    setGameStatus('playing');
    usedPhrases.current.clear();
    speak("Iniciando nueva partida. Prepárate para perder.");
  };

  const toggleColor = () => {
    setPlayerColor(prev => prev === 'w' ? 'b' : 'w');
    resetGame();
  };

  return (
    <div className={`w-full h-full flex flex-col bg-[#050505] rounded-xl overflow-hidden border border-[#1A1A1A] shadow-2xl relative font-sans animate-fade-in-scale ${isHtmlFullscreen ? 'fixed inset-0 z-[100]' : ''}`}>
      {/* Header - Mission Control Style */}
      <div className="h-14 border-b border-[#1A1A1A] flex items-center px-6 shrink-0 bg-[#0A0A0A] justify-between shadow-xl">
        <div className="flex items-center gap-4">
          <div className="flex gap-2">
            <button onClick={onClose} className="w-3 h-3 rounded-full bg-[#FF5F56] hover:brightness-110 transition-all" />
            <button className="w-3 h-3 rounded-full bg-[#FFBD2E] hover:brightness-110 transition-all" />
            <button onClick={() => setIsHtmlFullscreen(!isHtmlFullscreen)} className="w-3 h-3 rounded-full bg-[#27C93F] hover:brightness-110 transition-all" />
          </div>
          <div className="h-4 w-[1px] bg-[#1A1A1A]" />
          <div className="flex items-center gap-2">
            <Terminal size={14} className="text-[var(--apple-text)]" />
            <h1 className="text-[var(--apple-text)] font-bold tracking-[0.2em] text-[10px] uppercase">L.U.N.E.S Strategic Command</h1>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="hidden sm:flex items-center gap-2 px-3 py-1 bg-[#1A1A1A] rounded-full border border-[#2A2A2A]">
            <Clock size={12} className="text-[var(--apple-text-muted)]" />
            <span className="text-[var(--apple-text-muted)] text-[10px] font-mono tracking-wider">SYS_TIME: {new Date().toLocaleTimeString()}</span>
          </div>
          <button 
            onClick={resetGame}
            className="glass-icon-container w-8 h-8 rounded-full"
            title="Reiniciar Partida"
          >
            <RefreshCw size={14} className="glass-icon" />
          </button>
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        {/* Left Sidebar - Stats & History (Visible on large screens) */}
        <div className="w-64 border-r border-[#1A1A1A] bg-[#080808] flex flex-col p-6 gap-8 hidden lg:flex">
          <section>
            <div className="flex items-center gap-2 mb-4">
              <Activity size={14} className="text-[var(--apple-text-muted)]" />
              <h2 className="text-[var(--apple-text-muted)] text-[10px] uppercase tracking-[0.2em] font-bold">Estado del Sistema</h2>
            </div>
            <div className="space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-[#3A3A3A] text-[10px] uppercase">Motor AI</span>
                <span className="text-emerald-500 text-[10px] font-mono">ONLINE</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-[#3A3A3A] text-[10px] uppercase">Dificultad</span>
                <span className="text-[var(--apple-text)] text-[10px] font-mono">1500 ELO</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-[#3A3A3A] text-[10px] uppercase">Turno</span>
                <span className="text-[var(--apple-text)] text-[10px] font-mono">{game.turn() === 'w' ? 'BLANCAS' : 'NEGRAS'}</span>
              </div>
            </div>
          </section>

          <section className="flex-1 flex flex-col overflow-hidden">
            <div className="flex items-center gap-2 mb-4">
              <HistoryIcon size={14} className="text-[var(--apple-text-muted)]" />
              <h2 className="text-[var(--apple-text-muted)] text-[10px] uppercase tracking-[0.2em] font-bold">Registro de Movimientos</h2>
            </div>
            <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar space-y-1">
              {game.history().map((move, i) => (
                <div key={i} className="flex items-center gap-3 py-1 border-b border-[#1A1A1A]/50">
                  <span className="text-[#3A3A3A] text-[10px] font-mono w-6">{Math.floor(i/2) + 1}.</span>
                  <span className="text-[var(--apple-text)] text-[11px] font-mono">{move}</span>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Main Board Area */}
        <div className="flex-1 bg-[#050505] flex flex-col items-center justify-center p-4 sm:p-8 relative">
          {/* Background Grid Accent */}
          <div className="absolute inset-0 opacity-[0.03] pointer-events-none" style={{
            backgroundImage: 'radial-gradient(var(--apple-text) 1px, transparent 1px)',
            backgroundSize: '30px 30px'
          }} />

          <div className="w-full max-w-[600px] flex flex-col gap-4 sm:gap-6 z-10">
            {/* Opponent Card */}
            <div className="flex items-center justify-between p-3 sm:p-4 bg-[#0A0A0A] border border-[#1A1A1A] rounded-lg shadow-2xl">
              <div className="flex items-center gap-3 sm:gap-4">
                <div className="w-10 h-10 sm:w-12 sm:h-12 rounded bg-[#1A1A1A] flex items-center justify-center border border-[#2A2A2A] relative overflow-hidden">
                  <Cpu size={20} className="text-[var(--apple-text)] z-10" />
                  <div className="absolute inset-0 bg-gradient-to-br from-[var(--apple-text)]/10 to-transparent" />
                </div>
                <div>
                  <div className="text-[var(--apple-text)] font-bold text-xs sm:text-sm tracking-[0.1em] uppercase">L.U.N.E.S AI</div>
                  <div className="text-[var(--apple-text-muted)] text-[8px] sm:text-[10px] tracking-widest uppercase">Deep Learning Engine</div>
                </div>
              </div>
              <AnimatePresence>
                {isAiThinking && (
                  <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex gap-1"
                  >
                    {[0, 1, 2].map(i => (
                      <motion.div
                        key={i}
                        animate={{ scale: [1, 1.5, 1], opacity: [0.3, 1, 0.3] }}
                        transition={{ repeat: Infinity, duration: 1, delay: i * 0.2 }}
                        className="w-1.5 h-1.5 bg-[var(--apple-text)] rounded-full"
                      />
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* The Board - Redesigned for Maximum Visibility */}
            <div className="aspect-square w-full relative group">
              <div className="absolute -inset-2 sm:-inset-4 bg-gradient-to-br from-[var(--apple-text)]/5 to-transparent rounded-2xl blur-2xl opacity-50" />
              <div className="relative w-full h-full rounded-lg overflow-hidden border-[6px] sm:border-[10px] border-[#0A0A0A] shadow-[0_0_50px_rgba(0,0,0,0.5)]">
                <Chessboard 
                  key={game.fen()}
                  options={{
                    id: "LunesBoard",
                    position: game.fen(),
                    onPieceDrop: onDrop,
                    boardOrientation: playerColor === 'w' ? 'white' : 'black',
                    darkSquareStyle: { backgroundColor: '#1A110E' },
                    lightSquareStyle: { backgroundColor: 'var(--apple-text)' },
                    animationDurationInMs: 300,
                    showNotation: true,
                    allowDragging: true,
                    boardStyle: {
                      width: '100%',
                      height: '100%',
                      aspectRatio: '1/1'
                    }
                  }}
                />
                
                {/* Game Over Overlay */}
                <AnimatePresence>
                  {gameStatus !== 'playing' && (
                    <motion.div 
                      initial={{ opacity: 0, backdropFilter: 'blur(0px)' }}
                      animate={{ opacity: 1, backdropFilter: 'blur(8px)' }}
                      className="absolute inset-0 bg-black/70 flex items-center justify-center z-50 p-8"
                    >
                      <motion.div 
                        initial={{ scale: 0.9, y: 20 }}
                        animate={{ scale: 1, y: 0 }}
                        className="bg-[#0A0A0A] border border-[#1A1A1A] p-6 sm:p-10 rounded-2xl text-center shadow-[0_0_100px_rgba(207,157,123,0.1)] max-w-xs sm:max-w-md"
                      >
                        <Trophy size={40} className={`mx-auto mb-4 sm:mb-6 ${gameStatus === 'won' ? 'text-emerald-500' : 'text-[var(--apple-text-muted)]'}`} />
                        <h2 className="text-2xl sm:text-4xl font-black text-white mb-2 uppercase tracking-tighter italic">
                          {gameStatus === 'won' ? 'Dominación' : gameStatus === 'lost' ? 'Aniquilación' : 'Punto Muerto'}
                        </h2>
                        <p className="text-[var(--apple-text-muted)] mb-6 sm:mb-8 tracking-[0.3em] uppercase text-[8px] sm:text-[10px] font-bold">
                          {gameStatus === 'won' ? 'Has superado el límite de la máquina' : gameStatus === 'lost' ? 'La lógica ha prevalecido' : 'Simetría perfecta'}
                        </p>
                        <button 
                          onClick={resetGame}
                          className="w-full py-3 sm:py-4 bg-[var(--apple-text)] hover:bg-[#E5B08C] text-black font-black tracking-widest uppercase transition-all transform hover:scale-[1.02] active:scale-95 rounded-lg italic text-xs sm:text-sm"
                        >
                          Reiniciar Ciclo
                        </button>
                      </motion.div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* Player Card */}
            <div className="flex items-center justify-between p-3 sm:p-4 bg-[#0A0A0A] border border-[#1A1A1A] rounded-lg shadow-2xl">
              <div className="flex items-center gap-3 sm:gap-4">
                <div className="w-10 h-10 sm:w-12 sm:h-12 rounded bg-[#1A1A1A] flex items-center justify-center border border-[#2A2A2A]">
                  <User size={20} className="text-[var(--apple-text-muted)]" />
                </div>
                <div>
                  <div className="text-white font-bold text-xs sm:text-sm tracking-[0.1em] uppercase">Sujeto de Prueba</div>
                  <div className="text-[#3A3A3A] text-[8px] sm:text-[10px] tracking-widest uppercase">Operador Humano</div>
                </div>
              </div>
              <button 
                onClick={toggleColor} 
                className="px-2 sm:px-3 py-1 sm:py-1.5 bg-[#1A1A1A] hover:bg-[#2A2A2A] border border-[#2A2A2A] text-[var(--apple-text-muted)] text-[8px] sm:text-[10px] font-bold uppercase tracking-widest rounded transition-all"
              >
                Cambiar Bando
              </button>
            </div>
          </div>
        </div>
      </div>
      
      {/* Mobile Sidebar Toggle (Optional, but let's keep it simple) */}
      <div className="lg:hidden h-8 border-t border-[#1A1A1A] bg-[#0A0A0A] flex items-center justify-center">
        <span className="text-[#3A3A3A] text-[8px] uppercase tracking-widest">Desliza para ver historial</span>
      </div>
    </div>
  );
};

