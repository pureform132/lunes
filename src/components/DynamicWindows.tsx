import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { 
  X, Minus, Maximize2, Activity, Shield, Terminal, Cloud, CloudRain, Sun, Wind, Droplets,
  Network, CheckCircle, AlertCircle, Play, Pause, Clock, History, Search, Ban
} from 'lucide-react';

export interface DynamicWindowData {
  id: string;
  title: string;
  type: 'timer' | 'custom' | 'diagnostic' | 'security' | 'weather' | 'enjambre';
  content?: string;
  duration?: number; // for timer
  url?: string;
  isMinimized?: boolean;
  isFullscreen?: boolean;
}

interface Props {
  windows: DynamicWindowData[];
  onClose: (id: string) => void;
  onMinimize: (id: string) => void;
  onExpand: (id: string) => void;
  themeColor: string;
  activeProtocol?: string | null;
  setActiveProtocol?: (protocol: string | null) => void;
  isLaberintoActive?: boolean;
  agentChain?: {
    id?: string;
    isActive: boolean;
    mainGoal?: string;
    tasks: any[];
    currentStep: number;
    totalSteps: number;
    errorCount: number;
  };
  setAgentChain?: React.Dispatch<React.SetStateAction<any>>;
  isAgentCancelledRef?: any;
  enjambreHistory?: any[];
}

export const DynamicWindows: React.FC<Props> = ({ 
  windows, onClose, onMinimize, onExpand, themeColor, activeProtocol, setActiveProtocol, isLaberintoActive,
  agentChain, setAgentChain, isAgentCancelledRef, enjambreHistory
}) => {
  return (
    <>
      {windows.map((win, index) => {
        if (win.isMinimized) {
          // Render a minimized dock icon
          const getIcon = () => {
            if (win.type === 'timer') return <Activity size={20} style={{ color: themeColor }} />;
            if (win.type === 'weather') return <Cloud size={20} style={{ color: themeColor }} />;
            if (win.type === 'diagnostic') return <Activity size={20} style={{ color: themeColor }} />;
            if (win.type === 'security') return <Shield size={20} style={{ color: themeColor }} />;
            if (win.type === 'enjambre') return <Network size={20} style={{ color: themeColor }} />;
            return <Terminal size={20} style={{ color: themeColor }} />;
          };
          return (
            <div 
              key={win.id}
              className="fixed right-6 w-12 h-12 bg-[#2f2f2f] backdrop-blur-xl border border-[rgba(255,255,255,0.1)] rounded-full shadow-lg flex items-center justify-center cursor-pointer z-[100] hover:scale-110 transition-transform"
              onClick={() => onMinimize(win.id)} // Assuming onMinimize toggles it in App.tsx
              style={{ bottom: `${136 + index * 56}px`, borderColor: themeColor }}
            >
              {getIcon()}
            </div>
          );
        }

        return (
          <motion.div
            key={win.id}
            drag={!win.isFullscreen}
            dragMomentum={false}
            initial={{ opacity: 0, scale: 0.8 }}
            animate={win.isFullscreen ? 
              { opacity: 1, scale: 1, y: 0, x: 0, top: 0, left: 0, width: "100vw", height: "100vh", borderRadius: 0 } : 
              { opacity: 1, scale: 1, y: 0, x: 0, top: 80 + index * 20, left: 80 + index * 20, width: 400, height: "auto", borderRadius: 16 }
            }
            transition={{ type: "spring", stiffness: 300, damping: 30 }}
            style={{ zIndex: 100 + index, position: win.isFullscreen ? 'fixed' : 'absolute', top: 80 + index * 20, left: 80 + index * 20 }}
            className={`bg-[#1a1a1a] border border-[rgba(255,255,255,0.08)] shadow-2xl overflow-hidden flex flex-col rounded-xl ${isLaberintoActive ? 'animate-pulse' : ''}`}
          >
            {/* Window Header */}
            <div className="h-12 border-b border-[rgba(255,255,255,0.06)] flex items-center px-4 shrink-0 bg-[#171717] justify-between cursor-grab active:cursor-grabbing"> 
              <div className="flex gap-2" onPointerDown={(e) => e.stopPropagation()}>
                <div 
                  className="w-3.5 h-3.5 rounded-full bg-[#ff5f56] border border-[#e0443e] cursor-pointer hover:opacity-80 flex items-center justify-center group"
                  onClick={() => onClose(win.id)}
                >
                  <X size={10} className="text-black opacity-0 group-hover:opacity-100" />
                </div>
                <div 
                  className="w-3.5 h-3.5 rounded-full bg-[#ffbd2e] border border-[#dea123] cursor-pointer hover:opacity-80 flex items-center justify-center group"
                  onClick={() => onMinimize(win.id)}
                >
                  <Minus size={10} className="text-black opacity-0 group-hover:opacity-100" />
                </div>
                <div 
                  className="w-3.5 h-3.5 rounded-full bg-[#27c93f] border border-[#1aab29] cursor-pointer hover:opacity-80 flex items-center justify-center group"
                  onClick={() => onExpand(win.id)}
                >
                  <Maximize2 size={10} className="text-black opacity-0 group-hover:opacity-100" />
                </div>
              </div>
              <div className="flex-1 text-center text-[11px] font-medium text-[#b4b4b4] pr-10">
                {isLaberintoActive ? Array.from(win.title).map(() => Math.random().toString(36)[2]).join('') : win.title}
              </div>
            </div>

            {/* Window Content */}
            <div className={`flex-1 p-4 overflow-auto ${win.isFullscreen ? 'h-full' : 'min-h-[200px] max-h-[600px]'}`}>
              {win.type === 'timer' && <TimerContent duration={win.duration || 60} themeColor={themeColor} />}
              {win.type === 'custom' && <CustomContent content={win.content || ''} />}
              {win.type === 'weather' && <WeatherContent content={win.content || '{}'} themeColor={themeColor} />}
              {win.type === 'diagnostic' && <DiagnosticContent themeColor={themeColor} />}
              {win.type === 'security' && <SecurityContent themeColor={themeColor} activeProtocol={activeProtocol} setActiveProtocol={setActiveProtocol} />}
              {win.type === 'enjambre' && (
                <EnjambreContent
                  themeColor={themeColor}
                  agentChain={agentChain}
                  setAgentChain={setAgentChain}
                  isAgentCancelledRef={isAgentCancelledRef}
                  enjambreHistory={enjambreHistory}
                />
              )}
            </div>
          </motion.div>
        );
      })}
    </>
  );
};

