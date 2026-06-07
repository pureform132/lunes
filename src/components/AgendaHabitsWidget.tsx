import React, { useState, useEffect } from 'react';
import { Calendar as CalendarIcon, Clock, X, Minus, Maximize2, Flag, Bell, AlignLeft, CalendarDays, Trash2, Plus, Check } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { CalendarEvent, getEvents, saveEvents } from '../services/agenda';

interface Props {
  isVisible?: boolean;
  onClose?: () => void;
  themeColor: string;
}

export const AgendaHabitsWidget: React.FC<Props> = ({ isVisible = false, onClose, themeColor }) => {
  const [isMinimized, setIsMinimized] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [internalIsVisible, setInternalIsVisible] = useState(true);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const [viewMode, setViewMode] = useState<'list'|'calendar'>('list');
  const [currentMonth, setCurrentMonth] = useState(new Date());
  
  // Form state
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newDate, setNewDate] = useState(new Date().toISOString().split('T')[0]);
  const [newTime, setNewTime] = useState('12:00');

  useEffect(() => {
    const loadData = () => {
      setEvents(getEvents().sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)));
    };
    loadData();
    const interval = setInterval(loadData, 2000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (isVisible) {
      setInternalIsVisible(true);
      setIsMinimized(false);
    }
  }, [isVisible]);

  const currentlyVisible = isVisible && internalIsVisible;

  if (!currentlyVisible) return null;

  const handleDelete = (id: string) => {
    const evts = getEvents().filter(e => e.id !== id);
    saveEvents(evts);
    setEvents(evts.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)));
  };

  const handleCreate = () => {
    if (!newTitle.trim()) return;
    const evts = getEvents();
    evts.push({
      id: Math.random().toString(36).substring(7),
      title: newTitle,
      description: newDesc,
      date: newDate,
      time: newTime
    });
    saveEvents(evts);
    setEvents(evts.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)));
    setIsAdding(false);
    setNewTitle('');
    setNewDesc('');
  };

  if (isMinimized) {
    return (
      <div 
        className="fixed bottom-6 right-6 w-12 h-12 bg-black/60 backdrop-blur-xl border border-white/10 rounded-full shadow-2xl flex items-center justify-center cursor-pointer z-[100] hover:scale-110 transition-transform"
        onClick={() => setIsMinimized(false)}
        style={{ borderColor: themeColor }}
      >
        <CalendarDays size={20} style={{ color: themeColor }} />
      </div>
    );
  }

  // Format events by date
  const eventsByDate = events.reduce((acc, event) => {
    if (!acc[event.date]) acc[event.date] = [];
    acc[event.date].push(event);
    return acc;
  }, {} as Record<string, CalendarEvent[]>);

  const dates = Object.keys(eventsByDate).sort();

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-6 py-4 border-b border-[rgba(255,255,255,0.06)] shrink-0">
        <div className="flex items-center gap-2 text-white/60 bg-white/5 px-4 py-1.5 rounded-full text-xs font-semibold tracking-wide border border-white/5">
          <CalendarIcon size={14} className="opacity-70" />
          <span>AGENDA PERSONAL</span>
        </div>
        <button onClick={() => { setInternalIsVisible(false); if (onClose) onClose(); }} className="p-2 rounded-lg hover:bg-[#2f2f2f] text-[#8e8e8e] hover:text-[#ececec] transition-all duration-150 hover:scale-105 active:scale-95">
          <X size={16} />
        </button>
      </div>
      
      <div className="flex-1 overflow-y-auto no-scrollbar pb-24 relative z-10">
          <div className="max-w-3xl mx-auto px-8 pt-20">
            <div className="flex justify-between items-end mb-10">
              <div>
                <motion.div 
                  initial={{ rotate: -10, scale: 0.8 }} 
                  animate={{ rotate: 0, scale: 1 }} 
                  transition={{ type: "spring", stiffness: 200, damping: 15 }}
                  className="text-7xl mb-6 filter drop-shadow-2xl"
                >
                  🗓️
                </motion.div>
                <h1 className="text-5xl font-extrabold text-transparent bg-clip-text bg-gradient-to-br from-white to-white/60 tracking-tight mb-3">
                  Mi Agenda
                </h1>
                <p className="text-white/40 text-lg font-medium tracking-wide">Gestionada por automatización L.U.N.E.S.</p>
              </div>
              <div className="flex flex-col md:flex-row items-end md:items-center gap-4">
                <div className="flex bg-white/5 p-1 rounded-2xl border border-white/10">
                  <button onClick={() => setViewMode('list')} className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${viewMode === 'list' ? 'bg-white/10 text-white shadow-lg' : 'text-white/40 hover:text-white/80'}`}>Lista</button>
                  <button onClick={() => setViewMode('calendar')} className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all ${viewMode === 'calendar' ? 'bg-white/10 text-white shadow-lg' : 'text-white/40 hover:text-white/80'}`}>Mes</button>
                </div>
                <button 
                  onClick={() => setIsAdding(!isAdding)}
                style={{ backgroundColor: isAdding ? 'transparent' : themeColor, color: isAdding ? '#fff' : '#fff', border: isAdding ? '1px solid rgba(255,255,255,0.2)' : '1px solid transparent' }}
                className="flex items-center gap-2 px-5 py-2.5 rounded-2xl text-sm font-semibold shadow-lg hover:scale-105 active:scale-95 transition-all"
              >
                  {isAdding ? <X size={16} /> : <Plus size={16} />}
                  {isAdding ? 'Cancelar' : 'Nuevo Evento'}
                </button>
              </div>
            </div>

            {isAdding && (
              <motion.div 
                initial={{ opacity: 0, y: -20, scale: 0.98 }} 
                animate={{ opacity: 1, y: 0, scale: 1 }} 
                exit={{ opacity: 0, y: -10, scale: 0.98 }}
                className="mb-14 p-8 rounded-[2rem] border border-white/5 bg-gradient-to-b from-white/[0.05] to-black/50 backdrop-blur-md shadow-2xl relative overflow-hidden"
              >
                <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-white/20 to-transparent" />
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                  <div>
                    <label className="text-[11px] text-white/40 uppercase tracking-[0.2em] font-bold mb-3 block">Título</label>
                    <input 
                      type="text" 
                      value={newTitle} 
                      onChange={e => setNewTitle(e.target.value)} 
                      placeholder="Ej. Reunión con equipo" 
                      className="w-full bg-black/40 border border-white/10 rounded-2xl px-5 py-3.5 text-white placeholder-white/20 focus:outline-none focus:border-white/30 focus:bg-black/60 transition-all font-medium text-lg"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-[11px] text-white/40 uppercase tracking-[0.2em] font-bold mb-3 block">Fecha</label>
                      <input 
                        type="date" 
                        value={newDate} 
                        onChange={e => setNewDate(e.target.value)} 
                        className="w-full bg-black/40 border border-white/10 rounded-2xl px-5 py-3.5 text-white focus:outline-none focus:border-white/30 focus:bg-black/60 transition-all font-medium"
                        style={{ colorScheme: 'dark' }}
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-white/40 uppercase tracking-[0.2em] font-bold mb-3 block">Hora</label>
                      <input 
                        type="time" 
                        value={newTime} 
                        onChange={e => setNewTime(e.target.value)} 
                        className="w-full bg-black/40 border border-white/10 rounded-2xl px-5 py-3.5 text-white focus:outline-none focus:border-white/30 focus:bg-black/60 transition-all font-medium"
                        style={{ colorScheme: 'dark' }}
                      />
                    </div>
                  </div>
                </div>
                <div className="mb-6">
                  <label className="text-[11px] text-white/40 uppercase tracking-[0.2em] font-bold mb-3 block">Descripción</label>
                  <textarea 
                    value={newDesc} 
                    onChange={e => setNewDesc(e.target.value)} 
                    placeholder="Detalles adicionales (opcional)..." 
                    className="w-full bg-black/40 border border-white/10 rounded-2xl px-5 py-4 text-white placeholder-white/20 focus:outline-none focus:border-white/30 focus:bg-black/60 transition-all resize-none min-h-[120px] font-medium leading-relaxed"
                  />
                </div>
                <div className="flex justify-end pt-2">
                  <button 
                    disabled={!newTitle.trim()}
                    onClick={handleCreate}
                    style={{ backgroundColor: themeColor }}
                    className="flex items-center gap-2 px-8 py-3.5 rounded-2xl text-white font-bold tracking-wide shadow-[0_4px_20px_rgba(0,0,0,0.5)] hover:shadow-[0_4px_25px_rgba(255,255,255,0.1)] hover:-translate-y-0.5 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 transition-all"
                  >
                    <Check size={20} />
                    Guardar Evento
                  </button>
                </div>
              </motion.div>
            )}

            {events.length === 0 && viewMode === 'list' ? (
              <motion.div 
                initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                className="text-center py-32 border border-dashed border-white/10 rounded-3xl bg-gradient-to-b from-white/[0.02] to-transparent relative overflow-hidden group"
              >
                <div className="absolute inset-0 bg-white/[0.01] opacity-0 group-hover:opacity-100 transition-opacity duration-1000" style={{ backgroundImage: `radial-gradient(circle at center, ${themeColor}15 0%, transparent 70%)` }} />
                <Bell size={48} className="mx-auto text-white/20 mb-6 drop-shadow-lg" />
                <p className="text-white/60 text-xl font-medium tracking-tight">No tienes eventos próximos.</p>
                <p className="text-white/30 text-sm mt-3 max-w-sm mx-auto leading-relaxed">Dile a L.U.N.E.S. que agregue algo a tu agenda, o usa el botón de Nuevo Evento para comenzar.</p>
              </motion.div>
            ) : viewMode === 'calendar' ? (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="bg-white/5 rounded-3xl p-4 md:p-6 border border-white/10">
                <div className="flex justify-between items-center mb-6">
                  <h2 className="text-xl font-bold text-white capitalize">{currentMonth.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}</h2>
                  <div className="flex gap-2">
                    <button onClick={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1))} className="p-2 bg-white/5 hover:bg-white/10 rounded-lg text-white/60 hover:text-white transition-all">&larr;</button>
                    <button onClick={() => setCurrentMonth(new Date())} className="px-4 py-2 bg-white/5 hover:bg-white/10 rounded-lg text-white/60 hover:text-white font-medium text-sm transition-all">Hoy</button>
                    <button onClick={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1))} className="p-2 bg-white/5 hover:bg-white/10 rounded-lg text-white/60 hover:text-white transition-all">&rarr;</button>
                  </div>
                </div>
                <div className="grid grid-cols-7 gap-1 md:gap-2">
                  {['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'].map(d => (
                    <div key={d} className="text-center text-xs font-bold text-white/40 uppercase tracking-wider py-2">{d}</div>
                  ))}
                  {Array.from({ length: new Date(currentMonth.getFullYear(), currentMonth.getMonth(), 1).getDay() }).map((_, i) => (
                    <div key={`empty-${i}`} className="p-2 rounded-xl bg-white/[0.01] border border-white/[0.02]" />
                  ))}
                  {Array.from({ length: new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 0).getDate() }).map((_, i) => {
                    const date = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), i + 1);
                    // fix timezone shifts for simple ISO dates
                    const offset = date.getTimezoneOffset() * 60000;
                    const localISOTime = (new Date(date.getTime() - offset)).toISOString().split('T')[0];
                    const dayEvents = eventsByDate[localISOTime] || [];
                    const isToday = (new Date(new Date().getTime() - offset)).toISOString().split('T')[0] === localISOTime;
                    return (
                      <div key={i} className={`p-1.5 md:p-2 rounded-xl border ${isToday ? 'border-white/30 bg-white/10' : 'border-white/5 bg-white/[0.02] hover:bg-white/[0.05]'} min-h-[70px] md:min-h-[100px] flex flex-col transition-colors cursor-pointer group`}
                         onClick={() => {
                           setNewDate(localISOTime);
                           setIsAdding(true);
                           setViewMode('list');
                         }}>
                        <span className={`text-xs md:text-sm font-bold ${isToday ? 'text-white' : 'text-white/60'} mb-1 group-hover:text-white`}>{i + 1}</span>
                        <div className="flex-1 flex flex-col gap-1 overflow-hidden">
                          {dayEvents.slice(0,3).map(e => (
                            <div key={e.id} className="text-[9px] md:text-[10px] leading-tight bg-black/40 text-white/80 px-1 py-1 rounded truncate border left-border-2" style={{borderLeftColor: themeColor, borderLeftWidth: '2px'}}>
                              {e.time} {e.title}
                            </div>
                          ))}
                          {dayEvents.length > 3 && (
                            <div className="text-[8px] md:text-[9px] text-white/40 text-center font-bold">+{dayEvents.length - 3} más</div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            ) : (
              <div className="space-y-16">
                {dates.map((date) => {
                  const dateObj = new Date(date + 'T12:00:00');
                  const isToday = new Date().toISOString().split('T')[0] === date;
                  const dateLabel = isToday ? 'Hoy' : dateObj.toLocaleDateString('es-ES', { weekday: 'long', month: 'long', day: 'numeric' });

                  return (
                    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} key={date} className="relative">
                      <div className="sticky top-0 bg-[#070707]/90 backdrop-blur-2xl py-4 z-20 -mx-8 px-8 flex flex-col items-start justify-center border-b border-white/5 mb-6">
                        <div className="flex items-center gap-4">
                          <h2 className="text-2xl font-bold tracking-tight text-white/90 capitalize drop-shadow-sm">{dateLabel}</h2>
                          {isToday && (
                            <span className="bg-[#ff5f56]/10 text-[#ff5f56] px-3 py-1 text-[10px] uppercase font-bold tracking-[0.1em] rounded-full border border-[#ff5f56]/20 shadow-[0_0_15px_rgba(255,95,86,0.1)]">
                              Pendiente
                            </span>
                          )}
                        </div>
                      </div>
                      
                      <div className="space-y-4">
                        {eventsByDate[date].map(e => (
                          <div 
                            key={e.id} 
                            className="group relative flex gap-6 p-6 rounded-[1.5rem] border border-white/[0.05] bg-gradient-to-br from-white/[0.03] to-white/[0.01] hover:from-white/[0.06] hover:to-white/[0.02] hover:border-white/10 transition-all duration-300 hover:shadow-2xl overflow-hidden"
                          >
                            <div className="absolute top-0 left-0 w-1 h-full opacity-50 group-hover:opacity-100 transition-opacity" style={{ backgroundColor: themeColor }} />
                            
                            <div className="flex flex-col items-center justify-start min-w-[70px] pt-1">
                              <span className="text-white/80 font-bold text-lg tracking-tight tabular-nums">{e.time}</span>
                              <div className="w-2 h-2 rounded-full mt-3 transition-transform group-hover:scale-150" style={{ backgroundColor: themeColor, boxShadow: `0 0 15px ${themeColor}` }} />
                            </div>
                            
                            <div className="flex-1 pb-1">
                              <h3 className="text-xl font-bold text-white/80 group-hover:text-white transition-colors tracking-tight">{e.title}</h3>
                              {e.description && (
                                <div className="mt-3 text-sm text-white/40 leading-relaxed font-normal flex items-start gap-3 bg-black/20 p-4 rounded-2xl border border-white/5">
                                  <AlignLeft size={16} className="shrink-0 mt-0.5 text-white/20" />
                                  <p>{e.description}</p>
                                </div>
                              )}
                            </div>
                            
                            <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-start pr-2">
                              <button 
                                onClick={() => handleDelete(e.id)}
                                className="p-3 hover:bg-black/50 rounded-xl text-white/20 hover:text-[#ff5f56] border border-transparent hover:border-[#ff5f56]/20 transition-all hover:shadow-[0_0_20px_rgba(255,95,86,0.15)]"
                              >
                                <Trash2 size={18} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
    </div>
  );
};
