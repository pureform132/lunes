import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { MediaItem, ChatMessage, ChatSessionData, ThemeData, Project } from "./types";
import Database from "./components/Database";
import Chat from "./components/Chat";
import ThreeViewer from "./components/ThreeViewer";
import ArduinoWorkspace from "./components/ArduinoWorkspace";
import SchematicWorkspace from "./components/SchematicWorkspace";
import CodeWorkspace from "./components/CodeWorkspace";
import { ChessWorkspace } from "./components/ChessWorkspace";
import {
  getChatSession, generateImageEdit, generateNewImage, generateSpeech,
  performWebSearch, performMapsSearch, generateVoxelModelData,
  generateVoxelModelFromImageData, generateAppCode, fetchGroqDebugLogs,
  clearGroqDebugLogs, GroqDebugLog, allTools, MODELS_CONFIG,
} from "./services/ai";
import { getWeatherData } from "./services/weather";
import { DynamicWindows, DynamicWindowData } from "./components/DynamicWindows";
import { VirtualCursor } from "./components/VirtualCursor";
import { AgendaHabitsWidget } from "./components/AgendaHabitsWidget";
import { TasksWidget } from "./components/TasksWidget";
import { NotesWidget } from "./components/NotesWidget";
import { LiveMode } from "./components/LiveMode";
import { ProjectSandbox } from "./components/ProjectSandbox";
import { SnakeGame } from "./components/SnakeGame";
import { TicTacToeGame } from "./components/TicTacToeGame";
import { MemoryGame } from "./components/MemoryGame";
import { WordRaceGame } from "./components/WordRaceGame";
import { MusicPlayer } from "./components/MusicPlayer";
import { getMemory, addMemory, removeMemory, getTasks, saveTasks, Task } from "./services/memory";
import { fetchEmails, searchEmails, sendEmail, manageNotion, mapWebhook } from "./services/gmail";
import { localBridge } from "./services/localBridge";
import {
  Plus, Download, MessageSquare, Trash2, Search, Lock,
  Mic, Terminal, Bug, PanelRightClose, PanelRightOpen,
  Database as DbIcon, Eye, Cog, Cpu, Sparkles, X,
  Monitor, Box, Settings, ChevronLeft, ChevronRight, Music,
  Calendar, StickyNote, Gamepad2, Microscope, Shield, FolderOpen,
} from "lucide-react";
import { get, set } from "idb-keyval";
import { parseThemeChipHtml, downloadThemeChip, PRESET_THEMES } from "./utils/themeManager";
import { useGoogleLogin } from "@react-oauth/google";
import { sendSecurityAlert } from "./services/notifications";

