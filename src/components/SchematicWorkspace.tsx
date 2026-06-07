import React, { useState, useEffect, useRef } from 'react';
import { Maximize2, Minimize2, Terminal, Cpu, Layout, History, Play, Code, FileText, Sparkles, X, Download, Layers } from 'lucide-react';
import { bringToLife } from '../services/gemini';
import { MediaItem } from '../types';

interface SchematicWorkspaceProps {
  themeColor: string;
  messages: any[];
  isFullscreen: boolean;
  setIsFullscreen: (val: boolean) => void;
  onAddMedia: (items: MediaItem[], skipNotification?: boolean) => void;
  mediaItems: MediaItem[];
  onClose?: () => void;
  onRequestCode?: (text: string) => void;
}

interface Creation {
  id: string;
  title: string;
  code: string;
  type: 'app' | 'diagram';
  timestamp: number;
}

const injectScrollStyles = (code: string) => {
  const scrollStyles = `<style>
    ::-webkit-scrollbar { width: 8px; height: 8px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb { background: rgba(0, 240, 255, 0.3); border-radius: 4px; }
    ::-webkit-scrollbar-thumb:hover { background: rgba(0, 240, 255, 0.5); }
    html, body { overflow: auto !important; height: auto !important; min-height: 100vh; }
  </style>`;
  if (code.includes('</head>')) {
    return code.replace('</head>', scrollStyles + '</head>');
  }
  return code + scrollStyles;
};

