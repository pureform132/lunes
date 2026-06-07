import React, { useState, useEffect } from 'react';
import { X, Minimize2, Music } from 'lucide-react';

interface MusicPlayerProps {
  query: string;
  onClose: () => void;
  themeColor: string;
}

export const MusicPlayer: React.FC<MusicPlayerProps> = ({ query, onClose, themeColor }) => {
  const [isMinimized, setIsMinimized] = useState(false);
  const [videoId, setVideoId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    fetch(`/api/search-music?q=${encodeURIComponent(query)}`, { signal: controller.signal })
      .then(res => res.json())
      .then(data => {
        clearTimeout(timer);
        if (data.videoId) {
           setVideoId(data.videoId);
        } else {
           setError('No se encontró el video');
        }
      })
      .catch(() => { clearTimeout(timer); setError('Error de red'); });
  }, [query]);

  const embedUrl = videoId ? `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&controls=1&showinfo=0&rel=0` : '';

  if (isMinimized) {
    return (
      <div 
        className="fixed bottom-4 right-4 bg-black/80 backdrop-blur-md border rounded-xl p-3 flex items-center gap-3 cursor-pointer z-[999] shadow-2xl transition-all"
        style={{ borderColor: themeColor }}
        onClick={() => setIsMinimized(false)}
      >
        <Music size={20} style={{ color: themeColor }} />
        <div className="flex flex-col">
          <span className="text-xs text-white/50">Reproduciendo</span>
          <span className="text-sm font-semibold text-white truncate max-w-[150px]">{query}</span>
        </div>
        <button onClick={(e) => { e.stopPropagation(); onClose(); }} className="ml-2 hover:bg-white/10 p-1 rounded-full text-white/70">
          <X size={16} />
        </button>
      </div>
    );
  }

  return (
    <div className="fixed bottom-4 right-4 z-[999] w-[350px] h-[250px] bg-black/90 backdrop-blur-xl border border-white/10 rounded-2xl overflow-hidden shadow-2xl flex flex-col transition-all">
      {/* Header */}
      <div className="flex justify-between items-center px-3 py-2 bg-white/5 border-b border-white/5">
        <div className="flex items-center gap-2">
          <Music size={14} style={{ color: themeColor }} />
          <span className="text-xs font-semibold text-white/80">LUNES Music - {query}</span>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setIsMinimized(true)} className="hover:bg-white/10 p-1 rounded text-white/70 transition-colors">
             <Minimize2 size={14} />
          </button>
          <button onClick={onClose} className="hover:bg-white/10 p-1 rounded text-white/70 hover:text-red-400 transition-colors">
             <X size={14} />
          </button>
        </div>
      </div>
      
      {/* Player Frame */}
      <div className="flex-1 w-full bg-black relative flex items-center justify-center">
         <div className="absolute inset-0 pointer-events-none border-[3px]" style={{ borderColor: themeColor, opacity: 0.1 }}></div>
        {videoId ? (
          <iframe 
            width="100%" 
            height="100%" 
            src={embedUrl}
            frameBorder="0" 
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" 
            allowFullScreen
          ></iframe>
        ) : error ? (
           <div className="text-white/50 text-sm font-semibold">{error}</div>
        ) : (
           <div className="w-6 h-6 border-2 border-t-transparent rounded-full animate-spin" style={{ borderColor: themeColor, borderTopColor: 'transparent' }}></div>
        )}
      </div>
    </div>
  );
};
