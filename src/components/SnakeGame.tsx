import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion } from 'framer-motion';
import { X, Trophy, Play, RotateCcw } from 'lucide-react';

type Point = { x: number; y: number };

const GRID_SIZE = 20;
const CELL_SIZE = 20; // 20x20 pixels
const INITIAL_SPEED = 150;

export function SnakeGame({ onClose, themeColor }: { onClose: () => void, themeColor: string }) {
  const [snake, setSnake] = useState<Point[]>([{ x: 10, y: 10 }]);
  const [food, setFood] = useState<Point>({ x: 15, y: 15 });
  const [direction, setDirection] = useState<Point>({ x: 1, y: 0 });
  const [gameOver, setGameOver] = useState(false);
  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  
  const directionRef = useRef(direction);
  const gameLoopRef = useRef<number | null>(null);

  const resetGame = () => {
    setSnake([{ x: 10, y: 10 }]);
    setDirection({ x: 1, y: 0 });
    directionRef.current = { x: 1, y: 0 };
    setScore(0);
    setGameOver(false);
    spawnFood();
    setIsPlaying(true);
  };

  const spawnFood = useCallback(() => {
    let newFood: Point;
    while (true) {
      newFood = {
        x: Math.floor(Math.random() * GRID_SIZE),
        y: Math.floor(Math.random() * GRID_SIZE)
      };
      // eslint-disable-next-line no-loop-func
      if (!snake.some(segment => segment.x === newFood.x && segment.y === newFood.y)) {
        break;
      }
    }
    setFood(newFood);
  }, [snake]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isPlaying || gameOver) return;
      
      switch (e.key) {
        case 'ArrowUp':
        case 'w':
        case 'W':
          if (directionRef.current.y !== 1) directionRef.current = { x: 0, y: -1 };
          break;
        case 'ArrowDown':
        case 's':
        case 'S':
          if (directionRef.current.y !== -1) directionRef.current = { x: 0, y: 1 };
          break;
        case 'ArrowLeft':
        case 'a':
        case 'A':
          if (directionRef.current.x !== 1) directionRef.current = { x: -1, y: 0 };
          break;
        case 'ArrowRight':
        case 'd':
        case 'D':
          if (directionRef.current.x !== -1) directionRef.current = { x: 1, y: 0 };
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPlaying, gameOver]);

  useEffect(() => {
    if (!isPlaying || gameOver) return;

    const moveSnake = () => {
      setSnake(prevSnake => {
        const head = prevSnake[0];
        const newHead = {
          x: head.x + directionRef.current.x,
          y: head.y + directionRef.current.y
        };

        // Wall Collision
        if (
          newHead.x < 0 ||
          newHead.x >= GRID_SIZE ||
          newHead.y < 0 ||
          newHead.y >= GRID_SIZE
        ) {
          setGameOver(true);
          return prevSnake;
        }

        // Self Collision
        if (prevSnake.some(segment => segment.x === newHead.x && segment.y === newHead.y)) {
          setGameOver(true);
          return prevSnake;
        }

        const newSnake = [newHead, ...prevSnake];

        // Food Collision
        if (newHead.x === food.x && newHead.y === food.y) {
          setScore(s => {
            const newScore = s + 10;
            if (newScore > highScore) setHighScore(newScore);
            return newScore;
          });
          spawnFood();
        } else {
          newSnake.pop();
        }

        return newSnake;
      });
    };

    const speed = Math.max(50, INITIAL_SPEED - Math.floor(score / 30) * 10);
    gameLoopRef.current = window.setInterval(moveSnake, speed);

    return () => {
      if (gameLoopRef.current) clearInterval(gameLoopRef.current);
    };
  }, [isPlaying, gameOver, food, score, highScore, spawnFood]);

  return (
    <motion.div 
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.9 }}
      className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-[var(--apple-glass)]/95 backdrop-blur-xl border border-[var(--apple-glass-border)] rounded-2xl shadow-2xl p-6 z-50 flex flex-col items-center select-none"
    >
      <button 
        onClick={onClose}
        className="absolute top-3 right-3 p-1.5 hover:bg-[var(--apple-glass-border)] rounded-full text-[var(--apple-text-muted)] hover:text-[var(--apple-text)] transition-colors"
      >
        <X size={16} />
      </button>

      <div className="flex w-full justify-between items-end mb-4 px-2">
        <div>
          <div className="text-[10px] uppercase font-mono text-[var(--apple-text-muted)] tracking-widest mb-1">Puntuación</div>
          <div className="text-2xl font-mono" style={{ color: themeColor }}>{score.toString().padStart(4, '0')}</div>
        </div>
        <div className="text-right flex items-center gap-2">
          <Trophy size={14} className="text-[#f5a623]" />
          <span className="font-mono text-[var(--apple-text-muted)]">{highScore.toString().padStart(4, '0')}</span>
        </div>
      </div>

      <div 
        className="relative bg-black/40 border border-[var(--apple-glass-border)] rounded-lg overflow-hidden flex items-center justify-center cursor-crosshair"
        style={{ 
          width: GRID_SIZE * CELL_SIZE, 
          height: GRID_SIZE * CELL_SIZE,
          boxShadow: `inset 0 0 20px rgba(0,0,0,0.5)`
        }}
      >
        {!isPlaying ? (
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex flex-col items-center justify-center z-10 p-6 text-center">
            <h3 className="text-xl font-bold mb-2 tracking-widest" style={{ color: themeColor }}>SNAKE.EXE</h3>
            <p className="text-xs text-[var(--apple-text-muted)] mb-6">Secuencia de entretenimiento activada</p>
            <button 
              onClick={resetGame}
              className="flex items-center gap-2 px-6 py-3 rounded-full text-white font-medium hover:scale-105 transition-transform"
              style={{ backgroundColor: themeColor }}
            >
              <Play size={18} fill="currentColor" /> INICIAR
            </button>
          </div>
        ) : gameOver ? (
          <div className="absolute inset-0 bg-red-900/40 backdrop-blur-sm flex flex-col items-center justify-center z-10 p-6 text-center border-2 border-red-500/50">
            <h3 className="text-2xl font-bold mb-2 text-red-400">FIN DEL JUEGO</h3>
            <p className="text-sm text-red-200/80 font-mono mb-6">PUNTUACIÓN: {score}</p>
            <button 
              onClick={resetGame}
              className="flex items-center gap-2 px-6 py-3 rounded-full text-white font-medium hover:scale-105 transition-transform bg-white/10 hover:bg-white/20 border border-white/20"
            >
              <RotateCcw size={18} /> REINTENTAR
            </button>
          </div>
        ) : null}

        {/* Food */}
        <div 
          className="absolute rounded-full"
          style={{
            width: CELL_SIZE - 4,
            height: CELL_SIZE - 4,
            left: food.x * CELL_SIZE + 2,
            top: food.y * CELL_SIZE + 2,
            backgroundColor: '#ff3b30',
            boxShadow: '0 0 10px #ff3b30'
          }}
        />

        {/* Snake */}
        {snake.map((segment, index) => {
          const isHead = index === 0;
          return (
            <div 
              key={`${segment.x}-${segment.y}-${index}`}
              className={`absolute ${isHead ? 'rounded-md z-10' : 'rounded-sm'}`}
              style={{
                width: CELL_SIZE - (isHead ? 2 : 4),
                height: CELL_SIZE - (isHead ? 2 : 4),
                left: segment.x * CELL_SIZE + (isHead ? 1 : 2),
                top: segment.y * CELL_SIZE + (isHead ? 1 : 2),
                backgroundColor: isHead ? themeColor : `${themeColor}aa`,
                border: isHead ? 'none' : '1px solid rgba(0,0,0,0.2)'
              }}
            />
          );
        })}
      </div>
      
      <div className="mt-4 text-[10px] text-[var(--apple-text-muted)] text-center">
        Usa WASD o las flechas para moverte
      </div>
    </motion.div>
  );
}