export default function SchematicWorkspace({ 
  themeColor, 
  isFullscreen, 
  setIsFullscreen, 
  onAddMedia,
  mediaItems,
  onClose,
  onRequestCode
}: SchematicWorkspaceProps) {
  const [activeCreation, setActiveCreation] = useState<Creation | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [promptInputBot, setPromptInputBot] = useState('');
  const [isRequesting, setIsRequesting] = useState(false);
  const [history, setHistory] = useState<Creation[]>([]);
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');
  
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    // Load history from mediaItems
    const schematicItems = mediaItems.filter(item => item.type === 'schematic');
    const creations: Creation[] = schematicItems.map(item => {
      try {
        const base64 = item.url.split(',')[1];
        const decoded = decodeURIComponent(escape(atob(base64)));
        return JSON.parse(decoded);
      } catch (e) {
        return null;
      }
    }).filter(Boolean) as Creation[];
    
    setHistory(creations.sort((a, b) => b.timestamp - a.timestamp));
    if (creations.length > 0 && !activeCreation) {
      setActiveCreation(creations[0]);
    }
  }, [mediaItems]);

  const handleGenerate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!prompt.trim() || isGenerating) return;

    setIsGenerating(true);
    try {
      // Find last image in mediaItems
      const lastImage = mediaItems.find(item => item.type === 'image');
      let result = await bringToLife(prompt, lastImage?.url);
      
      if (!result || result.trim().length === 0) {
        result = `
          <div style="font-family: monospace; color: #ff5555; padding: 20px; background: #111; height: 100vh;">
            <h2>⚠ Error en la Generación</h2>
            <p>La interfaz no devolvió ningún código. Esto puede deberse a límites de uso(rate limit) del modelo qwen/qwen3-coder:free.</p>
            <p>Por favor, intenta nuevamente en unos segundos o usa un prompt más detallado.</p>
          </div>
        `;
      }

      const newCreation: Creation = {
        id: Math.random().toString(36).substring(7),
        title: prompt.substring(0, 30) + (prompt.length > 30 ? '...' : ''),
        code: result,
        type: result.includes('mermaid') ? 'diagram' : 'app',
        timestamp: Date.now()
      };

      // Save to mediaItems
      const dataUrl = `data:application/json;base64,${btoa(unescape(encodeURIComponent(JSON.stringify(newCreation))))}`;
      const newItem: MediaItem = {
        id: newCreation.id,
        type: 'schematic',
        url: dataUrl,
        name: `Esquema: ${newCreation.title}`,
        timestamp: newCreation.timestamp
      };
      
      onAddMedia([newItem], true);
      setActiveCreation(newCreation);
      setPrompt('');
    } catch (error) {
      console.error("Error generating schematic:", error);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className={`flex flex-col h-full bg-[#0a0a0a] text-[var(--apple-text)] font-mono transition-all duration-300 animate-fade-in-scale ${isFullscreen ? 'fixed inset-0 z-[500] pt-8' : 'relative'}`}>
      {/* Header */}
      <div className="h-14 border-b border-[#00f0ff]/20 flex items-center justify-between px-4 bg-black/60 shrink-0 backdrop-blur-xl relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-r from-[#00f0ff]/5 to-transparent pointer-events-none"></div>
        <div className="flex items-center gap-3 relative z-10">
          <div className="flex gap-2">
            <div className="w-2.5 h-2.5 rounded-full bg-[#ff5f56] border border-[#e0443e] cursor-pointer hover:opacity-80 shadow-[0_0_8px_#ff5f56]" onClick={() => setIsFullscreen(false)}></div>
            <div className="w-2.5 h-2.5 rounded-full bg-[#ffbd2e] border border-[#dea123] shadow-[0_0_8px_#ffbd2e]"></div>
            <div className="w-2.5 h-2.5 rounded-full bg-[#27c93f] border border-[#1aab29] cursor-pointer hover:opacity-80 shadow-[0_0_8px_#27c93f]" onClick={() => setIsFullscreen(!isFullscreen)}></div>
          </div>
          <div className="h-4 w-px bg-[#00f0ff]/30 mx-2"></div>
          <div className="flex items-center gap-2">
            <Cpu size={14} className="text-[#00f0ff] animate-pulse" />
            <span className="text-[10px] font-bold tracking-[0.3em] uppercase text-[#00f0ff]">Holo-Schematic Engine</span>
          </div>
        </div>
        
        <div className="flex items-center gap-3 relative z-10">
          {onClose && (
            <button onClick={onClose} className="p-1 rounded-md hover:bg-[#ffffff10] text-[#8e8e8e] hover:text-[#ececec] transition-colors" title="Cerrar">
              <X size={14} />
            </button>
          )}
          {activeCreation && (
            <>
              <button 
                onClick={() => {
                  try {
                    // Send to the Sandbox event system
                    document.dispatchEvent(new CustomEvent('generate-parametric-model', {
                      detail: { prompt: `Genera una versión arquitectónica parametrica basada en este esquema HTML llamado: ${activeCreation.title}. Aplica formas complejas usando pensamiento detallado.`, modelName: activeCreation.title }
                    }));
                    alert("Enviando comando al Sandbox Holográfico.\nPor favor abra el Visor 3D y seleccione 'Holo-Sandbox 3D' en el Menu > Edicion > Iniciar Sandbox.");
                  } catch(e) {}
                }}
                className="flex items-center gap-2 px-3 py-1.5 rounded bg-[#27c93f]/10 hover:bg-[#27c93f]/20 border border-[#27c93f]/30 text-[#27c93f] transition-all text-xs uppercase tracking-wider"
                title="Proyectar modelo parametrico 3D en el Sandbox"
              >
                <Layers size={12} />
                To Sandbox
              </button>
              <button 
                onClick={() => {
                  const blob = new Blob([activeCreation.code], { type: 'text/html' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `${activeCreation.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.html`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                }}
                className="flex items-center gap-2 px-3 py-1.5 rounded bg-[#00f0ff]/10 hover:bg-[#00f0ff]/20 border border-[#00f0ff]/30 text-[#00f0ff] transition-all text-xs uppercase tracking-wider"
                title="Descargar HTML"
              >
                <Download size={12} />
                Save .html
              </button>
            </>
          )}
          <button 
            onClick={() => setViewMode(viewMode === 'preview' ? 'code' : 'preview')}
            className="flex items-center gap-2 px-3 py-1.5 rounded bg-[#00f0ff]/10 hover:bg-[#00f0ff]/20 border border-[#00f0ff]/30 text-[#00f0ff] transition-all text-xs uppercase tracking-wider"
            title={viewMode === 'preview' ? 'Ver Código' : 'Ver Modelo Final'}
          >
            {viewMode === 'preview' ? <Code size={12} /> : <Layout size={12} />}
            {viewMode === 'preview' ? 'Core Code' : 'Holo View'}
          </button>
          <button 
            onClick={() => setIsFullscreen(!isFullscreen)}
            className="flex items-center justify-center w-8 h-8 rounded bg-[#00f0ff]/5 hover:bg-[#00f0ff]/20 border border-[#00f0ff]/20 text-[#00f0ff] transition-all"
            title={isFullscreen ? 'Salir' : 'Maximizar'}
          >
            {isFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
          </button>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar: History */}
        <div className="w-64 border-r border-[var(--apple-glass-border)] flex flex-col bg-[transparent]/50">
          <div className="p-4 border-b border-[var(--apple-glass-border)] flex items-center justify-between">
            <span className="text-[10px] font-bold tracking-widest uppercase text-[var(--apple-text-muted)]">Historial</span>
            <History size={14} className="text-[var(--apple-text-muted)]" />
          </div>
          <div className="flex-1 overflow-y-auto custom-scrollbar p-2 space-y-1">
            {history.map(item => (
              <button
                key={item.id}
                onClick={() => setActiveCreation(item)}
                className={`w-full text-left p-3 rounded-lg text-xs transition-all border ${activeCreation?.id === item.id ? 'bg-[var(--apple-glass-border)] border-[var(--apple-text-muted)]' : 'border-transparent hover:bg-[var(--apple-glass)]'}`}
              >
                <div className="font-medium truncate mb-1">{item.title}</div>
                <div className="text-[9px] opacity-50 flex items-center gap-2">
                  {item.type === 'app' ? <Sparkles size={10} /> : <FileText size={10} />}
                  {new Date(item.timestamp).toLocaleDateString()}
                </div>
              </button>
            ))}
            {history.length === 0 && (
              <div className="p-8 text-center text-[10px] text-[var(--apple-text-muted)] italic">
                No hay esquemas generados
              </div>
            )}
          </div>
        </div>

        {/* Main Content */}
        <div className="flex-1 flex flex-col bg-[var(--apple-glass)]">
          {/* Preview/Code Area */}
          <div className="flex-1 relative overflow-hidden bg-black/20">
            {activeCreation ? (
              viewMode === 'preview' ? (
                <iframe
                  ref={iframeRef}
                  title="Schematic Preview"
                  srcDoc={injectScrollStyles(activeCreation.code)}
                  className="w-full h-full border-none bg-white"
                  sandbox="allow-scripts allow-forms allow-popups allow-modals"
                />
              ) : (
                <pre className="w-full h-full p-6 overflow-auto custom-scrollbar text-[12px] font-mono text-[var(--apple-text)]/80 bg-[transparent]">
                  <code>{activeCreation.code}</code>
                </pre>
              )
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center p-12 text-center">
                <div className="w-20 h-20 rounded-full bg-[var(--apple-glass-border)] flex items-center justify-center mb-6 animate-pulse">
                  <Sparkles size={32} className="text-[var(--apple-text)]" />
                </div>
                <h3 className="text-xl font-bold mb-2">Generador de Esquemas L.U.N.E.S</h3>
                <p className="text-sm text-[var(--apple-text-muted)] max-w-md">
                  Describe un sistema, circuito o dispositivo para generar planos interactivos o diagramas estructurales detallados.
                </p>
              </div>
            )}

            {isGenerating && (
              <div className="absolute inset-0 bg-[transparent]/80 backdrop-blur-sm flex flex-col items-center justify-center z-50">
                <div className="w-16 h-16 border-t-2 border-[var(--apple-text)] rounded-full animate-spin mb-4"></div>
                <p className="text-xs tracking-[0.3em] font-bold uppercase animate-pulse">Procesando Esquema...</p>
              </div>
            )}
          </div>

          {/* Input Area */}
          <div className="p-4 bg-[var(--apple-glass)] border-t border-[var(--apple-glass-border)]">
            <form onSubmit={handleGenerate} className="flex gap-3 max-w-4xl mx-auto">
              <div className="flex-1 relative">
                <input
                  type="text"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Ej: 'Plano de un motor iónico' o 'App para controlar un dron'"
                  className="w-full bg-[transparent] border border-[var(--apple-glass-border)] rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-[var(--apple-text-muted)] transition-all pr-12"
                />
                <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
                   <Terminal size={14} className="text-[var(--apple-text-muted)]" />
                </div>
              </div>
              <button
                type="submit"
                disabled={isGenerating || !prompt.trim()}
                className="glass-button px-6 py-3 rounded-xl disabled:opacity-50 transition-all flex items-center gap-2 text-xs font-bold tracking-widest"
              >
                {isGenerating ? 'GENERANDO...' : (
                  <>
                    <Play size={14} />
                    EJECUTAR
                  </>
                )}
              </button>
            </form>

            {/* Quick chat bar for Lunes requests */}
            {onRequestCode && (
              <form onSubmit={(e) => { e.preventDefault(); if (!promptInputBot.trim() || isRequesting) return; setIsRequesting(true); onRequestCode(`[SCHEMATIC WORKSPACE]: ${promptInputBot}`); setPromptInputBot(''); setTimeout(() => setIsRequesting(false), 2000); }}
                className="flex gap-2 max-w-4xl mx-auto mt-2">
                <input
                  type="text"
                  value={promptInputBot}
                  onChange={e => setPromptInputBot(e.target.value)}
                  placeholder="O pidele a Lunes que modifique el esquema..."
                  className="flex-1 bg-transparent border border-[rgba(255,255,255,0.06)] rounded-xl px-4 py-2 text-[12px] text-[#ececec] placeholder-[#6e6e6e] outline-none focus:border-[rgba(255,255,255,0.12)] transition-all"
                  disabled={isRequesting}
                />
                <button type="submit" disabled={!promptInputBot.trim() || isRequesting}
                  className={`px-4 py-2 rounded-xl text-[11px] font-medium transition-all duration-150 hover:scale-105 active:scale-95 ${
                    promptInputBot.trim() && !isRequesting ? 'bg-[#ececec] text-[#212121]' : 'bg-[#2f2f2f] text-[#6e6e6e]'
                  }`}>
                  {isRequesting ? '...' : 'Enviar'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