const TimerContent: React.FC<{ duration: number, themeColor: string }> = ({ duration, themeColor }) => {
  const [timeLeft, setTimeLeft] = useState(duration);
  const [isRunning, setIsRunning] = useState(true);

  useEffect(() => {
    if (!isRunning || timeLeft <= 0) return;
    const timer = setInterval(() => {
      setTimeLeft(prev => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isRunning, timeLeft]);

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="flex flex-col items-center justify-center h-full py-8">
      <div className="text-6xl font-mono font-light tracking-wider text-[var(--apple-text)] mb-8" style={{ textShadow: `0 0 20px ${themeColor}40` }}>
        {formatTime(timeLeft)}
      </div>
      <div className="flex gap-4">
        <button 
          onClick={() => setIsRunning(!isRunning)}
          className="px-6 py-2 rounded-full text-sm font-medium transition-all"
          style={{ backgroundColor: isRunning ? 'var(--apple-glass-border)' : themeColor, color: isRunning ? 'var(--apple-text)' : '#000' }}
        >
          {isRunning ? 'Pausar' : 'Reanudar'}
        </button>
        <button 
          onClick={() => { setTimeLeft(duration); setIsRunning(false); }}
          className="px-6 py-2 rounded-full text-sm font-medium bg-[var(--apple-glass-border)] text-[var(--apple-text)] hover:bg-white/10 transition-all"
        >
          Reiniciar
        </button>
      </div>
    </div>
  );
};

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

const CustomContent: React.FC<{ content: string }> = ({ content }) => {
  return (
    <div className="w-full h-full min-h-[300px]">
      <iframe 
        srcDoc={injectScrollStyles(content)} 
        className="w-full h-full rounded bg-transparent border-none" 
        sandbox="allow-scripts allow-same-origin allow-forms"
        title="Custom App"
      />
    </div>
  );
};

const DiagnosticContent: React.FC<{ themeColor: string }> = ({ themeColor }) => {
  const [fps, setFps] = useState(0);
  const [memory, setMemory] = useState<string>("N/A");
  const [network, setNetwork] = useState<string>("Buscando...");
  const [cores, setCores] = useState<number>(0);

  useEffect(() => {
    // FPS counter
    let frames = 0;
    let lastTime = performance.now();
    let animationFrameId: number;

    const calculateFps = () => {
      const now = performance.now();
      frames++;
      if (now - lastTime >= 1000) {
        setFps(Math.round((frames * 1000) / (now - lastTime)));
        frames = 0;
        lastTime = now;
      }
      animationFrameId = requestAnimationFrame(calculateFps);
    };
    calculateFps();

    // System details
    setCores(navigator.hardwareConcurrency || 0);

    // Memory and Network Update Loop
    const interval = setInterval(() => {
      // Memory
      const mem = (performance as any).memory;
      if (mem) {
        const usedStr = (mem.usedJSHeapSize / 1048576).toFixed(1);
        const limitStr = (mem.jsHeapSizeLimit / 1048576).toFixed(1);
        setMemory(`${usedStr} MB / ${limitStr} MB`);
      } else {
        setMemory("No Disponible (Navegador restringe acceso)");
      }

      // Network
      if (navigator.onLine) {
        const conn = (navigator as any).connection;
        if (conn) {
          setNetwork(`En línea (${conn.effectiveType || 'desconocido'} - Latencia ~${conn.rtt || 0}ms)`);
        } else {
          setNetwork("En línea");
        }
      } else {
        setNetwork("Desconectado");
      }
    }, 1000);

    return () => {
      cancelAnimationFrame(animationFrameId);
      clearInterval(interval);
    };
  }, []);

  return (
    <div className="w-full h-full min-h-[400px] flex flex-col font-mono text-[var(--apple-text)] p-4 relative overflow-hidden">
      {/* Background Grid */}
      <div className="absolute inset-0 opacity-10 pointer-events-none" style={{ backgroundImage: 'linear-gradient(var(--apple-glass-border) 1px, transparent 1px), linear-gradient(90deg, var(--apple-glass-border) 1px, transparent 1px)', backgroundSize: '20px 20px' }}></div>
      
      <div className="flex justify-between items-center mb-6 border-b border-[var(--apple-glass-border)] pb-2 z-10">
        <h3 className="text-lg font-bold tracking-widest" style={{ color: themeColor, textShadow: `0 0 10px ${themeColor}` }}>SYSTEM DIAGNOSTICS</h3>
        <span className={`text-xs ${navigator.onLine ? 'animate-pulse text-green-400' : 'text-red-500'}`}>
          {navigator.onLine ? 'ONLINE' : 'OFFLINE'}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-6 z-10">
        {/* Render Engine / FPS */}
        <div className="glass-panel p-4 flex flex-col items-center justify-center relative overflow-hidden">
          <div className="text-xs text-[var(--apple-text-muted)] mb-2 uppercase tracking-widest">Motor Render 3D</div>
          <div className="text-4xl font-light" style={{ color: fps >= 30 ? themeColor : '#ff5f56', textShadow: `0 0 15px ${fps >= 30 ? themeColor : '#ff5f56'}` }}>
            {fps} FPS
          </div>
        </div>

        {/* Cores */}
        <div className="glass-panel p-4 flex flex-col items-center justify-center">
          <div className="text-xs text-[var(--apple-text-muted)] mb-2 uppercase tracking-widest">Núcleos Lógicos</div>
          <div className="text-4xl font-light" style={{ color: themeColor, textShadow: `0 0 15px ${themeColor}` }}>
            {cores > 0 ? cores : 'N/A'}
          </div>
        </div>

        {/* Memory Status */}
        <div className="glass-panel p-4 col-span-2">
          <div className="text-xs text-[var(--apple-text-muted)] mb-2 uppercase tracking-widest text-center">Memoria Heap JS</div>
          <div className="text-xl font-light text-center mt-2" style={{ color: themeColor }}>
            {memory}
          </div>
        </div>

        {/* Network Status */}
        <div className="glass-panel p-4 col-span-2">
          <div className="text-xs text-[var(--apple-text-muted)] mb-2 uppercase tracking-widest text-center">Estado de Conexión</div>
          <div className="text-lg font-light text-center mt-2" style={{ color: themeColor }}>
            {network}
          </div>
        </div>
      </div>
      
      <div className="mt-auto pt-4 text-[10px] text-[var(--apple-text-muted)] flex justify-between z-10">
        <span>SYS.VER: REACT-VITE</span>
        <span>L.U.N.E.S. PROTOCOL ACTIVE</span>
      </div>
    </div>
  );
};

const SecurityContent: React.FC<{ themeColor: string, activeProtocol?: string | null, setActiveProtocol?: (p: string | null) => void }> = ({ themeColor, activeProtocol, setActiveProtocol }) => {
  const [logs, setLogs] = useState<string[]>([]);

  useEffect(() => {
    const messages = [
      "ATALAYA: VIGILANCIA HEURÍSTICA Y MONITOREO EXTERNO...",
      "ÍCARO: CRIPTOGRAFÍA LISTA. AISLAMIENTO PREPARADO.",
      "FENRIR: PROTOCOLO DE DEFENSA AGRESIVO EN STANDBY.",
      "LABERINTO: GENERANDO MÁSCARAS DE OFUSCACIÓN DE DATOS...",
      "CLEAN SLATE: SISTEMA DE BORRADO FORENSE ARMADO.",
      "MIRAGE: NÚCLEOS DE SEÑUELO GENERADOS.",
      "RAGNAROK: SISTEMAS DE TERMINACIÓN VIRTUAL AL 100%.",
      "ARCA: ENLACE DEAD MAN'S SWITCH ENCRIPTADO Y ACTIVO.",
      "SUPERVISIÓN DE PUENTE NGROK ESTABLE Y ASEGURADO."
    ];
    let i = 0;
    const interval = setInterval(() => {
      setLogs(prev => [messages[i % messages.length], ...prev].slice(0, 5));
      i++;
    }, 2000);
    return () => clearInterval(interval);
  }, []);

  const protocols = [
    { id: 'atalaya', name: 'ATALAYA', desc: 'Monitoreo Global y Alerta Temprana', color: '#00ffff' },
    { id: 'icaro', name: 'ÍCARO', desc: 'Aislamiento Crítico y Apagado', color: '#ff0000' },
    { id: 'fenrir', name: 'FENRIR', desc: 'Contraataque y Firewall Agresivo', color: '#ff8800' },
    { id: 'laberinto', name: 'LABERINTO', desc: 'Ofuscación y Encriptación', color: '#ff00ff' },
    { id: 'cleanslate', name: 'CLEAN SLATE', desc: 'Purga Rápida Forense', color: '#ffffff' },
    { id: 'mirage', name: 'MIRAGE', desc: 'Engaño Táctico', color: '#333333' },
    { id: 'ragnarok', name: 'RAGNAROK', desc: 'Apagado Absoluto', color: '#880000' },
    { id: 'arca', name: 'ARCA', desc: 'Dead Man\'s Switch a Drive', color: '#00ff88' }
  ];

  return (
    <div className="w-full h-full min-h-[500px] flex flex-col font-sans text-[var(--apple-text)] p-6 bg-[var(--apple-glass)]/20 rounded-2xl shadow-inner gap-4 relative overflow-hidden backdrop-blur-3xl animate-in fade-in duration-700">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(255,0,0,0.05),transparent)] pointer-events-none" />
      
      <div className="flex items-center gap-3 z-10 border-b border-[var(--apple-glass-border)] pb-3">
        <div className="relative flex items-center justify-center">
          <div className="w-2.5 h-2.5 rounded-full bg-[#ff3b30] animate-ping absolute" />
          <div className="w-2.5 h-2.5 rounded-full bg-[#ff3b30]" />
        </div>
        <span className="font-semibold tracking-[0.2em] text-xs uppercase text-[var(--apple-text)] drop-shadow-sm">Contingencias de Grado Militar</span>
        <div className="ml-auto flex gap-1">
          <div className="w-8 h-1 bg-[var(--apple-glass-border)] rounded-full overflow-hidden"><div className="h-full bg-[#ff3b30] w-[80%]" /></div>
          <div className="w-8 h-1 bg-[var(--apple-glass-border)] rounded-full overflow-hidden"><div className="h-full bg-[#ff3b30] w-[100%]" /></div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 z-10 overflow-y-auto no-scrollbar pb-2">
        {protocols.map(p => (
          <button
            key={p.id}
            onClick={() => setActiveProtocol?.(p.id)}
            className={`p-3.5 rounded-xl border transition-all duration-300 flex flex-col gap-1 text-left relative overflow-hidden group ${activeProtocol === p.id ? 'bg-[var(--apple-glass)] border-[var(--apple-glass-border)] shadow-xl scale-[1.02]' : 'bg-[var(--apple-glass)]/30 border-transparent hover:bg-[var(--apple-glass)] hover:border-[var(--apple-glass-border)]'}`}
          >
            {activeProtocol === p.id && (
              <div className="absolute inset-0 opacity-10 pointer-events-none" style={{ background: `linear-gradient(45deg, transparent, ${p.color}, transparent)` }} />
            )}
            <span className="text-[10px] font-bold tracking-[0.15em] relative z-10 transition-colors uppercase" style={{ color: activeProtocol === p.id ? p.color : 'var(--apple-text)' }}>
              {p.name}
            </span>
            <span className="text-[9px] text-[var(--apple-text-muted)] font-medium tracking-wide relative z-10 group-hover:text-[var(--apple-text)] transition-colors">
              {p.desc}
            </span>
          </button>
        ))}
      </div>

      {activeProtocol && (
        <div className="p-4 rounded-xl bg-[#ff3b30]/10 border border-[#ff3b30]/20 flex items-center justify-between shadow-inner animate-in slide-in-from-bottom-2 z-10">
          <div>
            <p className="text-[10px] text-[#ff3b30] font-bold tracking-[0.2em] uppercase drop-shadow-md">Estado Crítico: Protocolo {activeProtocol.toUpperCase()} INICIADO</p>
            <p className="text-[9px] text-[#ff3b30]/80 mt-1 uppercase font-medium">Sistemas bajo control de IA centralizada.</p>
          </div>
          <div className="w-6 h-6 rounded-md border border-[#ff3b30]/30 flex items-center justify-center animate-pulse shadow-[0_0_15px_rgba(255,59,48,0.4)]">
            <div className="w-2 h-2 bg-[#ff3b30] rounded-sm" />
          </div>
        </div>
      )}

      <div className="mt-auto flex flex-col justify-end bg-black/60 p-4 rounded-xl border border-[var(--apple-glass-border)] shadow-inner z-10 relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-4 bg-gradient-to-b from-black/60 to-transparent pointer-events-none z-20" />
        <div className="font-mono flex flex-col gap-1 z-10">
          {logs.map((log, index) => (
            <div key={index} className={`text-[9px] tracking-wider transition-all duration-500 font-medium ${index === 0 ? 'text-[#00ff88] drop-shadow-[0_0_5px_rgba(0,255,136,0.5)]' : 'text-[var(--apple-text-muted)]'}`} style={{ opacity: Math.max(0.2, 1 - index * 0.25) }}>
              <span className="opacity-50 mr-2">{'>'}</span>{log}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const WeatherContent: React.FC<{ content: string, themeColor: string }> = ({ content, themeColor }) => {
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    try {
      const parsed = JSON.parse(content);
      setData(parsed);
    } catch (e) {
      console.error("Invalid weather data", e);
    }
  }, [content]);

  if (!data) {
    return <div className="flex w-full h-full justify-center items-center font-mono text-[var(--apple-text-muted)] p-8">Cargando datos climáticos...</div>;
  }

  const { location, temperature, condition, humidity, wind } = data;
  const isRaining = condition?.toLowerCase().includes('lluvia') || condition?.toLowerCase().includes('rain');
  const isCloudy = condition?.toLowerCase().includes('nublado') || condition?.toLowerCase().includes('cloud');

  return (
    <div className="w-full h-full min-h-[300px] flex flex-col font-sans text-[var(--apple-text)] p-4 relative overflow-hidden bg-gradient-to-br from-[var(--apple-glass)] to-[var(--apple-glass)] rounded-xl animate-in fade-in duration-500">
      <div className="absolute top-[-50px] right-[-50px] w-40 h-40 bg-[var(--apple-glass-border)] rounded-full blur-[60px] opacity-20 pointer-events-none" />
      
      <div className="flex flex-col items-center justify-center mt-4 z-10">
        <h2 className="text-xl font-medium tracking-wide uppercase">{location || 'Ubicación Desconocida'}</h2>
        <div className="flex items-center gap-4 mt-6">
          <div className="relative">
            {isRaining ? (
              <CloudRain size={64} className="text-[#00c8ff] animate-pulse drop-shadow-[0_0_15px_rgba(0,200,255,0.4)]" />
            ) : isCloudy ? (
              <Cloud size={64} className="text-[#a0aec0] animate-bounce-slow drop-shadow-[0_0_15px_rgba(160,174,192,0.3)]" />
            ) : (
              <Sun size={64} className="text-[#ffbd2e] animate-spin-slow drop-shadow-[0_0_20px_rgba(255,189,46,0.5)]" />
            )}
          </div>
          <div className="text-6xl font-light tracking-tighter" style={{ color: themeColor }}>
            {temperature ? `${Math.round(temperature)}°` : '--°'}
          </div>
        </div>
        <div className="text-sm tracking-widest uppercase text-[var(--apple-text-muted)] mt-2 font-semibold">
          {condition || 'Desconocido'}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 mt-auto z-10">
        <div className="glass-panel p-4 flex flex-col items-center rounded-xl bg-black/20 border border-[var(--apple-glass-border)]">
          <Wind size={20} className="mb-2 text-[#a0aec0]" />
          <span className="text-xs text-[var(--apple-text-muted)] uppercase tracking-widest">Viento</span>
          <span className="text-sm font-medium mt-1">{wind || '--'} km/h</span>
        </div>
        <div className="glass-panel p-4 flex flex-col items-center rounded-xl bg-black/20 border border-[var(--apple-glass-border)]">
          <Droplets size={20} className="mb-2 text-[#00c8ff]" />
          <span className="text-xs text-[var(--apple-text-muted)] uppercase tracking-widest">Humedad</span>
          <span className="text-sm font-medium mt-1">{humidity || '--'}%</span>
        </div>
      </div>
    </div>
  );
};

const EnjambreContent: React.FC<{
  themeColor: string;
  agentChain?: {
    id?: string;
    isActive: boolean;
    mainGoal?: string;
    tasks: any[];
    currentStep: number;
    totalSteps: number;
    errorCount: number;
  };
  setAgentChain?: React.Dispatch<React.SetStateAction<any>>;
  isAgentCancelledRef?: any;
  enjambreHistory?: any[];
}> = ({ themeColor, agentChain, setAgentChain, isAgentCancelledRef, enjambreHistory }) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [showHistory, setShowHistory] = useState(false);

  const isActive = agentChain?.isActive;
  const tasks = agentChain?.tasks || [];
  const currentStep = agentChain?.currentStep || 0;
  const totalSteps = agentChain?.totalSteps || 0;
  const errorCount = agentChain?.errorCount || 0;

  const handleAbort = () => {
    if (isAgentCancelledRef) {
      isAgentCancelledRef.current = true;
    }
    if (setAgentChain) {
      setAgentChain(prev => ({
        ...prev,
        isActive: false,
        tasks: prev.tasks.map((t: any) => t.status === "running" ? { ...t, status: "error" as const, description: "Secuencia Abortada por el usuario" } : t)
      }));
    }
    if (typeof window !== "undefined") {
      (window as any).showLunesToast?.("Protocolo E.N.J.A.M.B.R.E. abortado.", "warning");
    }
  };

  const filteredTasks = tasks.filter(t => 
    t.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
    (t.description || "").toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="w-full h-full min-h-[450px] flex flex-col font-sans text-white relative select-none">
      {/* Header Indicator & Actions */}
      <div className="flex items-center justify-between pb-3 border-b border-white/10 mb-3">
        <div className="flex items-center gap-2">
          {isActive ? (
            <div className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-cyan-500"></span>
            </div>
          ) : (
            <div className="h-2 w-2 rounded-full bg-slate-600" />
          )}
          <span className="text-[10px] uppercase tracking-widest font-semibold text-cyan-400 font-mono">
            {isActive ? "Secuencia Activa" : "Sistemas en Espera"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {isActive && (
            <button
              onClick={handleAbort}
              className="flex items-center gap-1 px-2.5 py-1 text-[9px] font-bold uppercase rounded-md bg-rose-500/20 hover:bg-rose-500/35 text-rose-400 border border-rose-500/30 transition-all hover:scale-105 select-none"
            >
              <Ban size={10} />
              Abortar
            </button>
          )}

          <button
            onClick={() => setShowHistory(!showHistory)}
            className={`p-1 rounded-md border transition-colors ${showHistory ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300' : 'bg-white/5 border-white/10 text-slate-400 hover:text-cyan-400'}`}
            title="Ver Historial E.N.J.A.M.B.R.E."
          >
            <History size={12} />
          </button>
        </div>
      </div>

      {/* Progress Monitor */}
      {isActive && (
        <div className="mb-4 p-3 bg-white/[0.02] border border-white/5 rounded-xl">
          <div className="flex justify-between text-[9px] text-slate-400 uppercase font-mono tracking-widest mb-1.5">
            <span>Progreso de Tareas</span>
            <span className="tabular-nums font-bold text-cyan-400">
              {currentStep} / {totalSteps} ({Math.round((currentStep / (totalSteps || 1)) * 100)}%)
            </span>
          </div>
          <div className="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden border border-white/5 relative">
            <div className="absolute inset-0 bg-cyan-500/10 animate-pulse"></div>
            <motion.div 
              className="h-full bg-gradient-to-r from-cyan-600 to-cyan-400 rounded-full relative z-10 shadow-[0_0_10px_rgba(6,182,212,0.8)]"
              animate={{ width: `${(currentStep / (totalSteps || 1)) * 100}%` }}
              transition={{ type: "spring", stiffness: 80, damping: 15 }}
            />
          </div>
          <div className="flex justify-between text-[8px] text-slate-500 mt-1 font-mono">
            <span>Alertas Totales: {errorCount}</span>
            <span className="truncate max-w-[150px]" title={agentChain?.mainGoal}>Goal: {agentChain?.mainGoal || "Ninguna"}</span>
          </div>
        </div>
      )}

      {/* Main List */}
      <div className="flex-1 overflow-y-auto min-h-[250px] max-h-[380px] pr-1 space-y-2 no-scrollbar">
        {showHistory ? (
          <div className="space-y-3">
            <span className="text-[10px] font-mono text-cyan-400 uppercase tracking-widest block mb-1">Historial de Ejecuciones</span>
            {(!enjambreHistory || enjambreHistory.length === 0) ? (
              <p className="text-xs text-slate-500 italic text-center py-4">No hay historial de misiones previas.</p>
            ) : (
              enjambreHistory.slice().reverse().map((hist: any) => (
                <div key={hist.id} className="p-3 bg-white/[0.02] border border-white/5 rounded-xl text-left">
                  <div className="flex justify-between items-start mb-1.5">
                    <span className="text-[9px] text-cyan-400 font-mono"><Clock size={10} className="inline mr-1" />{new Date(hist.timestamp).toLocaleTimeString()}</span>
                  </div>
                  <p className="text-xs text-slate-300 font-medium leading-normal mb-2">{hist.mainGoal}</p>
                  <div className="flex flex-wrap gap-1">
                    {hist.tasks.map((t: any, idx: number) => (
                      <div 
                        key={idx} 
                        className={`w-2.5 h-2.5 rounded-full ${t.status === 'completed' ? 'bg-green-500' : t.status === 'error' ? 'bg-rose-500' : 'bg-slate-600'}`} 
                        title={`[${t.role || 'Agente'}] ${t.name}`} 
                      />
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          <>
            {/* Search filter input */}
            <div className="relative mb-3">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" size={11} />
              <input 
                type="text" 
                placeholder="Filtrar sub-agentes..." 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-white/[0.03] border border-white/5 rounded-lg pl-7 pr-3 py-1.5 text-xs text-cyan-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/30 font-sans"
              />
            </div>

            {filteredTasks.length === 0 ? (
              <div className="text-center py-12 text-slate-500 text-xs italic">
                {isActive ? "No se encontraron sub-agentes corporativos coincidiendo." : "Lanza una tarea por el chat usando el protocolo E.N.J.A.M.B.R.E."}
              </div>
            ) : (
              filteredTasks.map((task: any, index: number) => {
                const isCompleted = task.status === "completed";
                const isRunning = task.status === "running";
                const isError = task.status === "error";
                const isPending = task.status === "pending";
                const isPaused = task.status === "paused";

                return (
                  <div
                    key={task.id || index}
                    className={`p-3 rounded-xl border transition-all flex gap-3 relative overflow-hidden backdrop-blur-sm text-left ${
                      isRunning 
                        ? "bg-cyan-500/[0.02] border-cyan-500/20 text-cyan-200 shadow-[0_0_10px_rgba(6,182,212,0.05)]" 
                        : isCompleted 
                        ? "bg-green-500/[0.01] border-green-500/10 text-slate-300 opacity-90" 
                        : isError 
                        ? "bg-rose-500/[0.02] border-rose-500/25 text-rose-200" 
                        : isPaused
                        ? "bg-amber-500/[0.02] border-amber-500/20 text-amber-200"
                        : "bg-white/[0.01] border-white/5 text-slate-500 opacity-60"
                    }`}
                  >
                    {/* Role Avatar */}
                    <div className="w-8 h-8 rounded-lg bg-white/[0.03] border border-white/5 flex items-center justify-center shrink-0">
                      <span className="text-sm">{task.avatarCode || "🤖"}</span>
                    </div>

                    {/* Task Info */}
                    <div className="flex-1 flex flex-col overflow-hidden min-w-0 font-sans text-left">
                      <div className="flex items-center justify-between gap-1">
                        <span className={`text-xs font-semibold truncate ${isCompleted ? 'line-through text-slate-500' : 'text-slate-200'}`}>
                          {task.name}
                        </span>
                        <span className="text-[8px] font-mono uppercase bg-white/[0.05] border border-white/5 px-1.5 py-0.5 rounded text-slate-400 shrink-0">
                          {task.department || "Operación"}
                        </span>
                      </div>
                      <span className="text-[10px] leading-relaxed opacity-75 mt-1 font-mono truncate text-slate-400">
                        {task.description || "Esperando turno..."}
                      </span>
                    </div>

                    {/* Controls & Status indicators */}
                    <div className="shrink-0 flex items-center ml-1">
                      {isCompleted && <CheckCircle className="text-green-400 animate-in zoom-in-50 duration-300" size={14} />}
                      {isError && <AlertCircle className="text-rose-400" size={14} />}
                      {isRunning && <span className="w-3.5 h-3.5 border-2 border-cyan-400 border-t-transparent rounded-full animate-spin" />}
                      {isPending && <span className="w-3.5 h-3.5 border border-dashed border-slate-500 rounded-full" />}
                      
                      {(isPending || isPaused || isRunning) && task.id !== "analyze" && setAgentChain && (
                        <button
                          onClick={() => {
                            setAgentChain(prev => {
                              const arr = [...prev.tasks];
                              const idx = arr.findIndex((t: any) => t.id === task.id);
                              if (idx !== -1) {
                                arr[idx] = { ...arr[idx], status: isPaused ? "pending" : "paused" };
                              }
                              return { ...prev, tasks: arr };
                            });
                          }}
                          className={`p-1.5 rounded-full hover:bg-white/[0.05] ml-2 transition-colors ${isPaused ? 'text-green-400' : 'text-amber-400'}`}
                        >
                          {isPaused ? <Play size={10} fill="currentColor" /> : <Pause size={10} fill="currentColor" />}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}
      </div>
    </div>
  );
};
