import React, { useState, useRef, useEffect } from "react";
import { ChatMessage, Project } from "../types";
import { Send, Loader2, Mic, MicOff, ChevronDown, Check, Copy, Globe, MapPin, Sparkles, X, Plus, Paperclip, Brain, FolderOpen, Search, FileSearch, Globe2, Image, FolderPlus, StopCircle } from "lucide-react";
import Markdown from "react-markdown";
import { transcribeAudio, MODELS_CONFIG } from "../services/ai";

interface ChatProps {
  messages: ChatMessage[];
  onSendMessage: (text: string, attachmentUrl?: string) => void;
  isLoading: boolean;
  currentModelOverride?: string | null;
  onModelOverrideChange?: (model: string | null) => void;
  selectedMediaUrl?: string | null;
  isSpeaking?: boolean;
  currentMode?: string;
  projects?: Project[];
  activeProjectId?: string | null;
  onProjectChange?: (id: string | null) => void;
  onCreateProject?: (name: string) => void;
  reasoningEnabled?: boolean;
  onReasoningToggle?: () => void;
  reasoningLevel?: string;
  onReasoningLevelChange?: (level: string) => void;
  onStopSpeaking?: () => void;
}

export default function Chat({
  messages, onSendMessage, isLoading,
  currentModelOverride, onModelOverrideChange,
  selectedMediaUrl, isSpeaking, currentMode,
  projects = [], activeProjectId, onProjectChange,
  onCreateProject, reasoningEnabled, onReasoningToggle,
  reasoningLevel, onReasoningLevelChange,
  onStopSpeaking,
}: ChatProps) {
  const [input, setInput] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [audioVolumes, setAudioVolumes] = useState<number[]>(Array(24).fill(4));
  const [modelOpen, setModelOpen] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [plusOpen, setPlusOpen] = useState(false);
  const [projectSearch, setProjectSearch] = useState("");
  const [newProjectName, setNewProjectName] = useState("");
  const [showNewProject, setShowNewProject] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const lastSoundRef = useRef(Date.now());
  const hasSpokenRef = useRef(false);
  const plusRef = useRef<HTMLDivElement>(null);

  const activeKey = currentModelOverride || "gemini-3.1-flash-lite";
  const activeCfg = MODELS_CONFIG[activeKey];

  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);
  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (plusRef.current && !plusRef.current.contains(e.target as Node)) setPlusOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  const activeProject = projects.find(p => p.id === activeProjectId);

  const cleanup = () => {
    if (animRef.current) cancelAnimationFrame(animRef.current);
    if (sourceRef.current) try { sourceRef.current.disconnect(); } catch {}
    if (audioCtxRef.current) audioCtxRef.current.close().catch(() => {});
    if (streamRef.current) streamRef.current.getTracks().forEach(t => { try { t.stop(); } catch {} });
    mediaRecorderRef.current = null; analyserRef.current = null; sourceRef.current = null; streamRef.current = null;
  };

  useEffect(() => () => cleanup(), []);

  const toggleRecord = async () => {
    if (isRecording) {
      if (mediaRecorderRef.current?.state !== "inactive") mediaRecorderRef.current.stop();
      cleanup(); setIsRecording(false); return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream; audioChunksRef.current = [];
      lastSoundRef.current = Date.now(); hasSpokenRef.current = false;

      let mr: MediaRecorder;
      try { mr = new MediaRecorder(stream, { mimeType: "audio/webm" }); } catch { mr = new MediaRecorder(stream); }
      mr.ondataavailable = e => { if (e.data?.size > 0) audioChunksRef.current.push(e.data); };
      mr.onstop = async () => {
        const blob = new Blob(audioChunksRef.current, { type: mr.mimeType || "audio/webm" });
        if (blob.size > 0) {
          try {
            setInput("Escuchando...");
            const t = await transcribeAudio(blob);
            if (t?.trim()) { setInput(t); onSendMessage(t, selectedMediaUrl || undefined); setInput(""); }
            else setInput("");
          } catch { setInput(""); }
        }
      };

      const actx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const anl = actx.createAnalyser(); anl.fftSize = 64;
      const src = actx.createMediaStreamSource(stream); src.connect(anl);
      audioCtxRef.current = actx; analyserRef.current = anl; sourceRef.current = src;
      const buf = new Uint8Array(anl.frequencyBinCount);

      const update = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteFrequencyData(buf);
        const avg = buf.reduce((a, v) => a + v, 0) / buf.length;
        const now = Date.now();
        if (avg > 15) { lastSoundRef.current = now; hasSpokenRef.current = true; }
        else if (hasSpokenRef.current && now - lastSoundRef.current > 2800) {
          if (mediaRecorderRef.current?.state !== "inactive") mediaRecorderRef.current.stop();
          cleanup(); setIsRecording(false); return;
        } else if (!hasSpokenRef.current && now - lastSoundRef.current > 7000) {
          if (mediaRecorderRef.current?.state !== "inactive") mediaRecorderRef.current.stop();
          cleanup(); setIsRecording(false); return;
        }
        const vols: number[] = [];
        for (let i = 0; i < 24; i++) {
          const idx = Math.floor((i / 24) * buf.length);
          vols.push(Math.max(2, (buf[idx] || 0) / 255 * 28));
        }
        setAudioVolumes(vols);
        animRef.current = requestAnimationFrame(update);
      };

      mediaRecorderRef.current = mr; mr.start(); setIsRecording(true);
      setTimeout(() => update(), 50);
    } catch { (window as any).showLunesToast?.("No se pudo acceder al micrófono.", "error"); }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() && !selectedMediaUrl || isLoading) return;
    if (selectedMediaUrl && activeCfg && !activeCfg.multimodal) {
      (window as any).showLunesToast?.("El modelo actual no soporta imágenes. Cambia a Gemini para usar imágenes.", "warning");
      return;
    }
    onSendMessage(input, selectedMediaUrl || undefined); setInput("");
  };

  const handleCopy = (text: string, idx: number) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedIdx(idx); setTimeout(() => setCopiedIdx(null), 2000);
    });
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    Array.from(files).forEach(file => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const url = ev.target?.result as string;
        onSendMessage(`[Archivo: ${file.name}]`, url);
        setPlusOpen(false);
      };
      reader.readAsDataURL(file);
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    if (activeCfg && !activeCfg.multimodal) {
      (window as any).showLunesToast?.("El modelo actual no soporta imágenes. Cambia a Gemini.", "warning");
      if (imageInputRef.current) imageInputRef.current.value = "";
      return;
    }
    Array.from(files).forEach(file => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const url = ev.target?.result as string;
        onSendMessage(`[Imagen: ${file.name}]`, url);
        setPlusOpen(false);
      };
      reader.readAsDataURL(file);
    });
    if (imageInputRef.current) imageInputRef.current.value = "";
  };

  const filteredProjects = projects.filter(p =>
    !projectSearch || p.name.toLowerCase().includes(projectSearch.toLowerCase())
  );

  return (
    <div className="flex flex-col h-full bg-[#212121]">
      {/* Minimal top bar */}
      <div className="h-11 flex items-center justify-between px-5 border-b border-[rgba(255,255,255,0.06)] shrink-0 bg-[#212121]">
        <div className="flex items-center gap-2 text-[13px] text-[#b4b4b4] select-none">
          <Sparkles size={14} className="text-[#8e8e8e]" />
          <span className="font-medium">L.U.N.E.S</span>
          {activeProject && (
            <span className="text-[11px] bg-[#2f2f2f] px-2 py-0.5 rounded-md text-[#b4b4b4]">{activeProject.name}</span>
          )}
          {currentMode && currentMode !== "normal" && (
            <span className="text-[11px] bg-[#2f2f2f] px-2 py-0.5 rounded-md text-[#8e8e8e]">{currentMode}</span>
          )}
          {reasoningEnabled && (
            <span className="text-[11px] bg-[#2f2f2f] px-2 py-0.5 rounded-md text-amber-400 flex items-center gap-1"><Brain size={11} />Razonamiento</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Reasoning quick toggle + level */}
          {activeCfg?.supportsThinking && (
            <div className="flex items-center gap-0.5">
              <button
                onClick={onReasoningToggle}
                className={`p-1.5 rounded-lg transition-all duration-150 hover:scale-105 active:scale-95 ${reasoningEnabled ? 'bg-amber-500/20 text-amber-400' : 'text-[#8e8e8e] hover:text-[#ececec] hover:bg-[#2f2f2f]'}`}
                title="Razonamiento"
              >
                <Brain size={15} />
              </button>
              {reasoningEnabled && (
                <select
                  value={reasoningLevel || "low"}
                  onChange={e => onReasoningLevelChange?.(e.target.value)}
                  className="bg-[#2f2f2f] border border-[rgba(255,255,255,0.06)] rounded-lg px-1.5 py-1 text-[11px] text-[#b4b4b4] outline-none cursor-pointer hover:border-[rgba(255,255,255,0.15)]"
                >
                  <option value="low">Low</option>
                  <option value="mid">Mid</option>
                  <option value="high">High</option>
                  <option value="max">Max</option>
                </select>
              )}
            </div>
          )}

          {/* Model selector */}
          <div className="relative">
            <button
              onClick={() => setModelOpen(!modelOpen)}
              className="flex items-center gap-1.5 text-[12px] text-[#b4b4b4] px-2.5 py-1 rounded-lg hover:bg-[#2f2f2f] transition-colors"
            >
              <span>{activeCfg?.name || "Gemini"}</span>
              <ChevronDown size={12} className={`transition ${modelOpen ? "rotate-180" : ""}`} />
            </button>
            {modelOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setModelOpen(false)} />
                <div className="absolute right-0 top-full mt-1 w-64 glass-dropdown z-50 overflow-hidden animate-fade-in">
                  <div className="p-1.5">
                    {Object.entries(MODELS_CONFIG).map(([key, cfg]) => (
                      <button
                        key={key}
                        onClick={() => { onModelOverrideChange?.(key); setModelOpen(false); }}
                        className={`w-full text-left px-3 py-2.5 rounded-lg text-[13px] transition-colors flex items-center justify-between ${activeKey === key ? "bg-[#3b3b3b] text-[#ececec]" : "text-[#b4b4b4] hover:bg-[#3b3b3b]"}`}
                      >
                        <div>
                          <div className="font-medium">{cfg.name}</div>
                          <div className="text-[11px] text-[#8e8e8e]">{cfg.provider}{cfg.multimodal ? ' · Multimodal' : ''}{cfg.supportsThinking ? ' · Thinking' : ''}</div>
                        </div>
                        {activeKey === key && <Check size={14} className="text-[#ececec] shrink-0" />}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="max-w-[768px] mx-auto space-y-6">
          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full min-h-[300px] text-center">
              <div className="w-12 h-12 rounded-full bg-[#2f2f2f] flex items-center justify-center mb-4">
                <Sparkles size={20} className="text-[#8e8e8e]" />
              </div>
              <p className="text-[#8e8e8e] text-sm">¿En qué puedo ayudarte?</p>
            </div>
          ) : (
            messages.map((msg, idx) => {
              const isLast = idx === messages.length - 1;
              const isSpeakingModel = isLast && msg.role === "model" && isSpeaking;
              return (
                <div key={msg.id} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[85%] ${msg.role === "user" ? "order-1" : "order-1"}`}>
                    {msg.role === "model" && (
                      <div className="flex items-center gap-2 mb-1.5 ml-1">
                        <div className="w-5 h-5 rounded-full bg-[#2f2f2f] flex items-center justify-center">
                          <Sparkles size={10} className="text-[#8e8e8e]" />
                        </div>
                        <span className="text-[11px] font-medium text-[#8e8e8e]">L.U.N.E.S</span>
                      </div>
                    )}
                    <div className={`rounded-2xl px-4 py-3 text-[15px] leading-relaxed ${
                      msg.role === "user"
                        ? "bg-[#2f2f2f] text-[#ececec] rounded-br-md"
                        : "text-[#ececec]"
                    }`}>
                      <Markdown
                        components={{
                          code({ inline, className, children, ...props }: any) {
                            const match = /language-(\w+)/.exec(className || "");
                            if (!inline && match && ["cpp","arduino","c","c++","mermaid","html"].includes(match[1])) return null;
                            if (inline) return <code className="bg-[#171717] px-1.5 py-0.5 rounded text-[13px] text-[#ececec]" {...props}>{children}</code>;
                            return (
                              <div className="relative group my-3">
                                <div className="bg-[#171717] rounded-xl overflow-hidden border border-[rgba(255,255,255,0.06)]">
                                  <div className="flex items-center justify-between px-3 py-1.5 border-b border-[rgba(255,255,255,0.04)]">
                                    <span className="text-[11px] text-[#8e8e8e]">{match?.[1] || "code"}</span>
                                    <button onClick={() => handleCopy(String(children), idx)} className="text-[#8e8e8e] hover:text-[#ececec] p-1">
                                      {copiedIdx === idx ? <Check size={13} /> : <Copy size={13} />}
                                    </button>
                                  </div>
                                  <pre className="p-3 overflow-x-auto"><code className={`text-[13px] text-[#ececec] ${className||""}`} {...props}>{children}</code></pre>
                                </div>
                              </div>
                            );
                          },
                        }}
                      >
                        {msg.text}
                      </Markdown>
                      {msg.groundingChunks?.length > 0 && (
                        <div className="mt-3 pt-3 border-t border-[rgba(255,255,255,0.06)] flex flex-wrap gap-2">
                          {msg.groundingChunks.map((chunk: any, i: number) => {
                            const uri = chunk.web?.uri || chunk.maps?.uri;
                            const title = chunk.web?.title || chunk.maps?.title || uri;
                            if (!uri) return null;
                            return (
                              <a key={i} href={uri} target="_blank" rel="noopener noreferrer"
                                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2f2f2f] hover:bg-[#3b3b3b] text-[11px] text-[#b4b4b4] transition-colors">
                                {chunk.maps ? <MapPin size={11} /> : <Globe size={11} />}
                                <span className="truncate max-w-[160px]">{title}</span>
                              </a>
                            );
                          })}
                        </div>
                      )}
                      {msg.attachments?.length > 0 && (
                        <div className="mt-3 pt-3 border-t border-[rgba(255,255,255,0.06)] flex gap-2">
                          {msg.attachments.map((att, i) => (
                            <div key={i} className="w-16 h-16 rounded-xl overflow-hidden border border-[rgba(255,255,255,0.1)]">
                              <img src={att.url} alt={att.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                            </div>
                          ))}
                        </div>
                      )}
                      {isSpeakingModel && (
                        <div className="flex items-center gap-1 mt-2 ml-1">
                          <div className="flex gap-0.5">
                            {[0,1,2].map(i => <div key={i} className="w-1 h-4 bg-[#8e8e8e] rounded-full animate-pulse-dot" style={{ animationDelay: `${i*0.15}s` }} />)}
                          </div>
                        </div>
                      )}
                    </div>
                    {msg.role === "model" && (
                      <button onClick={() => handleCopy(msg.text, idx)}
                        className="ml-1 mt-1 p-1 rounded-md hover:bg-[#2f2f2f] text-[#8e8e8e] hover:text-[#ececec] transition-colors">
                        {copiedIdx === idx ? <Check size={13} /> : <Copy size={13} />}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
          {isLoading && (
            <div className="flex justify-start">
              <div className="flex items-center gap-2 px-4 py-3 text-[#8e8e8e] text-sm">
                <Loader2 size={14} className="animate-spin" />
                <span>L.U.N.E.S está pensando...</span>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Selected image indicator */}
      {selectedMediaUrl && (
        <div className="max-w-[768px] mx-auto px-4 pb-2">
          <div className="flex items-center gap-2 bg-[#2f2f2f] rounded-xl px-3 py-2 w-fit">
            <div className="w-8 h-8 rounded-lg overflow-hidden border border-[rgba(255,255,255,0.1)]">
              <img src={selectedMediaUrl} alt="selected" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
            </div>
            <span className="text-[12px] text-[#b4b4b4]">Imagen adjunta</span>
          </div>
        </div>
      )}

      {/* Input area - ChatGPT pill style */}
      <div className="px-4 pb-4 pt-2">
        <div className="max-w-[768px] mx-auto">
          {isRecording ? (
            <div className="bg-[#2f2f2f] rounded-2xl px-5 py-3.5 flex items-center gap-4 border border-[rgba(255,255,255,0.08)]">
              <div className="flex items-center gap-2 shrink-0">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute h-full w-full rounded-full bg-red-500 opacity-60" />
                  <span className="relative rounded-full h-2.5 w-2.5 bg-red-500" />
                </span>
                <span className="text-[11px] text-red-400 font-medium">REC</span>
              </div>
              <div className="flex items-center justify-center gap-[2px] flex-1 h-8">
                {audioVolumes.map((v, i) => (
                  <div key={i} className="w-[3px] rounded-full bg-[#b4b4b4]" style={{ height: v, transition: "height 0.08s ease" }} />
                ))}
              </div>
              <button onClick={toggleRecord} className="p-2 rounded-full bg-red-500/20 text-red-400 hover:bg-red-500/30 transition-colors">
                <MicOff size={16} />
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="relative">
              <input type="file" ref={fileInputRef} className="hidden" multiple onChange={handleFileUpload} accept=".pdf,.doc,.docx,.txt,.csv,.json,.xml,.html,.js,.ts,.py,.cpp,.java,.zip,.rar,.glb,.gltf,.obj,.fbx,.stl,.ply" />
              <input type="file" ref={imageInputRef} className="hidden" multiple onChange={handleImageUpload} accept="image/*" />
              
              <div className="glass-input rounded-2xl flex items-center px-3">
                {/* Plus button with dropdown */}
                <div ref={plusRef} className="relative">
                  <button type="button" onClick={() => setPlusOpen(!plusOpen)}
                    className={`p-2 rounded-full transition-all duration-150 hover:scale-110 active:scale-90 ${plusOpen ? 'bg-[#3b3b3b] text-[#ececec]' : 'text-[#8e8e8e] hover:text-[#ececec] hover:bg-[#3b3b3b]'}`}>
                    <Plus size={18} />
                  </button>
                  
                  {plusOpen && (
                    <div className="absolute bottom-full left-0 mb-2 w-72 glass-dropdown z-50 overflow-hidden animate-fade-in rounded-xl border border-[rgba(255,255,255,0.08)] shadow-2xl">
                      <div className="p-2">
                        {/* Upload Image */}
                        <button onClick={() => { imageInputRef.current?.click(); }}
                          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] text-[#b4b4b4] hover:bg-[#3b3b3b] hover:text-[#ececec] transition-colors text-left">
                          <Image size={17} className="text-blue-400" />
                          <div>
                            <div className="font-medium">Subir imagen</div>
                            <div className="text-[11px] text-[#8e8e8e]">Adjunta imágenes a la conversación</div>
                          </div>
                        </button>
                        
                        {/* Upload File */}
                        <button onClick={() => { fileInputRef.current?.click(); }}
                          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] text-[#b4b4b4] hover:bg-[#3b3b3b] hover:text-[#ececec] transition-colors text-left">
                          <Paperclip size={17} className="text-purple-400" />
                          <div>
                            <div className="font-medium">Subir archivo</div>
                            <div className="text-[11px] text-[#8e8e8e]">PDF, DOC, código, modelos 3D</div>
                          </div>
                        </button>
                        
                        {activeCfg?.supportsThinking && (
                          <button onClick={() => { onReasoningToggle?.(); setPlusOpen(false); }}
                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] transition-colors text-left ${reasoningEnabled ? 'bg-amber-500/10 text-amber-400' : 'text-[#b4b4b4] hover:bg-[#3b3b3b] hover:text-[#ececec]'}`}>
                            <Brain size={17} className={reasoningEnabled ? 'text-amber-400' : 'text-amber-500'} />
                            <div>
                              <div className="font-medium">Razonamiento {reasoningEnabled ? '· Activado' : ''}</div>
                              <div className="text-[11px] text-[#8e8e8e]">Activa el pensamiento profundo del modelo</div>
                            </div>
                          </button>
                        )}

                        <div className="my-1.5 border-t border-[rgba(255,255,255,0.06)]" />

                        {/* Projects section */}
                        <div className="px-3 py-1">
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="text-[11px] text-[#8e8e8e] uppercase tracking-wider font-medium">Proyectos</span>
                            <button onClick={() => { setShowNewProject(true); setNewProjectName(""); }}
                              className="p-1 rounded-md hover:bg-[#3b3b3b] text-[#8e8e8e] hover:text-[#ececec] transition-colors">
                              <FolderPlus size={14} />
                            </button>
                          </div>
                          
                          {showNewProject && (
                            <div className="flex items-center gap-2 mb-2">
                              <input
                                autoFocus
                                value={newProjectName}
                                onChange={e => setNewProjectName(e.target.value)}
                                onKeyDown={e => {
                                  if (e.key === "Enter" && newProjectName.trim()) {
                                    onCreateProject?.(newProjectName.trim());
                                    setNewProjectName(""); setShowNewProject(false);
                                  }
                                  if (e.key === "Escape") { setShowNewProject(false); setNewProjectName(""); }
                                }}
                                placeholder="Nombre del proyecto..."
                                className="flex-1 bg-[#171717] border border-[rgba(255,255,255,0.08)] rounded-lg px-2.5 py-1.5 text-[12px] text-[#ececec] outline-none focus:border-[rgba(255,255,255,0.2)]"
                              />
                              <button onClick={() => { if (newProjectName.trim()) { onCreateProject?.(newProjectName.trim()); setNewProjectName(""); setShowNewProject(false); } }}
                                className="p-1.5 rounded-lg bg-[#3b3b3b] text-[#ececec] hover:bg-[#4b4b4b] transition-colors">
                                <Check size={14} />
                              </button>
                            </div>
                          )}

                          {projects.length > 0 && (
                            <input
                              value={projectSearch}
                              onChange={e => setProjectSearch(e.target.value)}
                              placeholder="Buscar proyectos..."
                              className="w-full bg-[#171717] border border-[rgba(255,255,255,0.06)] rounded-lg px-2.5 py-1.5 text-[12px] text-[#ececec] outline-none focus:border-[rgba(255,255,255,0.15)] mb-2"
                            />
                          )}

                          <div className="max-h-[180px] overflow-y-auto space-y-0.5">
                            {activeProjectId && (
                              <button onClick={() => { onProjectChange?.(null); setPlusOpen(false); }}
                                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-[12px] text-[#b4b4b4] hover:bg-[#3b3b3b] transition-colors text-left">
                                <FolderOpen size={14} className="text-[#8e8e8e]" />
                                <span>Todos los chats</span>
                              </button>
                            )}
                            {filteredProjects.map(p => (
                              <button key={p.id} onClick={() => { onProjectChange?.(p.id); setPlusOpen(false); }}
                                className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-[12px] transition-colors text-left ${activeProjectId === p.id ? 'bg-[#3b3b3b] text-[#ececec]' : 'text-[#b4b4b4] hover:bg-[#3b3b3b]'}`}>
                                <FolderOpen size={14} className={activeProjectId === p.id ? 'text-[#ececec]' : 'text-[#8e8e8e]'} />
                                <span className="truncate">{p.name}</span>
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="my-1.5 border-t border-[rgba(255,255,255,0.06)]" />

                        {/* Deep Research */}
                        <button onClick={() => { onSendMessage("Realiza una investigación avanzada y detallada sobre este tema."); setPlusOpen(false); }}
                          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] text-[#b4b4b4] hover:bg-[#3b3b3b] hover:text-[#ececec] transition-colors text-left">
                          <FileSearch size={17} className="text-emerald-400" />
                          <div>
                            <div className="font-medium">Investigación avanzada</div>
                            <div className="text-[11px] text-[#8e8e8e]">Análisis profundo con fuentes y referencias</div>
                          </div>
                        </button>

                        {/* Search Web */}
                        <button onClick={() => { onSendMessage("Busca en internet información actualizada sobre este tema."); setPlusOpen(false); }}
                          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] text-[#b4b4b4] hover:bg-[#3b3b3b] hover:text-[#ececec] transition-colors text-left">
                          <Globe2 size={17} className="text-cyan-400" />
                          <div>
                            <div className="font-medium">Buscar en internet</div>
                            <div className="text-[11px] text-[#8e8e8e]">Búsqueda web con resultados actualizados</div>
                          </div>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <input
                  ref={inputRef}
                  type="text"
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  placeholder="Envía un mensaje a L.U.N.E.S..."
                  className="flex-1 bg-transparent py-3.5 text-[15px] text-[#ececec] placeholder-[#8e8e8e] outline-none"
                  disabled={isLoading}
                />
                <div className="flex items-center gap-1">
                  {isSpeaking && onStopSpeaking ? (
                    <button type="button" onClick={onStopSpeaking}
                      className="p-2 rounded-full text-[#ececec] bg-red-500/20 hover:bg-red-500/40 transition-all duration-150 hover:scale-110 active:scale-90"
                      title="Detener voz">
                      <StopCircle size={18} />
                    </button>
                  ) : (
                    <>
                      <button type="button" onClick={toggleRecord}
                        className="p-2 rounded-full text-[#8e8e8e] hover:text-[#ececec] hover:bg-[#3b3b3b] transition-all duration-150 hover:scale-110 active:scale-90">
                        <Mic size={18} />
                      </button>
                      <button type="submit" disabled={!input.trim() || isLoading}
                        className={`p-2 rounded-full transition-all duration-150 hover:scale-110 active:scale-90 ${input.trim() && !isLoading ? "bg-[#ececec] text-[#212121] hover:bg-white" : "text-[#8e8e8e]"}`}>
                        <Send size={16} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </form>
          )}
          <p className="text-center text-[11px] text-[#6e6e6e] mt-2.5">
            L.U.N.E.S puede cometer errores. Verifica la información importante.
          </p>
        </div>
      </div>
    </div>
  );
}