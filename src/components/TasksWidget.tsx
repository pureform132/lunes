import React, { useState } from 'react';
import { Task } from '../services/memory';
import { CheckCircle2, Circle, Trash2, X, Minus, Maximize2 } from 'lucide-react';
import { motion } from 'framer-motion';

interface Props {
  tasks: Task[];
  isVisible?: boolean;
  onClose?: () => void;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
  themeColor: string;
}

export const TasksWidget: React.FC<Props> = ({ tasks, isVisible = true, onClose, onToggle, onDelete, themeColor }) => {
  const [isMinimized, setIsMinimized] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [internalIsVisible, setInternalIsVisible] = useState(true);

  const currentlyVisible = isVisible && internalIsVisible;

  if (tasks.length === 0 || !currentlyVisible) return null;

  if (isMinimized) {
    return (
      <div 
        className="fixed bottom-6 right-6 w-12 h-12 bg-[var(--apple-glass)]/95 backdrop-blur-xl border border-[var(--apple-glass-border)] rounded-full shadow-2xl flex items-center justify-center cursor-pointer z-40 hover:scale-110 transition-transform"
        onClick={() => setIsMinimized(false)}
        style={{ borderColor: themeColor }}
      >
        <CheckCircle2 size={20} style={{ color: themeColor }} />
      </div>
    );
  }

  return (
    <motion.div 
      drag={!isFullscreen}
      dragMomentum={false}
      className={`${isFullscreen ? 'fixed inset-0 w-full h-full rounded-none' : 'absolute bottom-6 right-6 w-80 rounded-xl'} bg-[var(--apple-glass)]/95 backdrop-blur-xl border border-[var(--apple-glass-border)] shadow-2xl overflow-hidden flex flex-col z-40 animate-fade-in-scale`}
    >
      <div className="h-10 border-b border-[var(--apple-glass-border)] flex items-center px-4 shrink-0 bg-[var(--apple-glass-border)] justify-between cursor-grab active:cursor-grabbing">
        <div className="flex gap-2">
          <div 
            className="w-3 h-3 rounded-full bg-[#ff5f56] border border-[#e0443e] cursor-pointer hover:opacity-80 flex items-center justify-center group"
            onClick={() => {
              setInternalIsVisible(false);
              if (onClose) onClose();
            }}
          >
            <X size={8} className="text-black opacity-0 group-hover:opacity-100" />
          </div>
          <div 
            className="w-3 h-3 rounded-full bg-[#ffbd2e] border border-[#dea123] cursor-pointer hover:opacity-80 flex items-center justify-center group"
            onClick={() => setIsMinimized(true)}
          >
            <Minus size={8} className="text-black opacity-0 group-hover:opacity-100" />
          </div>
          <div 
            className="w-3 h-3 rounded-full bg-[#27c93f] border border-[#1aab29] cursor-pointer hover:opacity-80 flex items-center justify-center group"
            onClick={() => setIsFullscreen(!isFullscreen)}
          >
            <Maximize2 size={8} className="text-black opacity-0 group-hover:opacity-100" />
          </div>
        </div>
        <div className="flex-1 text-center text-[11px] font-medium text-[var(--apple-text)] uppercase tracking-wider px-4">
          Tareas y Hábitos
        </div>
        <div className="w-12"></div>
      </div>
      <div className={`p-2 overflow-y-auto ${isFullscreen ? 'flex-1' : 'max-h-64'}`}>
        {tasks.map(task => (
          <div key={task.id} className="flex items-center gap-3 p-2 hover:bg-white/5 rounded-lg group transition-colors">
            <button onClick={() => onToggle(task.id)} className="shrink-0">
              {task.completed ? (
                <CheckCircle2 size={18} style={{ color: themeColor }} />
              ) : (
                <Circle size={18} className="text-[var(--apple-text-muted)]" />
              )}
            </button>
            <span className={`flex-1 text-sm truncate ${task.completed ? 'line-through text-[var(--apple-text-muted)]' : 'text-[var(--apple-text)]'}`}>
              {task.title}
            </span>
            <span className="text-[9px] uppercase tracking-wider text-[var(--apple-text-muted)] px-2 py-0.5 rounded bg-white/5">
              {task.type}
            </span>
            <button onClick={() => onDelete(task.id)} className="opacity-0 group-hover:opacity-100 transition-opacity text-red-400 hover:text-red-500 shrink-0">
              <Trash2 size={14} />
            </button>
          </div>
        ))}
      </div>
    </motion.div>
  );
};