const safeGet = async (key: string) => {
  try { return await get(key); } catch {
    try { const i = localStorage.getItem(key); return i ? JSON.parse(i) : undefined; } catch { return undefined; }
  }
};
const safeSet = async (key: string, value: any) => {
  try { await set(key, value); } catch { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
};

export default function App() {
  // State
  const [themeColor, setThemeColor] = useState("#ececec");
  const [customTheme, setCustomTheme] = useState<ThemeData | null>(null);
  const [uiGlassOpacity, setUiGlassOpacity] = useState(0.3);
  const [activeMusicQuery, setActiveMusicQuery] = useState<string | null>(null);
  const [isDatabaseBlocked, setIsDatabaseBlocked] = useState(false);
  const [activeProtocol, setActiveProtocol] = useState<string | null>(null);
  const [isLaberintoActive, setIsLaberintoActive] = useState(false);
  const [currentMode, setCurrentMode] = useState("normal");
  const [currentModelOverride, setCurrentModelOverride] = useState<string | null>("gemini-3.1-flash-lite");
  const [isSuspended, setIsSuspended] = useState(false);
  const lastActivityTimeRef = useRef(Date.now());

  useEffect(() => {
    const h = () => { lastActivityTimeRef.current = Date.now(); if (isSuspended) setIsSuspended(false); };
    window.addEventListener("mousemove", h); window.addEventListener("keydown", h);
    const i = setInterval(() => { if (Date.now() - lastActivityTimeRef.current > 5*60*1000 && !isSuspended) setIsSuspended(true); }, 10000);
    return () => { window.removeEventListener("mousemove", h); window.removeEventListener("keydown", h); clearInterval(i); };
  }, [isSuspended]);

  const [mediaItems, setMediaItems] = useState<MediaItem[]>([]);
  const [selectedMediaUrls, setSelectedMediaUrls] = useState<string[]>([]);
  const [renderedImages, setRenderedImages] = useState<string[]>([]);
  const [model3DUrl, setModel3DUrl] = useState<string | null>(null);
  const [chats, setChats] = useState<ChatSessionData[]>([]);
  const [currentChatId, setCurrentChatId] = useState<string | null>(null);
  const [enjambreHistory, setEnjambreHistory] = useState<{ id: string; mainGoal: string; timestamp: number; tasks: any[] }[]>([]);
  const [agentChain, setAgentChain] = useState<{
    isActive: boolean; tasks: { id: string; name: string; status: string; description?: string; }[];
    currentStep: number; totalSteps: number; errorCount: number;
  }>({ isActive: false, tasks: [], currentStep: 0, totalSteps: 0, errorCount: 0 });
  const isAgentCancelledRef = useRef(false);

  const [isLoading, setIsLoading] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isShutdown, setIsShutdown] = useState(false);
  const [activeMenu, setActiveMenu] = useState<string | null>(null);

  // Panel visibility - ChatGPT style overlay panels
  const [rightPanel, setRightPanel] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  const [isViewerFullscreen, setIsViewerFullscreen] = useState(false);
  const [isViewerVisible, setIsViewerVisible] = useState(true);
  const [isDatabaseVisible, setIsDatabaseVisible] = useState(true);
  const [isArduinoFullscreen, setIsArduinoFullscreen] = useState(false);
  const [isSchematicFullscreen, setIsSchematicFullscreen] = useState(false);
  const [isCodeFullscreen, setIsCodeFullscreen] = useState(false);
  const [isChessOpen, setIsChessOpen] = useState(false);
  const [isSnakeOpen, setIsSnakeOpen] = useState(false);
  const [isTicTacToeOpen, setIsTicTacToeOpen] = useState(false);
  const [isMemoryOpen, setIsMemoryOpen] = useState(false);
  const [isWordRaceOpen, setIsWordRaceOpen] = useState(false);
  const [isExtremeVisualizer, setIsExtremeVisualizer] = useState(false);
  const [isScreenSharingTriggered, setIsScreenSharingTriggered] = useState(false);
  const [isSandboxOpen, setIsSandboxOpen] = useState(false);
  const [dynamicWindows, setDynamicWindows] = useState<DynamicWindowData[]>([]);
  const [virtualCursor, setVirtualCursor] = useState({ x: 0, y: 0, isActive: false });
  const [tasks, setTasks] = useState<any[]>([]);
  const [isTasksVisible, setIsTasksVisible] = useState(false);
  const [isNotesVisible, setIsNotesVisible] = useState(false);
  const [memoryContext, setMemoryContext] = useState("");
  const [isLiveMode, setIsLiveMode] = useState(false);
  const [isGmailConnected, setIsGmailConnected] = useState(false);
  const [isDebugMode, setIsDebugMode] = useState(false);
  const [internalLogs, setInternalLogs] = useState<{ id: string; timestamp: Date; type: string; message: string; detail?: any }[]>([]);
  const [toasts, setToasts] = useState<{ id: string; type: string; message: string }[]>([]);
  const [groqLogs, setGroqLogs] = useState<GroqDebugLog[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [reasoningEnabled, setReasoningEnabled] = useState(false);
  const [reasoningLevel, setReasoningLevel] = useState("low");

  const chatSessionRef = useRef<any>(null);
  const sessionModeRef = useRef("normal");
  const sessionModelRef = useRef("gemini-3.1-flash-lite");
  const audioRef = useRef<HTMLAudioElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const themeFileInputRef = useRef<HTMLInputElement>(null);
  const fileManagerInputRef = useRef<HTMLInputElement>(null);
  const model3DInputRef = useRef<HTMLInputElement>(null);

  const handleSendMessageRef = useRef<any>(null);
  useEffect(() => { handleSendMessageRef.current = handleSendMessage; });

  // Lock screen state
  const [isLocked, setIsLocked] = useState(true);
  const [passwordInput, setPasswordInput] = useState("");
  const [lockError, setLockError] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [isVerifying, setIsVerifying] = useState(false);

  const WELCOME_MESSAGES = [
    "Sistemas en línea. ¿Qué rompemos hoy?", "L.U.N.E.S. a su disposición. ¿Cuál es el plan?",
    "Sistemas operativos. ¿En qué le asisto?", "Iniciando protocolos. ¿Qué hacemos hoy?",
    "Todo funcionando al 100%. ¿Qué necesita?", "L.U.N.E.S. lista. ¿Qué hay en la agenda?",
  ];

  // Model info for sidebar
  const activeModelKey = currentModelOverride || "gemini-3.1-flash-lite";
  const activeCfg = MODELS_CONFIG[activeModelKey];

  // ---- CHAT MANAGEMENT ----
  const loadChatSession = (chatId: string, currentChats: ChatSessionData[], mode = currentMode, memory = memoryContext, model = currentModelOverride) => {
    const chat = currentChats.find(c => c.id === chatId);
    const resolvedModel = model || "gemini-3.1-flash-lite";
    if (chat) {
      const history = chat.messages.filter(m => m.id !== "welcome" && !m.isSystem).map(m => {
        const parts: any[] = [{ text: m.text }];
        if (m.attachments?.length) m.attachments.forEach(att => {
          const match = att.url.match(/^data:(image\/[a-zA-Z]+);base64,(.+)$/);
          if (match) parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
        });
        return { role: m.role, parts, timestamp: m.timestamp || Date.now() };
      });
      chatSessionRef.current = getChatSession(history.length > 0 ? history : undefined, mode, memory, resolvedModel, reasoningEnabled ? reasoningLevel : undefined);
    } else {
      chatSessionRef.current = getChatSession(undefined, mode, memory, resolvedModel, reasoningEnabled ? reasoningLevel : undefined);
    }
    sessionModeRef.current = mode; sessionModelRef.current = resolvedModel;
  };

  const createNewChat = () => {
    const randomWelcome = WELCOME_MESSAGES[Math.floor(Math.random() * WELCOME_MESSAGES.length)];
    const newChat: ChatSessionData = {
      id: Date.now().toString(), title: "Nueva conversación",
      messages: [{ id: "welcome", role: "model", text: randomWelcome, timestamp: Date.now() }],
      timestamp: Date.now(),
      projectId: activeProjectId || undefined,
    };
    setChats(prev => [newChat, ...prev]); setCurrentChatId(newChat.id);
    chatSessionRef.current = getChatSession(undefined, currentMode, memoryContext, currentModelOverride, reasoningEnabled ? reasoningLevel : undefined);
    sessionModeRef.current = currentMode; sessionModelRef.current = currentModelOverride || "gemini-3.1-flash-lite";
    setRightPanel(null);
  };

  const createProject = (name: string) => {
    const np: Project = { id: Date.now().toString(), name, timestamp: Date.now() };
    setProjects(prev => [np, ...prev]); setActiveProjectId(np.id);
  };

  const deleteProject = (id: string) => {
    setProjects(prev => prev.filter(p => p.id !== id));
    if (activeProjectId === id) setActiveProjectId(null);
  };

  const deleteChat = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setChats(prev => {
      const nc = prev.filter(c => c.id !== id);
      if (currentChatId === id) { if (nc.length > 0) { setCurrentChatId(nc[0].id); loadChatSession(nc[0].id, nc); } else setCurrentChatId(null); }
      return nc;
    });
  };

  // ---- LOAD / SAVE ----
  useEffect(() => {
    (async () => {
      const [savedChats, savedMedia, savedTasks, savedMemory] = await Promise.all([
        safeGet("lunes_chats"), safeGet("lunes_media"), getTasks(), getMemory(),
      ]);
      setTasks(savedTasks); setMemoryContext(savedMemory.join("\n"));
      if (savedChats?.length) { setChats(savedChats); setCurrentChatId(savedChats[0].id); loadChatSession(savedChats[0].id, savedChats, currentMode, savedMemory.join("\n")); }
      else createNewChat();
      if (savedMedia) setMediaItems(savedMedia);
    })();
  }, []);

  useEffect(() => { if (chats.length) safeSet("lunes_chats", chats).catch(console.error); }, [chats]);
  useEffect(() => { safeSet("lunes_media", mediaItems).catch(console.error); }, [mediaItems]);

  // ---- GROQ LOGS ----
  useEffect(() => {
    fetchGroqDebugLogs().then(l => setGroqLogs(l.reverse()));
    const h = () => fetchGroqDebugLogs().then(l => setGroqLogs(l.reverse()));
    window.addEventListener("groq-log-added", h); return () => window.removeEventListener("groq-log-added", h);
  }, []);

  // ---- TOASTS ----
  useEffect(() => {
    const handler = (e: any) => {
      const { message, type, duration } = e.detail || {};
      if (!message) return;
      const clean = typeof message === "string" ? message.substring(0, 180) : JSON.stringify(message);
      const id = "toast_" + Math.random().toString(36).substr(2, 9);
      setToasts(p => [...p, { id, type: type || "info", message: clean }]);
      if ("Notification" in window && Notification.permission === "granted") {
        try { new Notification(type === "error" ? "⚠️ Alerta" : "L.U.N.E.S", { body: clean, tag: "lunes" }); } catch {}
      }
      setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), duration || 4000);
    };
    window.addEventListener("lunes_show_toast", handler);
    (window as any).showLunesToast = (m: string, t = "info", d?: number) => window.dispatchEvent(new CustomEvent("lunes_show_toast", { detail: { message: m, type: t, duration: d } }));
    return () => window.removeEventListener("lunes_show_toast", handler);
  }, []);

  // ---- ERROR HANDLING ----
  useEffect(() => {
    const onErr = (ev: ErrorEvent) => {
      (window as any).showLunesToast?.(ev.message || "Error del sistema", "error");
      handleSendMessage(`[SISTEMA - ALERTA]: ${ev.message}`);
    };
    const onRej = (ev: PromiseRejectionEvent) => {
      (window as any).showLunesToast?.(String(ev.reason || "Error"), "error");
      handleSendMessage(`[SISTEMA - ALERTA]: ${ev.reason}`);
    };
    window.addEventListener("error", onErr); window.addEventListener("unhandledrejection", onRej);
    return () => { window.removeEventListener("error", onErr); window.removeEventListener("unhandledrejection", onRej); };
  }, []);

  const addLog = (type: string, message: string, detail?: any) => {
    setInternalLogs(p => [...p, { id: crypto.randomUUID(), timestamp: new Date(), type, message, detail }]);
  };

  // ---- LOCK ----
  const handleUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordInput.trim() || isVerifying) return;
    setIsVerifying(true); setLockError(false);
    setTimeout(() => {
      if (passwordInput === "cesarthebest" || passwordInput === "admin") { setIsLocked(false); setPasswordInput(""); setFailedAttempts(0); }
      else { setLockError(true); const na = failedAttempts + 1; setFailedAttempts(na); setPasswordInput(""); if (na >= 3) setIsShutdown(true); }
      setIsVerifying(false);
    }, 1000);
  };

  // ---- AUDIO ----
  const stopSpeaking = () => {
    if (audioSourceRef.current) {
      try { audioSourceRef.current.stop(); } catch {}
      audioSourceRef.current = null;
    }
    setIsSpeaking(false);
  };
  const generateAndPlayAudio = async (text: string) => {
    let clean = text.replace(/```[\s\S]*?```/g, "").replace(/\[.*?\]/g, "").replace(/\*/g, "").replace(/#/g, "").trim();
    if (clean.length > 600) { const lp = clean.substring(0, 600).match(/.*[.!?]/); clean = lp ? lp[0] : clean.substring(0, 600) + "..."; }
    if (!clean) return;
    const b64 = await generateSpeech(clean);
    if (!b64) return;
    try {
      const bin = window.atob(b64); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const i16 = new Int16Array(bytes.buffer); const f32 = new Float32Array(i16.length);
      for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 32768;
      let ctx = audioContextRef.current;
      if (!ctx || ctx.state === "closed") { ctx = new (window.AudioContext || (window as any).webkitAudioContext)(); audioContextRef.current = ctx; }
      if (audioSourceRef.current) try { audioSourceRef.current.stop(); } catch {}
      const buf = ctx.createBuffer(1, f32.length, 24000); buf.getChannelData(0).set(f32);
      const src = ctx.createBufferSource(); src.buffer = buf;
      const gain = ctx.createGain(); gain.gain.value = 1;
      src.connect(gain); gain.connect(ctx.destination);
      src.onended = () => { setIsSpeaking(false); audioSourceRef.current = null; };
      audioSourceRef.current = src; setIsSpeaking(true); src.start();
    } catch { setIsSpeaking(false); }
  };

  // ---- TOOL EXECUTION (same logic, kept intact) ----
  const executeToolCall = async (call: any): Promise<any> => {
    addLog("tool", `Tool: ${call.name}`, call.args);
    let toolResponse: any = null;
    const a = call.args || {};

    if (call.name === "changeInterfaceColor") {
      const c = a.color as string;
      if (c) { setCustomTheme(null); setThemeColor(c); toolResponse = { name: call.name, response: { result: `Color cambiado a ${c}.` } }; }
    } else if (call.name === "editImage") {
      const item = mediaItems.find((i: any) => i.id === a.imageId || i.name === a.imageId || i.name?.includes(a.imageId));
      if (item?.type === "image") {
        const m = item.url.match(/^data:(image\/[a-zA-Z]+);base64,(.+)$/);
        if (m) {
          const nu = await generateImageEdit(m[2], m[1], a.prompt);
          if (nu) {
            const ni: MediaItem = { id: Math.random().toString(36).substr(7), type: "image", url: nu, name: `Edit: ${item.name}`, timestamp: Date.now(), description: a.prompt };
            handleAddMedia([ni], true); setRenderedImages(p => [ni.url, ...p].slice(0, 10));
            toolResponse = { name: call.name, response: { result: `Imagen editada. ID: ${ni.id}` } };
          } else toolResponse = { name: call.name, response: { error: "Fallo al editar." } };
        } else toolResponse = { name: call.name, response: { error: "Formato inválido." } };
      } else toolResponse = { name: call.name, response: { error: `No se encontró la imagen.` } };
    } else if (call.name === "generateImage") {
      if (a.prompt) {
        const nu = await generateNewImage(a.prompt);
        if (nu) {
          const ni: MediaItem = { id: Math.random().toString(36).substr(7), type: "image", url: nu, name: `Render: ${a.prompt}`, timestamp: Date.now(), description: a.prompt };
          handleAddMedia([ni], true); setRenderedImages(p => [ni.url, ...p].slice(0, 10));
          toolResponse = { name: call.name, response: { result: `Imagen generada. ID: ${ni.id}` } };
        } else toolResponse = { name: call.name, response: { error: "Fallo al generar." } };
      }
    } else if (call.name === "playMusic") {
      if (a.query) { setActiveMusicQuery(a.query); toolResponse = { name: call.name, response: { result: `Música: ${a.query}` } }; }
    } else if (call.name === "searchWeb" && a.query) {
      const r = await performWebSearch(a.query);
      toolResponse = { name: call.name, response: { result: r.text, chunks: r.chunks } };
    } else if (call.name === "searchMaps" && a.query) {
      let lat: number | undefined, lng: number | undefined;
      try { const pos = await new Promise<GeolocationPosition>((res, rej) => navigator.geolocation.getCurrentPosition(res, rej, { timeout: 5000 })); lat = pos.coords.latitude; lng = pos.coords.longitude; } catch {}
      const r = await performMapsSearch(a.query, lat, lng);
      toolResponse = { name: call.name, response: { result: r.text, chunks: r.chunks } };
    } else if (call.name === "openBrowserTab" && a.url) {
      window.open(a.url, "_blank"); toolResponse = { name: call.name, response: { result: `Abierto: ${a.url}` } };
    } else if (call.name === "changeModel") {
      if (a.model) { setCurrentModelOverride(a.model); toolResponse = { name: call.name, response: { result: `Modelo: ${a.model}` } }; }
    } else if (call.name === "changeMode") {
      if (a.mode) {
        setCurrentMode(a.mode); setCustomTheme(null);
        let msg = `Modo: ${a.mode}. `;
        if (a.mode === "block") { setMediaItems([]); setIsDatabaseBlocked(true); setThemeColor("#ff0000"); }
        else if (a.mode === "seductor") { setIsDatabaseBlocked(false); setThemeColor("#e60044"); }
        else if (a.mode === "combate") { setIsDatabaseBlocked(false); setThemeColor("#ff4500"); }
        else if (a.mode === "sigilo") { setIsDatabaseBlocked(false); setThemeColor("#1a2b3c"); }
        else if (a.mode === "fiesta") { setIsDatabaseBlocked(false); setThemeColor("#ff00ff"); }
        else if (a.mode === "schematic") { setIsDatabaseBlocked(false); setThemeColor("#00e5ff"); setRightPanel("schematic"); }
        else if (a.mode === "arduino") { setRightPanel("arduino"); }
        else if (a.mode === "codigo") { setRightPanel("code"); }
        else if (a.mode === "apagate") { setIsShutdown(true); }
        else { setIsDatabaseBlocked(false); setThemeColor("#ececec"); }
        toolResponse = { name: call.name, response: { result: msg } };
      }
    } else if (call.name === "lockSystem") { setIsLocked(true); toolResponse = { name: call.name, response: { result: "Bloqueado." } }; }
    else if (call.name === "openDiagnostic") { setRightPanel("diagnostic"); toolResponse = { name: call.name, response: { result: "Diagnóstico abierto." } }; }
    else if (call.name === "openSecurity") { setRightPanel("security"); toolResponse = { name: call.name, response: { result: "Seguridad abierta." } }; }
    else if (call.name === "startScreenShare") { setIsLiveMode(true); setIsScreenSharingTriggered(true); toolResponse = { name: call.name, response: { result: "Pantalla compartida." } }; }
    else if (call.name === "openSandbox") { setIsSandboxOpen(true); setRightPanel("sandbox"); toolResponse = { name: call.name, response: { result: "Sandbox abierto." } }; }
    else if (call.name === "getCurrentWeather" && a.location) {
      const wid = Math.random().toString(36).substr(7);
      setDynamicWindows(p => [...p, { id: wid, title: `Clima: Buscando...`, type: "weather" }]);
      try {
        const wd = await getWeatherData(a.location);
        if (wd) setDynamicWindows(p => p.map(w => w.id === wid ? { ...w, title: `Clima: ${wd.location}`, content: JSON.stringify(wd) } : w));
        else setDynamicWindows(p => p.filter(w => w.id !== wid));
        toolResponse = { name: call.name, response: { result: wd ? `${wd.condition}, ${wd.temperature}°C en ${wd.location}` : "No encontrado." } };
      } catch { setDynamicWindows(p => p.filter(w => w.id !== wid)); }
    } else if (call.name === "createDynamicApp" && a.title && a.prompt) {
      const tid = Math.random().toString(36).substr(7);
      setDynamicWindows(p => [...p, { id: tid, title: `Generando: ${a.title}...`, type: "custom", content: "" }]);
      try {
        const code = await generateAppCode(a.prompt, a.title);
        setDynamicWindows(p => p.map(w => w.id === tid ? { ...w, title: a.title, content: code } : w));
        toolResponse = { name: call.name, response: { result: `App "${a.title}" creada.` } };
      } catch { setDynamicWindows(p => p.filter(w => w.id !== tid)); }
    } else if (call.name === "rememberFact" && a.fact) {
      setMemoryContext(p => { const nm = p ? `${p}\n${a.fact}` : a.fact; loadChatSession(currentChatId!, chats, currentMode, nm); return nm; });
      addMemory(a.fact).catch(console.error);
      toolResponse = { name: call.name, response: { result: `Recordado: "${a.fact}"` } };
    } else if (call.name === "forgetFact" && a.fact) {
      setMemoryContext(p => { const nm = p.split("\n").filter(m => m !== a.fact).join("\n"); loadChatSession(currentChatId!, chats, currentMode, nm); return nm; });
      removeMemory(a.fact).catch(console.error);
      toolResponse = { name: call.name, response: { result: `Olvidado: "${a.fact}"` } };
    } else if (call.name === "manageAgenda") {
      setIsTasksVisible(true); setRightPanel("agenda");
      const { getEvents, saveEvents } = await import("./services/agenda");
      let events = getEvents();
      if (a.action === "add_event") { events.push({ id: Math.random().toString(36).substr(7), title: a.title, description: a.description || "", date: a.date, time: a.time }); saveEvents(events); }
      else if (a.action === "delete_event") { events = events.filter((e: any) => e.id !== a.id); saveEvents(events); }
      toolResponse = { name: call.name, response: { events } };
    } else if (call.name === "manageNotes") {
      setIsNotesVisible(true); setRightPanel("notes");
      const { getNotes, saveNotes } = await import("./services/notes");
      let notes = getNotes();
      if (a.action === "add_note") { notes.push({ id: crypto.randomUUID(), content: a.content, createdAt: new Date().toISOString() }); saveNotes(notes); }
      else if (a.action === "delete_note") { notes = notes.filter((n: any) => n.id !== a.id); saveNotes(notes); }
      toolResponse = { name: call.name, response: { notes } };
    } else if (call.name === "readEmails") {
      try { const em = await fetchEmails(a.maxResults || 10); toolResponse = { name: call.name, response: { result: `${em.length} correos.`, emails: em } }; }
      catch (e) { toolResponse = { name: call.name, response: { error: String(e) } }; }
    } else if (call.name === "sendEmail") {
      try { await sendEmail(a.to, a.subject, a.body); toolResponse = { name: call.name, response: { result: `Enviado a ${a.to}.` } }; }
      catch (e) { toolResponse = { name: call.name, response: { error: String(e) } }; }
    } else if (call.name === "mapWebhook") {
      try { await mapWebhook(); toolResponse = { name: call.name, response: { result: "Webhook mapeado." } }; } catch (e) { toolResponse = { name: call.name, response: { error: String(e) } }; }
    } else if (call.name === "manageNotion") {
      try { const r = await manageNotion(a.action as any, a); toolResponse = { name: call.name, response: { result: `Notion: ${a.action}`, data: r } }; }
      catch (e) { toolResponse = { name: call.name, response: { error: String(e) } }; }
    } else if (call.name === "runPcTerminal" || call.name === "control_pc_peripherals" || call.name === "control_pc_system" ||
               call.name === "control_pc_software" || call.name === "control_pc_clipboard" || call.name === "managePcFiles" ||
               call.name === "getLocalStats" || call.name === "executeLocalProgram" || call.name === "closeLocalProcess") {
      try {
        let res: any;
        if (call.name === "runPcTerminal") res = await localBridge.terminal(a.command);
        else if (call.name === "control_pc_peripherals") res = await localBridge.perifericos(a.action, a.value);
        else if (call.name === "control_pc_system") res = await localBridge.sistema(a.command);
        else if (call.name === "control_pc_software") res = await localBridge.software(a.action, a.target);
        else if (call.name === "control_pc_clipboard") { if (a.action === "leer") res = await localBridge.memoriaLeer(); else res = await localBridge.memoriaEscribir(a.text); }
        else if (call.name === "managePcFiles") res = await localBridge.archivo(a.action, a.path, a.content);
        else if (call.name === "getLocalStats") res = await localBridge.estado();
        else if (call.name === "executeLocalProgram") res = await localBridge.software("abrir_app", a.target);
        else if (call.name === "closeLocalProcess") res = await localBridge.software("cerrar_app", a.target);
        toolResponse = { name: call.name, response: { result: JSON.stringify(res) } };
      } catch (e) { toolResponse = { name: call.name, response: { error: String(e) } }; }
    } else if (call.name === "activateSecurityProtocol") {
      const p = a.protocol?.toLowerCase();
      setActiveProtocol(p);
      if (p === "icaro") { setIsDatabaseBlocked(true); setThemeColor("#ff0000"); try { await localBridge.sistema("bloquear"); } catch {} }
      else if (p === "laberinto") { setIsLaberintoActive(true); setTimeout(() => setIsLaberintoActive(false), 30000); }
      else if (p === "ragnarok") { setIsDatabaseBlocked(true); try { await localBridge.sistema("apagar"); } catch {} }
      toolResponse = { name: call.name, response: { result: `Protocolo ${a.protocol?.toUpperCase()} activado.` } };
    } else if (call.name === "getSystemStatus") {
      const aw = [isViewerVisible && "Visualizador", isDatabaseVisible && "Base de Datos", isChessOpen && "Ajedrez", isLiveMode && "Live"].filter(Boolean);
      toolResponse = { name: call.name, response: { result: JSON.stringify({ os: "L.U.N.E.S v4.2", processes: aw.length, windows: aw, network: navigator.onLine ? "ONLINE" : "OFFLINE" }, null, 2) } };
    } else if (call.name === "closeAppWindow" && a.windowName) {
      const n = a.windowName.toLowerCase();
      if (n.includes("viewer") || n.includes("visualizador")) { setIsViewerVisible(false); setIsViewerFullscreen(false); }
      else if (n.includes("database") || n.includes("archivos")) { setIsDatabaseVisible(false); }
      else if (n.includes("arduino")) setIsArduinoFullscreen(false);
      else if (n.includes("schematic") || n.includes("esquema")) setIsSchematicFullscreen(false);
      else if (n.includes("chess") || n.includes("ajedrez")) setIsChessOpen(false);
      else if (n.includes("snake")) setIsSnakeOpen(false);
      else if (n.includes("chat") || n.includes("mensajes")) setRightPanel(null);
      else if (n.includes("live") || n.includes("voz")) setIsLiveMode(false);
      toolResponse = { name: call.name, response: { result: `Ventana "${a.windowName}" cerrada.` } };
    } else if (call.name === "toggleFullscreen" && a.windowName) {
      const n = a.windowName.toLowerCase();
      if (n.includes("viewer") || n.includes("visualizador")) setIsViewerFullscreen(p => !p);
      else if (n.includes("chess") || n.includes("ajedrez")) { setIsChessOpen(true); setIsViewerFullscreen(p => !p); }
      else if (n.includes("chat") || n.includes("mensajes")) setRightPanel(p => p === "chat" ? null : "chat");
      toolResponse = { name: call.name, response: { result: `Fullscreen alternado: ${a.windowName}` } };
    } else if (call.name === "openFileManager") {
      fileManagerInputRef.current?.click();
      toolResponse = { name: call.name, response: { result: "Gestor de archivos abierto." } };
    } else if (call.name === "searchMediaInDatabase" && a.query) {
      const q = a.query.toLowerCase();
      const results = mediaItems.filter(i => i.name.toLowerCase().includes(q) || i.description?.toLowerCase().includes(q) || i.tags?.some((t: string) => t.toLowerCase().includes(q)));
      toolResponse = { name: call.name, response: { result: results.length ? results.map((r: any) => `"${r.name}" (${r.id})`).join("\n") : "No se encontraron archivos." } };
    } else if (call.name === "showMediaToUser" && a.identifier) {
      const item = mediaItems.find((i: any) => i.id === a.identifier || i.name === a.identifier || i.name?.includes(a.identifier));
      if (item) { setSelectedMediaUrls(p => p.includes(item.url) ? p : [item.url, ...p]); setIsViewerVisible(true); setRightPanel("viewer"); toolResponse = { name: call.name, response: { result: `Mostrando: ${item.name}` } }; }
      else toolResponse = { name: call.name, response: { error: "No encontrado." } };
    } else if (call.name === "downloadMedia" && a.identifier) {
      const item = mediaItems.find((i: any) => i.id === a.identifier || i.name === a.identifier || i.name?.includes(a.identifier));
      if (item) { const el = document.createElement("a"); el.href = item.url; el.download = item.name; document.body.appendChild(el); el.click(); document.body.removeChild(el); toolResponse = { name: call.name, response: { result: `Descargado: ${item.name}` } }; }
      else toolResponse = { name: call.name, response: { error: "No encontrado." } };
    } else if (call.name === "openAppWindow" && a.title && a.type) {
      const nw: DynamicWindowData = { id: Math.random().toString(36).substr(7), title: a.title, type: a.type, duration: a.duration, url: a.url };
      setDynamicWindows(p => [...p, nw]);
      toolResponse = { name: call.name, response: { result: `Ventana "${a.title}" abierta.` } };
    } else if (call.name === "moveVirtualCursor") {
      setVirtualCursor({ x: a.x || 0, y: a.y || 0, isActive: true });
      toolResponse = { name: call.name, response: { result: `Cursor en (${a.x}, ${a.y}).` } };
    } else if (call.name === "hideVirtualCursor") { setVirtualCursor(p => ({ ...p, isActive: false })); toolResponse = { name: call.name, response: { result: "Cursor oculto." } }; }
    else if (call.name === "createVoxelModel" && a.prompt) {
      const vd = await generateVoxelModelData(a.prompt, a.extreme || isExtremeVisualizer);
      if (vd) { const du = `data:${a.extreme ? "text/html" : "application/json"};base64,${btoa(unescape(encodeURIComponent(vd)))}`; const ni: MediaItem = { id: Math.random().toString(36).substr(7), type: "voxel-model", url: du, name: `Modelo: ${a.prompt}`, timestamp: Date.now() }; handleAddMedia([ni], true); toolResponse = { name: call.name, response: { result: `Modelo 3D generado.` } }; }
      else toolResponse = { name: call.name, response: { error: "Fallo al generar modelo." } };
    } else if (call.name === "createVoxelModelFromImage") {
      let tu = null; let tn = "Imagen";
      if (a.imageId) { const im = mediaItems.find((i: any) => i.id === a.imageId || i.name === a.imageId); if (im) { tu = im.url; tn = im.name; } }
      if (!tu && selectedMediaUrls.length) { tu = selectedMediaUrls[0]; tn = mediaItems.find(i => i.url === tu)?.name || "Imagen"; }
      if (tu) {
        const vd = await generateVoxelModelFromImageData(tu, a.prompt, a.extreme || isExtremeVisualizer);
        if (vd) { const du = `data:${a.extreme ? "text/html" : "application/json"};base64,${btoa(unescape(encodeURIComponent(vd)))}`; const ni: MediaItem = { id: Math.random().toString(36).substr(7), type: "voxel-model", url: du, name: `Voxel: ${tn}`, timestamp: Date.now() }; handleAddMedia([ni], true); toolResponse = { name: call.name, response: { result: "Modelo 3D desde imagen generado." } }; }
        else toolResponse = { name: call.name, response: { error: "Fallo." } };
      } else toolResponse = { name: call.name, response: { error: "No hay imagen seleccionada." } };
    } else if (call.name === "executeSystemCommand") {
      let r = `Comando "${a.command}" ejecutado. Acceso concedido.`;
      if (a.command === "reboot") setTimeout(() => window.location.reload(), 2000);
      toolResponse = { name: call.name, response: { result: r } };
    } else if (call.name === "searchEmails") {
      try { const em = await searchEmails(a.query, a.maxResults || 10); toolResponse = { name: call.name, response: { result: `${em.length} resultados.`, emails: em } }; }
      catch (e) { toolResponse = { name: call.name, response: { error: String(e) } }; }
    } // END tool handlers - simplified for Chat but keeping core functionality

    if (toolResponse) addLog("tool_response", `Respuesta: ${call.name}`, toolResponse.response);
    return toolResponse;
  };

  // ---- MAIN CHAT SEND ----
  const handleSendMessage = async (text: string, attachmentUrl?: string) => {
    if (!text.trim() && !attachmentUrl) return;
    if (isLoading || !chatSessionRef.current || !currentChatId) return;

    const activeModelCfg = MODELS_CONFIG[currentModelOverride || "gemini-3.1-flash-lite"];
    if (attachmentUrl && activeModelCfg && !activeModelCfg.multimodal) {
      (window as any).showLunesToast?.("El modelo actual no soporta imágenes. Cambia a Gemini.", "warning");
      return;
    }

    if (sessionModeRef.current !== currentMode || sessionModelRef.current !== (currentModelOverride || "gemini-3.1-flash-lite")) {
      loadChatSession(currentChatId, chats, currentMode, memoryContext, currentModelOverride);
    }

    const userMsg: ChatMessage = { id: Date.now().toString(), role: "user", text, timestamp: Date.now(), attachments: attachmentUrl ? [{ url: attachmentUrl, type: "image", name: "Adjunto" }] : undefined };
    setChats(p => p.map(c => c.id === currentChatId ? { ...c, title: c.messages.filter(m => m.role === "user").length === 0 ? text.substring(0, 30) : c.title, messages: [...c.messages, userMsg] } : c));
    setIsLoading(true);

    try {
      let payload: any = { message: text };
      if (attachmentUrl) {
        const m = attachmentUrl.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
        if (m) payload = { message: [{ text }, { inlineData: { data: m[2], mimeType: m[1] } }] };
      }

      let response = await chatSessionRef.current.sendMessage(payload);
      let loopCount = 0;
      let accumulatedChunks: any[] = [];

      while (response.functionCalls?.length > 0 && loopCount < 70) {
        if (isAgentCancelledRef.current) break;
        loopCount++;
        let toolResponses: any[] = [];
        for (const call of response.functionCalls) {
          if (isAgentCancelledRef.current) break;
          const result = await executeToolCall(call);
          if (result) { toolResponses.push(result); if (result.response?.chunks?.length) accumulatedChunks = [...accumulatedChunks, ...result.response.chunks]; }
        }
        if (isAgentCancelledRef.current || toolResponses.length === 0) break;
        response = await chatSessionRef.current.sendMessage({ message: toolResponses.map(tr => ({ functionResponse: tr })) });
      }

      let cleanText = (response.text || "").replace(/<function=[^>]+>.*?<\/function>/gs, "\n").replace(/<\/function>/g, "").trim();

      if (cleanText) {
        setChats(p => p.map(c => c.id === currentChatId ? { ...c, messages: [...c.messages, { id: Date.now().toString(), role: "model", text: cleanText, timestamp: Date.now(), groundingChunks: accumulatedChunks.length > 0 ? accumulatedChunks : undefined }] } : c));
        generateAndPlayAudio(cleanText);
      }
    } catch (e: any) {
      let errText = "[ERROR] Fallo en la conexión neural. Intente de nuevo.";
      if (String(e).includes("429") || String(e).includes("quota")) errText = "[ERROR] Límite de API excedido.";
      setChats(p => p.map(c => c.id === currentChatId ? { ...c, messages: [...c.messages, { id: Date.now().toString(), role: "model", text: errText, timestamp: Date.now(), isSystem: true }] } : c));
    } finally { setIsLoading(false); }
  };

  // ---- MEDIA ----
  const handleAddMedia = (items: MediaItem[], skip = false) => {
    setMediaItems(p => { const n = [...items, ...p]; return n.length > 50 ? n.slice(0, 50) : n; });
    if (items.length) {
      setSelectedMediaUrls(p => { const ns = [...new Set([...p, ...items.map(i => i.url)])]; return ns.slice(0, 10); });
      if (!skip) handleSendMessage(`[SISTEMA: Se subieron ${items.length} archivo(s): ${items.map(i => `"${i.name}" (${i.id})`).join(", ")}]`);
    }
  };

  const handleRemoveMedia = (id: string) => {
    setMediaItems(p => { const item = p.find(i => i.id === id); if (item) setSelectedMediaUrls(u => u.filter(url => url !== item.url)); return p.filter(i => i.id !== id); });
  };

  const currentChat = chats.find(c => c.id === currentChatId);
  const selectedMediaUrl = selectedMediaUrls.length > 0 ? selectedMediaUrls[0] : null;

  // ---- RENDER: Lock / Shutdown / Suspended ----
  if (isShutdown) return <div className="flex h-screen items-center justify-center bg-[#212121] text-[#b4b4b4]"><p>APAGADO. Recargue.</p></div>;
  if (isSuspended) return <div className="flex h-screen items-center justify-center bg-[#212121] text-[#8e8e8e]" onClick={() => setIsSuspended(false)}><p className="animate-pulse">Suspensión — Click para reactivar</p></div>;
  if (isLocked) return (
    <div className="flex h-screen items-center justify-center bg-[#171717]">
      <form onSubmit={handleUnlock} className="bg-[#212121] rounded-2xl p-8 w-80 border border-[rgba(255,255,255,0.08)]">
        <div className="w-12 h-12 rounded-full bg-[#2f2f2f] flex items-center justify-center mx-auto mb-5"><Lock size={20} className="text-[#b4b4b4]" /></div>
        <h2 className="text-[#ececec] text-lg font-medium text-center mb-1">L.U.N.E.S</h2>
        <p className="text-[#8e8e8e] text-sm text-center mb-5">Sistema bloqueado</p>
        <input type="password" value={passwordInput} onChange={e => { setPasswordInput(e.target.value); setLockError(false); }}
          className={`w-full bg-[#2f2f2f] border ${lockError ? "border-red-500" : "border-[rgba(255,255,255,0.1)]"} rounded-xl px-4 py-3 text-sm text-[#ececec] placeholder-[#8e8e8e] outline-none mb-3 text-center`}
          placeholder={isVerifying ? "Verificando..." : "Contraseña"} autoFocus disabled={isVerifying} />
        <button type="submit" disabled={isVerifying || !passwordInput}
          className="w-full py-3 rounded-xl bg-[#2f2f2f] hover:bg-[#3b3b3b] text-[#ececec] text-sm font-medium transition-colors disabled:opacity-40">
          {isVerifying ? "Verificando..." : "Desbloquear"}
        </button>
        {lockError && <p className="text-red-400 text-xs text-center mt-3">Acceso denegado ({3 - failedAttempts} intentos)</p>}
      </form>
    </div>
  );

  // ---- MAIN APP RENDER ----
  return (
    <div className="flex h-screen w-full bg-[#212121] text-[#ececec] overflow-hidden">
      {/* Sidebar */}
      <div className={`${isSidebarOpen ? "w-[260px]" : "w-0"} transition-all duration-300 glass-panel flex flex-col shrink-0 overflow-hidden`}>
        <div className="p-4">
          <button onClick={createNewChat}
            className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl border border-[rgba(255,255,255,0.1)] text-[#ececec] text-sm hover:bg-[#2f2f2f] transition-all duration-150 hover:scale-[1.02] active:scale-[0.98]">
            <Plus size={16} /> <span>Nuevo chat</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-2 space-y-0.5">
          {/* Project filter indicator */}
          {activeProjectId && (
            <div className="flex items-center justify-between px-2 py-1.5 mb-1">
              <div className="flex items-center gap-1.5">
                <FolderOpen size={13} className="text-[#8e8e8e]" />
                <span className="text-[11px] text-[#b4b4b4] font-medium truncate">{projects.find(p => p.id === activeProjectId)?.name}</span>
              </div>
              <button onClick={() => setActiveProjectId(null)} className="p-0.5 rounded hover:bg-[#2f2f2f] text-[#8e8e8e] hover:text-[#ececec] transition-colors">
                <X size={11} />
              </button>
            </div>
          )}
          {chats
            .filter(c => !activeProjectId || c.projectId === activeProjectId)
            .map(chat => (
            <div key={chat.id}
              onClick={() => { setCurrentChatId(chat.id); loadChatSession(chat.id, chats); setRightPanel(null); }}
              className={`group flex items-center justify-between px-3 py-2.5 rounded-lg cursor-pointer text-sm transition-colors ${currentChatId === chat.id ? "bg-[#2f2f2f]" : "hover:bg-[#2a2a2a]"}`}>
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <MessageSquare size={14} className="text-[#8e8e8e] shrink-0" />
                <span className="truncate text-[#b4b4b4]">{chat.title || "Nueva conversación"}</span>
              </div>
              <button onClick={(e) => deleteChat(chat.id, e)} className="opacity-0 group-hover:opacity-100 p-1 rounded-md hover:bg-[#3b3b3b] text-[#8e8e8e] hover:text-red-400 transition-all shrink-0">
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>

        <div className="p-3 border-t border-[rgba(255,255,255,0.06)] space-y-1">
          <button onClick={() => setRightPanel("viewer")} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[#b4b4b4] text-[13px] hover:bg-[#2f2f2f] hover:text-[#ececec] transition-all duration-150 hover:scale-[1.02] active:scale-[0.98]"><Eye size={14} /> Visualizador</button>
          <button onClick={() => setRightPanel("database")} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[#b4b4b4] text-[13px] hover:bg-[#2f2f2f] hover:text-[#ececec] transition-all duration-150 hover:scale-[1.02] active:scale-[0.98]"><DbIcon size={14} /> Base de datos</button>
          <button onClick={() => setRightPanel("agenda")} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[#b4b4b4] text-[13px] hover:bg-[#2f2f2f] hover:text-[#ececec] transition-all duration-150 hover:scale-[1.02] active:scale-[0.98]"><Calendar size={14} /> Agenda</button>
          <button onClick={() => setRightPanel("notes")} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[#b4b4b4] text-[13px] hover:bg-[#2f2f2f] hover:text-[#ececec] transition-all duration-150 hover:scale-[1.02] active:scale-[0.98]"><StickyNote size={14} /> Notas</button>
          <button onClick={() => { setIsChessOpen(true); setRightPanel("chess"); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[#b4b4b4] text-[13px] hover:bg-[#2f2f2f] hover:text-[#ececec] transition-all duration-150 hover:scale-[1.02] active:scale-[0.98]"><Gamepad2 size={14} /> Ajedrez</button>
          <button onClick={() => { setIsSnakeOpen(true); setRightPanel("snake"); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[#b4b4b4] text-[13px] hover:bg-[#2f2f2f] hover:text-[#ececec] transition-all duration-150 hover:scale-[1.02] active:scale-[0.98]"><Gamepad2 size={14} /> Snake</button>
          <button onClick={() => { setIsTicTacToeOpen(true); setRightPanel("tictactoe"); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[#b4b4b4] text-[13px] hover:bg-[#2f2f2f] hover:text-[#ececec] transition-all duration-150 hover:scale-[1.02] active:scale-[0.98]"><Gamepad2 size={14} /> Tic Tac Toe</button>
          <button onClick={() => { setIsMemoryOpen(true); setRightPanel("memory"); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[#b4b4b4] text-[13px] hover:bg-[#2f2f2f] hover:text-[#ececec] transition-all duration-150 hover:scale-[1.02] active:scale-[0.98]"><Gamepad2 size={14} /> Memoria</button>
          <button onClick={() => { setIsWordRaceOpen(true); setRightPanel("wordrace"); }} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[#b4b4b4] text-[13px] hover:bg-[#2f2f2f] hover:text-[#ececec] transition-all duration-150 hover:scale-[1.02] active:scale-[0.98]"><Gamepad2 size={14} /> Word Race</button>

          <div className="pt-2 space-y-1">
            <button onClick={() => setRightPanel("arduino")} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[#b4b4b4] text-[13px] hover:bg-[#2f2f2f] hover:text-[#ececec] transition-all duration-150 hover:scale-[1.02] active:scale-[0.98]"><Cpu size={14} /> Arduino</button>
            <button onClick={() => setRightPanel("schematic")} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[#b4b4b4] text-[13px] hover:bg-[#2f2f2f] hover:text-[#ececec] transition-all duration-150 hover:scale-[1.02] active:scale-[0.98]"><Microscope size={14} /> Esquemas</button>
            <button onClick={() => setRightPanel("code")} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[#b4b4b4] text-[13px] hover:bg-[#2f2f2f] hover:text-[#ececec] transition-all duration-150 hover:scale-[1.02] active:scale-[0.98]"><Terminal size={14} /> Código</button>
            <button onClick={() => setRightPanel("sandbox")} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[#b4b4b4] text-[13px] hover:bg-[#2f2f2f] hover:text-[#ececec] transition-all duration-150 hover:scale-[1.02] active:scale-[0.98]"><Box size={14} /> Sandbox</button>
          </div>

          <div className="pt-2 border-t border-[rgba(255,255,255,0.06)]">
            <button onClick={() => setIsLiveMode(true)} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[#b4b4b4] text-[13px] hover:bg-[#2f2f2f] hover:text-[#ececec] transition-all duration-150 hover:scale-[1.02] active:scale-[0.98] group">
              <Mic size={14} className="group-hover:animate-pulse" /> Modo Live
            </button>
            <button onClick={() => setIsDebugMode(!isDebugMode)} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-[#8e8e8e] text-[12px] hover:bg-[#2f2f2f] hover:text-[#ececec] transition-all duration-150 hover:scale-[1.02] active:scale-[0.98]">
              <Bug size={13} /> {isDebugMode ? "Ocultar debug" : "Debug profiler"}
            </button>
          </div>
        </div>
      </div>

      {/* Toggle sidebar button */}
      <button onClick={() => setIsSidebarOpen(!isSidebarOpen)}
        className="absolute left-0 top-1/2 -translate-y-1/2 z-30 p-1.5 rounded-r-lg bg-[#171717] border border-l-0 border-[rgba(255,255,255,0.06)] text-[#8e8e8e] hover:text-[#ececec] transition-colors"
        style={{ left: isSidebarOpen ? 260 : 0 }}>
        {isSidebarOpen ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
      </button>

      {/* Main content area */}
      <div className="flex-1 flex flex-col min-w-0">
        <Chat
          messages={currentChat?.messages || []}
          onSendMessage={handleSendMessage}
          isLoading={isLoading}
          currentModelOverride={currentModelOverride}
          onModelOverrideChange={setCurrentModelOverride}
          selectedMediaUrl={selectedMediaUrl}
          isSpeaking={isSpeaking}
          currentMode={currentMode}
          projects={projects}
          activeProjectId={activeProjectId}
          onProjectChange={setActiveProjectId}
          onCreateProject={createProject}
          reasoningEnabled={reasoningEnabled}
          onReasoningToggle={() => setReasoningEnabled(!reasoningEnabled)}
          reasoningLevel={reasoningLevel}
          onReasoningLevelChange={setReasoningLevel}
          onStopSpeaking={stopSpeaking}
        />
      </div>

      {/* Right Panel (ChatGPT style slide-over) - only for non-fullscreen panels */}
      <AnimatePresence>
        {rightPanel && !["arduino","schematic","code","chess","snake","live","viewer","agenda","notes","tictactoe","memory","wordrace"].includes(rightPanel) && (
          <motion.div
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 420, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="glass-panel-light overflow-hidden shrink-0 relative border-l border-[rgba(255,255,255,0.05)]"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[rgba(255,255,255,0.06)]">
              <span className="text-[13px] font-medium text-[#ececec]">
                {rightPanel === "viewer" ? "Visualizador" : rightPanel === "database" ? "Base de datos" :
                 rightPanel === "agenda" ? "Agenda" : rightPanel === "notes" ? "Notas" :
                 rightPanel === "sandbox" ? "Sandbox" : rightPanel}
              </span>
              <button onClick={() => setRightPanel(null)} className="p-1.5 rounded-lg hover:bg-[#2f2f2f] text-[#8e8e8e] hover:text-[#ececec] transition-all duration-150 hover:scale-105 active:scale-95"><X size={15} /></button>
            </div>
            <div className="flex-1 overflow-y-auto h-[calc(100vh-48px)]">
              {rightPanel === "database" && <Database mediaItems={mediaItems} onAdd={() => fileManagerInputRef.current?.click()} onRemove={handleRemoveMedia} onToggleSelect={(url: string) => setSelectedMediaUrls(p => p.includes(url) ? p.filter(u => u !== url) : [...p, url])} selectedUrls={selectedMediaUrls} themeColor={themeColor} />}
              {rightPanel === "sandbox" && <ProjectSandbox isOpen={true} onClose={() => setRightPanel(null)} themeColor={themeColor} />}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Fullscreen workspace overlays */}
      <AnimatePresence>
        {rightPanel === "arduino" && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-[#1a1a1a]">
            <ArduinoWorkspace messages={currentChat?.messages || []} themeColor={themeColor} onClose={() => setRightPanel(null)} onRequestCode={handleSendMessage} />
          </motion.div>
        )}
        {rightPanel === "schematic" && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-[#1a1a1a]">
            <SchematicWorkspace messages={currentChat?.messages || []} themeColor={themeColor} onClose={() => setRightPanel(null)} isFullscreen={true} setIsFullscreen={() => {}} onAddMedia={handleAddMedia} mediaItems={mediaItems} onRequestCode={handleSendMessage} />
          </motion.div>
        )}
        {rightPanel === "code" && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-[#1a1a1a]">
            <CodeWorkspace messages={currentChat?.messages || []} themeColor={themeColor} onClose={() => setRightPanel(null)} isFullscreen={true} setIsFullscreen={() => {}} onRequestCode={handleSendMessage} />
          </motion.div>
        )}
        {rightPanel === "chess" && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-[#1a1a1a] flex items-center justify-center">
            <ChessWorkspace isHtmlFullscreen={true} setIsHtmlFullscreen={() => {}} onClose={() => { setIsChessOpen(false); setRightPanel(null); }} onAiMessage={(msg) => handleSendMessage(msg)} />
            <button onClick={() => { setIsChessOpen(false); setRightPanel(null); }} className="absolute top-4 right-4 p-2 rounded-lg hover:bg-[#2f2f2f] text-[#8e8e8e] hover:text-[#ececec] transition-all duration-150 hover:scale-105 active:scale-95 z-50">
              <X size={20} />
            </button>
          </motion.div>
        )}
        {rightPanel === "snake" && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-[#1a1a1a] flex items-center justify-center">
            <SnakeGame isOpen={true} onClose={() => { setIsSnakeOpen(false); setRightPanel(null); }} themeColor={themeColor} />
            <button onClick={() => { setIsSnakeOpen(false); setRightPanel(null); }} className="absolute top-4 right-4 p-2 rounded-lg hover:bg-[#2f2f2f] text-[#8e8e8e] hover:text-[#ececec] transition-all duration-150 hover:scale-105 active:scale-95 z-50">
              <X size={20} />
            </button>
          </motion.div>
        )}
        {rightPanel === "viewer" && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-[#0d0d0d]/95 backdrop-blur-xl flex items-center justify-center">
            <motion.div initial={{ scale: 0.92, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.92, opacity: 0 }} transition={{ duration: 0.25 }}
              className="w-[95vw] h-[90vh] glass-panel rounded-2xl overflow-hidden shadow-2xl border border-[rgba(255,255,255,0.06)]">
              <ThreeViewer images={selectedMediaUrls} themeColor={themeColor} isFullscreen={true} renderedImages={renderedImages} setRenderedImages={setRenderedImages} onClose={() => setRightPanel(null)} model3D={model3DUrl} setModel3D={setModel3DUrl} />
            </motion.div>
          </motion.div>
        )}
        {rightPanel === "agenda" && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-[#0d0d0d]/95 backdrop-blur-xl flex items-center justify-center">
            <motion.div initial={{ scale: 0.92, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.92, opacity: 0 }} transition={{ duration: 0.25 }}
              className="w-[90vw] max-w-[700px] max-h-[90vh] glass-panel rounded-2xl overflow-auto shadow-2xl border border-[rgba(255,255,255,0.06)]">
              <AgendaHabitsWidget isVisible={true} onClose={() => setRightPanel(null)} themeColor={themeColor} />
            </motion.div>
          </motion.div>
        )}
        {rightPanel === "notes" && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-[#0d0d0d]/95 backdrop-blur-xl flex items-center justify-center">
            <motion.div initial={{ scale: 0.92, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.92, opacity: 0 }} transition={{ duration: 0.25 }}
              className="w-[90vw] max-w-[650px] max-h-[85vh] glass-panel rounded-2xl overflow-auto shadow-2xl border border-[rgba(255,255,255,0.06)]">
              <NotesWidget isVisible={true} onClose={() => setRightPanel(null)} themeColor={themeColor} />
            </motion.div>
          </motion.div>
        )}
        {rightPanel === "tictactoe" && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-[#0d0d0d]/95 backdrop-blur-xl flex items-center justify-center">
            <motion.div initial={{ scale: 0.92, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.92, opacity: 0 }} transition={{ duration: 0.25 }}
              className="w-[400px] h-[500px] glass-panel rounded-2xl overflow-hidden shadow-2xl border border-[rgba(255,255,255,0.06)] relative">
              <button onClick={() => { setIsTicTacToeOpen(false); setRightPanel(null); }} className="absolute top-4 right-4 p-2 rounded-lg hover:bg-[#2f2f2f] text-[#8e8e8e] hover:text-[#ececec] transition-all duration-150 hover:scale-105 active:scale-95 z-10"><X size={18} /></button>
              <div className="text-sm font-medium text-[#b4b4b4] text-center pt-4">Tic Tac Toe</div>
              <TicTacToeGame onClose={() => { setIsTicTacToeOpen(false); setRightPanel(null); }} themeColor={themeColor} />
            </motion.div>
          </motion.div>
        )}
        {rightPanel === "memory" && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-[#0d0d0d]/95 backdrop-blur-xl flex items-center justify-center">
            <motion.div initial={{ scale: 0.92, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.92, opacity: 0 }} transition={{ duration: 0.25 }}
              className="w-[400px] h-[500px] glass-panel rounded-2xl overflow-hidden shadow-2xl border border-[rgba(255,255,255,0.06)] relative">
              <button onClick={() => { setIsMemoryOpen(false); setRightPanel(null); }} className="absolute top-4 right-4 p-2 rounded-lg hover:bg-[#2f2f2f] text-[#8e8e8e] hover:text-[#ececec] transition-all duration-150 hover:scale-105 active:scale-95 z-10"><X size={18} /></button>
              <div className="text-sm font-medium text-[#b4b4b4] text-center pt-4">Memoria</div>
              <MemoryGame onClose={() => { setIsMemoryOpen(false); setRightPanel(null); }} themeColor={themeColor} />
            </motion.div>
          </motion.div>
        )}
        {rightPanel === "wordrace" && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-[#0d0d0d]/95 backdrop-blur-xl flex items-center justify-center">
            <motion.div initial={{ scale: 0.92, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.92, opacity: 0 }} transition={{ duration: 0.25 }}
              className="w-[400px] h-[400px] glass-panel rounded-2xl overflow-hidden shadow-2xl border border-[rgba(255,255,255,0.06)] relative">
              <button onClick={() => { setIsWordRaceOpen(false); setRightPanel(null); }} className="absolute top-4 right-4 p-2 rounded-lg hover:bg-[#2f2f2f] text-[#8e8e8e] hover:text-[#ececec] transition-all duration-150 hover:scale-105 active:scale-95 z-10"><X size={18} /></button>
              <div className="text-sm font-medium text-[#b4b4b4] text-center pt-4">Word Race</div>
              <WordRaceGame onClose={() => { setIsWordRaceOpen(false); setRightPanel(null); }} themeColor={themeColor} />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* File inputs */}
      <input type="file" ref={fileManagerInputRef} className="hidden" multiple accept="image/*" onChange={(e) => {
        const files = e.target.files; if (!files) return;
        const newItems: MediaItem[] = [];
        let loaded = 0;
        Array.from(files).forEach(file => {
          const reader = new FileReader();
          reader.onload = (ev) => {
            const url = ev.target?.result as string;
            newItems.push({ id: Math.random().toString(36).substr(7), type: "image", url, name: file.name, timestamp: Date.now(), tags: file.name.split(/[\s.-]/).filter(w => w.length > 2) });
            loaded++;
            if (loaded === files.length) handleAddMedia(newItems);
          };
          reader.readAsDataURL(file);
        });
        if (fileManagerInputRef.current) fileManagerInputRef.current.value = "";
      }} />
      <input type="file" ref={model3DInputRef} className="hidden" multiple accept=".glb,.gltf,.obj,.fbx,.stl,.ply,.3ds,.dae,.blend" onChange={(e) => {
        const files = e.target.files; if (!files) return;
        const newItems: MediaItem[] = [];
        let loaded = 0;
        Array.from(files).forEach(file => {
          const reader = new FileReader();
          reader.onload = (ev) => {
            const url = ev.target?.result as string;
            newItems.push({ id: Math.random().toString(36).substr(7), type: "model3d", url, name: file.name, timestamp: Date.now(), tags: file.name.split(/[\s.-]/).filter(w => w.length > 2) });
            loaded++;
            if (loaded === files.length) { handleAddMedia(newItems); setModel3DUrl(url); }
          };
          reader.readAsDataURL(file);
        });
        if (model3DInputRef.current) model3DInputRef.current.value = "";
      }} />

      {/* Overlays */}
      {activeMusicQuery && <MusicPlayer query={activeMusicQuery} onClose={() => setActiveMusicQuery(null)} themeColor={themeColor} />}
      {isLiveMode && <LiveMode onClose={() => setIsLiveMode(false)} themeColor={themeColor} onToolCall={executeToolCall} memoryContext={memoryContext} mode={currentMode} initialScreenShare={isScreenSharingTriggered} />}
      <DynamicWindows windows={dynamicWindows} onClose={(id) => setDynamicWindows(p => p.filter(w => w.id !== id))}
        onMinimize={(id) => setDynamicWindows(p => p.map(w => w.id === id ? {...w, isMinimized: !w.isMinimized} : w))}
        onExpand={(id) => setDynamicWindows(p => p.map(w => w.id === id ? {...w, isFullscreen: !w.isFullscreen} : w))}
        themeColor={themeColor} activeProtocol={activeProtocol} setActiveProtocol={setActiveProtocol}
        isLaberintoActive={isLaberintoActive} agentChain={agentChain} setAgentChain={setAgentChain}
        isAgentCancelledRef={isAgentCancelledRef} enjambreHistory={enjambreHistory} />
      <VirtualCursor targetX={virtualCursor.x} targetY={virtualCursor.y} isActive={virtualCursor.isActive} themeColor={themeColor} />
      {isTasksVisible && <TasksWidget tasks={tasks} isVisible={isTasksVisible} onClose={() => setIsTasksVisible(false)} onToggle={async (id) => { const ut = tasks.map(t => t.id === id ? {...t, completed: !t.completed} : t); setTasks(ut); await saveTasks(ut).catch(console.error); }}
        onDelete={async (id) => { const ut = tasks.filter(t => t.id !== id); setTasks(ut); await saveTasks(ut).catch(console.error); }} themeColor={themeColor} />}
      {isNotesVisible && <NotesWidget isVisible={isNotesVisible} onClose={() => setIsNotesVisible(false)} themeColor={themeColor} />}

      {/* Debug panel */}
      {isDebugMode && (
        <div className="fixed top-0 right-[420px] w-[500px] h-screen bg-[#171717] border-l border-[rgba(255,255,255,0.06)] z-50 flex flex-col animate-slide-left overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[rgba(255,255,255,0.06)]">
            <span className="text-[12px] font-medium text-[#ececec] flex items-center gap-2"><Terminal size={14} /> System Profiler</span>
            <div className="flex gap-1">
              <button onClick={() => setInternalLogs([])} className="text-[10px] text-[#8e8e8e] hover:text-[#ececec] px-2 py-1 rounded">Clear</button>
              <button onClick={() => setIsDebugMode(false)} className="text-[10px] text-red-400 hover:text-red-300 px-2 py-1 rounded">Close</button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {internalLogs.length === 0 ? <div className="text-center py-12 text-[#8e8e8e] text-sm">Sin eventos</div> :
              internalLogs.map(log => (
                <div key={log.id} className="bg-[#2f2f2f] rounded-lg p-3 border border-[rgba(255,255,255,0.04)] text-[12px]">
                  <div className="flex justify-between mb-1">
                    <span className="text-[#b4b4b4] font-medium">{log.type}</span>
                    <span className="text-[#6e6e6e]">{log.timestamp.toLocaleTimeString()}</span>
                  </div>
                  <div className="text-[#ececec]">{log.message}</div>
                  {log.detail && <pre className="mt-2 bg-[#171717] p-2 rounded text-[#8e8e8e] text-[10px] overflow-x-auto">{JSON.stringify(log.detail, null, 2)}</pre>}
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Toasts */}
      <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[200] flex flex-col gap-2 pointer-events-none">
        <AnimatePresence>
          {toasts.map(t => (
            <motion.div key={t.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -5 }}
              className={`px-4 py-2.5 rounded-xl text-[13px] pointer-events-auto shadow-lg ${t.type === "error" ? "bg-red-500/20 border border-red-500/30 text-red-300" : t.type === "success" ? "bg-green-500/20 border border-green-600/30 text-green-300" : "bg-[#2f2f2f] border border-[rgba(255,255,255,0.1)] text-[#ececec]"}`}>
              {t.message}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <audio ref={audioRef} className="hidden" />
      <input type="file" ref={themeFileInputRef} className="hidden" accept=".html" onChange={(e) => {
        const file = e.target.files?.[0]; if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => { const td = parseThemeChipHtml(ev.target?.result as string); if (td) { setCustomTheme(td); setThemeColor(td.themeColor); } };
        reader.readAsText(file); if (themeFileInputRef.current) themeFileInputRef.current.value = "";
      }} />
    </div>
  );
}
