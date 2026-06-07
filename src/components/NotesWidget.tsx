import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Plus, Trash2, Edit2, Check, StickyNote, Minus, Maximize2, AlignLeft } from 'lucide-react';
import { Note, getNotes, saveNotes } from '../services/notes';

interface NotesWidgetProps {
  isVisible: boolean;
  onClose: () => void;
  themeColor: string;
}

export function NotesWidget({ isVisible, onClose, themeColor }: NotesWidgetProps) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [internalIsVisible, setInternalIsVisible] = useState(true);

  useEffect(() => {
    if (isVisible) {
      setInternalIsVisible(true);
      setIsMinimized(false);
      setNotes(getNotes());
    }
  }, [isVisible]);

  const currentlyVisible = isVisible && internalIsVisible;

  const handleSaveNotes = (newNotes: Note[]) => {
    saveNotes(newNotes);
    setNotes(newNotes);
  };

  const handleAddNote = () => {
    const newNote: Note = {
      id: crypto.randomUUID(),
      content: 'Nueva nota...',
      createdAt: new Date().toISOString()
    };
    handleSaveNotes([newNote, ...notes]);
    startEditing(newNote.id, newNote.content);
  };

  const handleDeleteNote = (id: string) => {
    handleSaveNotes(notes.filter(n => n.id !== id));
  };

  const startEditing = (id: string, content: string) => {
    setEditingId(id);
    setEditContent(content);
  };

  const saveEdit = () => {
    if (editingId) {
      handleSaveNotes(
        notes.map(n => n.id === editingId ? { ...n, content: editContent } : n)
      );
      setEditingId(null);
    }
  };

  if (!currentlyVisible) return null;

  if (isMinimized) {
    return (
      <div 
        className="fixed right-6 w-12 h-12 bg-black/60 backdrop-blur-xl border border-white/10 rounded-full shadow-2xl flex items-center justify-center cursor-pointer z-[100] hover:scale-110 transition-transform"
        onClick={() => setIsMinimized(false)}
        style={{ bottom: "80px", borderColor: themeColor }}
      >
        <StickyNote size={20} style={{ color: themeColor }} />
      </div>
    );
  }

  return (
    <AnimatePresence>
      <motion.div
        drag={!isFullscreen}
        dragMomentum={false}
        initial={{ opacity: 0, scale: 0.95 }}
        animate={isFullscreen ? 
          { opacity: 1, scale: 1, y: 0, x: 0, top: 0, left: 0, width: "100vw", height: "100vh", borderRadius: 0 } : 
          { opacity: 1, scale: 1, y: 0, x: 0, top: "15vh", left: "20vw", width: "400px", height: "600px", borderRadius: 32 }
        }
        exit={{ opacity: 0, scale: 0.95 }}
        transition={{ type: "spring", stiffness: 300, damping: 30 }}
        className="fixed z-[100] flex flex-col overflow-hidden bg-black/95 backdrop-blur-3xl border border-white/10 shadow-[0_0_80px_rgba(0,0,0,0.8)]"
        style={{ position: isFullscreen ? 'fixed' : 'absolute', minWidth: isFullscreen ? '100vw' : '400px', top: "15vh", left: "20vw" }}
      >
        {/* Subtle background glow */}
        <div className="absolute top-[-20%] left-[-10%] w-[50%] h-[50%] rounded-full blur-[120px] opacity-20 pointer-events-none" style={{ backgroundColor: themeColor }} />

        {/* MacOS Style Window Controls */}
        <div className="h-14 border-b border-white/10 flex items-center px-6 shrink-0 justify-between bg-white/[0.02] cursor-grab active:cursor-grabbing hover:bg-white/[0.05] transition-colors">
          <div className="flex gap-2.5" onPointerDown={(e) => e.stopPropagation()}>
            <div 
              className="w-3.5 h-3.5 rounded-full bg-[#ff5f56] border border-[#ff5f56]/50 cursor-pointer hover:bg-[#ff5f56]/80 flex items-center justify-center group transition-colors"
              onClick={() => {
                setInternalIsVisible(false);
                onClose();
              }}
            >
              <X size={10} className="text-black opacity-0 group-hover:opacity-100" />
            </div>
            <div 
              className="w-3.5 h-3.5 rounded-full bg-[#ffbd2e] border border-[#ffbd2e]/50 cursor-pointer hover:bg-[#ffbd2e]/80 flex items-center justify-center group transition-colors"
              onClick={() => setIsMinimized(true)}
            >
              <Minus size={10} className="text-black opacity-0 group-hover:opacity-100" />
            </div>
            <div 
              className="w-3.5 h-3.5 rounded-full bg-[#27c93f] border border-[#27c93f]/50 cursor-pointer hover:bg-[#27c93f]/80 flex items-center justify-center group transition-colors"
              onClick={() => setIsFullscreen(!isFullscreen)}
            >
              <Maximize2 size={10} className="text-black opacity-0 group-hover:opacity-100" />
            </div>
          </div>
          
          <div className="flex items-center gap-2 text-white/60 bg-white/5 px-4 py-1.5 rounded-full text-xs font-semibold tracking-wide border border-white/5 shadow-inner">
            <StickyNote size={14} className="opacity-70" />
            <span>NOTAS RÁPIDAS</span>
          </div>
          
          <button 
            onClick={handleAddNote}
            className="p-1.5 rounded-lg hover:bg-white/10 text-white/70 hover:text-white transition-colors"
          >
            <Plus size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4 custom-scrollbar relative z-10">
          {notes.length === 0 ? (
             <div className="text-center py-20 border border-dashed border-white/10 rounded-3xl bg-white/[0.01] flex flex-col items-center justify-center space-y-4">
               <div className="w-16 h-16 rounded-full bg-white/5 flex items-center justify-center mb-2">
                 <StickyNote size={24} className="text-white/20" />
               </div>
               <p className="text-white/60 font-medium">No hay notas</p>
               <button 
                 onClick={handleAddNote}
                 className="px-6 py-2 rounded-full border border-white/10 text-white/70 hover:bg-white/5 transition-colors text-sm"
               >
                 Añadir la primera
               </button>
             </div>
          ) : (
            notes.map((note) => (
              <motion.div 
                key={note.id} 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="group relative flex flex-col gap-3 p-5 rounded-[1.2rem] border border-white/[0.05] bg-gradient-to-br from-white/[0.03] to-white/[0.01] hover:from-white/[0.06] hover:to-white/[0.02] hover:border-white/10 transition-all duration-300 hover:shadow-xl overflow-hidden"
              >
                <div className="absolute top-0 left-0 w-1 h-full opacity-50 group-hover:opacity-100 transition-opacity" style={{ backgroundColor: themeColor }} />
                
                {editingId === note.id ? (
                  <div className="flex flex-col gap-3 w-full">
                    <textarea
                      autoFocus
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      className="w-full bg-black/40 text-white text-base leading-relaxed rounded-xl p-4 border border-white/10 focus:border-white/30 focus:outline-none focus:bg-black/60 resize-none min-h-[120px] transition-all"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={saveEdit}
                        style={{ backgroundColor: themeColor }}
                        className="flex items-center gap-2 px-5 py-2 rounded-xl text-white font-bold tracking-wide shadow-lg hover:brightness-110 active:scale-95 transition-all text-sm"
                      >
                        <Check size={16} />
                        Guardar
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="text-white/80 text-base leading-relaxed whitespace-pre-wrap pr-8 font-medium">
                      {note.content}
                    </div>
                    
                    <div className="absolute top-4 right-3 flex flex-col gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={() => startEditing(note.id, note.content)}
                        className="p-2 hover:bg-white/10 rounded-xl text-white/50 hover:text-white transition-colors backdrop-blur-md border border-transparent hover:border-white/10"
                        title="Editar"
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        onClick={() => handleDeleteNote(note.id)}
                        className="p-2 hover:bg-red-500/20 rounded-xl text-white/50 hover:text-red-400 transition-colors backdrop-blur-md border border-transparent hover:border-red-500/20"
                        title="Eliminar"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                    
                    <div className="flex items-center justify-between mt-2 pt-3 border-t border-white/[0.05]">
                      <div className="text-[11px] text-white/30 font-medium tracking-wide uppercase">
                        {new Date(note.createdAt).toLocaleDateString()}
                      </div>
                      <div className="text-[11px] text-white/30 font-medium tracking-wide uppercase">
                        {new Date(note.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>
                  </>
                )}
              </motion.div>
            ))
          )}
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
