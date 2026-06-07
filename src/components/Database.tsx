import React, { useRef } from 'react';
import { MediaItem } from '../types';
import { Upload, Image as ImageIcon, Video, Trash2, Box, Download, FileType } from 'lucide-react';

interface DatabaseProps {
  mediaItems: MediaItem[];
  items?: MediaItem[];
  onAdd: (items: MediaItem[]) => void;
  onRemove: (id: string) => void;
  selectedUrls: string[];
  onToggleSelect: (url: string) => void;
  themeColor: string;
  isDatabaseBlocked?: boolean;
}

export default function Database({ mediaItems, items, onAdd, onRemove, selectedUrls, onToggleSelect, themeColor, isDatabaseBlocked }: DatabaseProps) {
  const actualItems = items || mediaItems || [];
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = React.useState<string | null>(null);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    if (files.length > 20) { setError("Máximo 20 archivos."); setTimeout(() => setError(null), 5000); return; }
    setError(null);
    const newItems: MediaItem[] = [];
    let processedCount = 0;
    Array.from(files).forEach(file => {
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const result = event.target?.result as string;
          let type: 'image' | 'video' | 'voxel-model' | '3d-model' = 'image';
          if (file.name.endsWith('.obj') || file.name.endsWith('.gltf') || file.name.endsWith('.glb')) type = '3d-model';
          else if (file.name.endsWith('.json') || file.name.endsWith('.html') || file.type === 'application/json' || file.type === 'text/html') type = 'voxel-model';
          else if (file.type.startsWith('video/')) type = 'video';
          newItems.push({ id: Math.random().toString(36).substring(7), type, url: result, name: file.name, timestamp: Date.now(), tags: file.name.split(/[\s._-]+/).filter(w => w.length > 2) });
        } catch {}
        processedCount++;
        if (processedCount === files.length) { if (newItems.length) onAdd(newItems); if (fileInputRef.current) fileInputRef.current.value = ''; }
      };
      reader.onerror = () => { processedCount++; if (processedCount === files.length && fileInputRef.current) fileInputRef.current.value = ''; };
      reader.readAsDataURL(file);
    });
  };

  return (
    <div className="h-full flex flex-col bg-transparent p-4">
      <div className="flex items-center justify-between pb-3 border-b border-[rgba(255,255,255,0.06)]">
        <div>
          <h2 className="text-[13px] font-medium text-[#ececec]">Base de datos</h2>
          {error && <p className="text-[11px] text-red-400 mt-0.5">{error}</p>}
        </div>
        <button onClick={() => !isDatabaseBlocked && fileInputRef.current?.click()}
          className={`p-2 rounded-lg text-[#b4b4b4] hover:text-[#ececec] hover:bg-[#2f2f2f] transition-colors ${isDatabaseBlocked ? 'opacity-20 cursor-not-allowed' : ''}`}
          disabled={isDatabaseBlocked}>
          <Upload size={15} />
        </button>
        <input type="file" ref={fileInputRef} className="hidden" accept="image/*,video/*,.json,.html,.obj,.gltf,.glb" multiple onChange={handleFileUpload} disabled={isDatabaseBlocked} />
      </div>

      <div className="flex-1 overflow-y-auto space-y-1.5 mt-3">
        {isDatabaseBlocked && (
          <div className="flex flex-col items-center justify-center h-full text-center px-4">
            <div className="w-10 h-10 rounded-full bg-red-500/10 flex items-center justify-center mb-3"><div className="w-3 h-3 rounded-full bg-red-500" /></div>
            <p className="text-[13px] text-red-400 font-medium">Acceso denegado</p>
            <p className="text-[11px] text-red-400/50 mt-1">Base de datos bloqueada por seguridad</p>
          </div>
        )}
        {actualItems.length === 0 && !isDatabaseBlocked ? (
          <div className="flex flex-col items-center justify-center h-full text-center opacity-40">
            <FileType size={32} className="text-[#8e8e8e] mb-3" />
            <p className="text-[13px] text-[#b4b4b4]">Sin archivos</p>
            <p className="text-[11px] text-[#8e8e8e] mt-1">Sube imágenes o modelos para empezar</p>
          </div>
        ) : (
          actualItems.map(item => (
            <div key={item.id} onClick={() => onToggleSelect(item.url)}
              className={`group flex items-center gap-3 p-2.5 rounded-xl cursor-pointer transition-colors ${selectedUrls.includes(item.url) ? 'bg-[#3b3b3b]' : 'hover:bg-[#2a2a2a]'}`}>
              <div className="w-12 h-12 rounded-lg overflow-hidden bg-[#2f2f2f] flex-shrink-0 flex items-center justify-center">
                {item.type === 'image' ? <img src={item.url} alt={item.name} className="w-full h-full object-cover" />
                  : item.type === 'voxel-model' ? <Box size={20} className="text-[#8e8e8e]" />
                  : <Video size={20} className="text-[#8e8e8e]" />}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] text-[#ececec] truncate">{item.name}</p>
                {item.description && <p className="text-[11px] text-[#8e8e8e] truncate">{item.description}</p>}
              </div>
              <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                <button onClick={(e) => { e.stopPropagation(); onRemove(item.id); }} className="p-1.5 rounded-lg hover:bg-red-500/10 text-[#8e8e8e] hover:text-red-400 transition-colors">
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
