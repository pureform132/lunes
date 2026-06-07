import React, { useEffect, useState, useRef, useCallback } from "react";
import { GoogleGenAI, LiveServerMessage, Modality } from "@google/genai";
import { Loader2 } from "lucide-react";
import { allTools, getLiveSystemInstruction } from "../services/ai";

interface Props {
  onClose: () => void;
  themeColor: string;
  onToolCall: (call: any) => Promise<any>;
  memoryContext: string;
  mode?: string;
  initialScreenShare?: boolean;
}

export const LiveMode: React.FC<Props> = ({
  onClose,
  themeColor,
  onToolCall,
  memoryContext,
}) => {
  const [isConnecting, setIsConnecting] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [userTranscript, setUserTranscript] = useState("");
  const [statusText, setStatusText] = useState("Connecting...");
  const [reconnectAttempt, setReconnectAttempt] = useState(0);

  const transcriptTimeoutRef = useRef<any>(null);
  const orbRef = useRef<HTMLDivElement>(null);
  const isMicMutedRef = useRef(false);
  const isClosingRef = useRef(false);
  const reconnectTimerRef = useRef<any>(null);
  const startLiveSessionRef = useRef<(() => Promise<void>) | null>(null);
  const isAiSpeakingRef = useRef(false);
  const sessionRef = useRef<any>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const nextPlayTimeRef = useRef<number>(0);
  const isConnectedRef = useRef(false);
  const onToolCallRef = useRef(onToolCall);

  useEffect(() => { onToolCallRef.current = onToolCall; }, [onToolCall]);
  useEffect(() => { isAiSpeakingRef.current = isAiSpeaking; }, [isAiSpeaking]);
  useEffect(() => { isMicMutedRef.current = isMicMuted; }, [isMicMuted]);

  // Mouse-follow effect on orb
  useEffect(() => {
    const handleMouse = (e: MouseEvent) => {
      const orb = orbRef.current;
      if (!orb) return;
      const x = ((e.clientX / window.innerWidth) - 0.5) * 20;
      const y = ((e.clientY / window.innerHeight) - 0.5) * 20;
      orb.style.transform = `translate(${x}px, ${y}px)`;
    };
    window.addEventListener("mousemove", handleMouse);
    return () => window.removeEventListener("mousemove", handleMouse);
  }, []);

  // Mute/unmute handler - stops audio input at the processor level
  const toggleMicMute = useCallback(() => {
    setIsMicMuted(p => !p);
  }, []);

  const cleanup = useCallback(() => {
    isClosingRef.current = true;
    if (reconnectTimerRef.current) { clearTimeout(reconnectTimerRef.current); reconnectTimerRef.current = null; }
    if (processorRef.current) { try { processorRef.current.disconnect(); } catch {} processorRef.current = null; }
    if (mediaStreamRef.current) { mediaStreamRef.current.getTracks().forEach(t => { try { t.stop(); } catch {} }); mediaStreamRef.current = null; }
    if (audioContextRef.current) { audioContextRef.current.close().catch(() => {}); audioContextRef.current = null; }
    if (sessionRef.current) {
      sessionRef.current.then((s: any) => { try { s.close(); } catch {} }).catch(() => {});
      sessionRef.current = null;
    }
    clearTimeout(transcriptTimeoutRef.current);
  }, []);

  useEffect(() => {
    let isMounted = true;
    const memoryToUse = memoryContext;

    const startLiveSession = async () => {
      try {
        if (isClosingRef.current) return;
        setIsConnecting(true);
        
        const keyRes = await fetch("/api/config?key=gemini");
        const { apiKey } = await keyRes.json();
        if (!apiKey) throw new Error("GEMINI_API_KEY not configured on server");
        if (!apiKey) throw new Error("API Key not found");

        const ai = new GoogleGenAI({ apiKey });
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new AudioContextClass({ sampleRate: 16000 });
        if (!isMounted) { ctx.close(); return; }
        audioContextRef.current = ctx;

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        if (!isMounted) { stream.getTracks().forEach(t => t.stop()); return; }
        mediaStreamRef.current = stream;

        const source = ctx.createMediaStreamSource(stream);
        const processor = ctx.createScriptProcessor(1024, 1, 1);
        processorRef.current = processor;
        source.connect(processor);
        processor.connect(ctx.destination);

        const systemInstruction = getLiveSystemInstruction(memoryToUse)
          + "\nResponde y conversa estrictamente en ESPANOL LATINO. Se natural y amigable."
          + "\nTUS RESPUESTAS DEBEN SER INSTANTANEAS Y EXTREMADAMENTE CORTAS."
          + "\nMaximo 1 o 2 oraciones cortas por respuesta.";

        const sessionPromise = ai.live.connect({
          model: "gemini-3.1-flash-live-preview",
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName: "Aoede" } },
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction,
            tools: [{ functionDeclarations: allTools }],
          },
          callbacks: {
            onopen: () => {
              if (!isMounted) return;
              isConnectedRef.current = true;
              setIsConnecting(false);
              setStatusText("Listening...");
            },
            onmessage: async (message: LiveServerMessage) => {
              if (!isMounted) return;

              if (message.serverContent?.interrupted) {
                activeSourcesRef.current.forEach(s => { try { s.stop(); } catch {} });
                activeSourcesRef.current = [];
                nextPlayTimeRef.current = 0;
                setIsAiSpeaking(false);
              }

              const incomingTranscript = (message as any).inputAudioTranscription?.transcript;
              if (incomingTranscript) {
                setUserTranscript(incomingTranscript);
                clearTimeout(transcriptTimeoutRef.current);
                transcriptTimeoutRef.current = setTimeout(() => setUserTranscript(""), 5000);
              }

              const base64Audio = message.serverContent?.modelTurn?.parts?.[0]?.inlineData?.data;
              if (base64Audio && ctx) {
                if (ctx.state === "closed") return;
                setIsAiSpeaking(true);
                setStatusText("Speaking...");

                const binaryString = atob(base64Audio);
                const bytes = new Uint8Array(binaryString.length);
                for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i);

                const pcmData = new Int16Array(bytes.buffer);
                const floatData = new Float32Array(pcmData.length);
                for (let i = 0; i < pcmData.length; i++) floatData[i] = pcmData[i] / 32768.0;

                const buffer = ctx.createBuffer(1, floatData.length, 24000);
                buffer.getChannelData(0).set(floatData);

                const sourceNode = ctx.createBufferSource();
                sourceNode.buffer = buffer;
                sourceNode.connect(ctx.destination);
                sourceNode.onended = () => {
                  activeSourcesRef.current = activeSourcesRef.current.filter(s => s !== sourceNode);
                  if (activeSourcesRef.current.length === 0 && isMounted) {
                    setIsAiSpeaking(false);
                    setStatusText("Listening...");
                  }
                };

                if (nextPlayTimeRef.current < ctx.currentTime) nextPlayTimeRef.current = ctx.currentTime;
                sourceNode.start(nextPlayTimeRef.current);
                activeSourcesRef.current.push(sourceNode);
                nextPlayTimeRef.current += buffer.duration;
              }

              // Tool calls
              if (message.toolCall) {
                const functionCalls = message.toolCall.functionCalls;
                if (functionCalls?.length > 0) {
                  const functionResponses = [];
                  for (const call of functionCalls) {
                    try {
                      const response = await onToolCallRef.current(call);
                      if (response) functionResponses.push({ id: call.id, name: call.name, response: response.response });
                    } catch {}
                  }
                  if (functionResponses.length > 0) {
                    sessionPromise.then(session => {
                      if (typeof session.sendToolResponse === 'function') {
                        session.sendToolResponse({ functionResponses });
                      } else {
                        (session as any).send({ toolResponse: { functionResponses } });
                      }
                    }).catch(() => {});
                  }
                }
              }
            },
            onerror: (err) => {
              console.error("Live API Error:", err);
              if (isMounted && !isClosingRef.current) {
                setStatusText("Error - reconectando...");
              }
            },
            onclose: () => {
              if (!isMounted) return;
              isConnectedRef.current = false;
              if (!isClosingRef.current && reconnectAttempt < 3) {
                console.warn(`Live session closed unexpectedly. Reconnect attempt ${reconnectAttempt + 1}/3...`);
                setStatusText(`Reconnecting (${reconnectAttempt + 1}/3)...`);
                setReconnectAttempt(prev => prev + 1);
                const delay = Math.min(1000 * Math.pow(2, reconnectAttempt), 8000);
                reconnectTimerRef.current = setTimeout(() => {
                  if (isMounted && startLiveSessionRef.current) {
                    cleanup();
                    isClosingRef.current = false;
                    startLiveSessionRef.current();
                  }
                }, delay);
              } else if (!isClosingRef.current) {
                setError("Conexion perdida. Intenta de nuevo.");
                setStatusText("Disconnected");
              }
            },
          },
        });

        sessionRef.current = sessionPromise;

        // Audio processor - sends mic data to Live API
        let smoothedVolume = 0;
        let isUserSpeaking = false;
        let lastUserSpeechTime = 0;
        const liveModeTimeoutMs = 800;

        processor.onaudioprocess = (e) => {
          if (!isConnectedRef.current) return;

          if (isMicMutedRef.current) {
            // Send silence when muted
            const silenceBuffer = new Int16Array(1024);
            const silenceBinary = btoa(String.fromCharCode(...new Uint8Array(silenceBuffer.buffer as any) as any));
            sessionPromise.then((session: any) => {
              if (typeof session.sendRealtimeInput === "function") {
                session.sendRealtimeInput({ audio: { data: silenceBinary, mimeType: "audio/pcm;rate=16000" } });
              }
            }).catch(() => {});
            return;
          }

          const inputData = e.inputBuffer.getChannelData(0);
          let sum = 0;
          for (let i = 0; i < inputData.length; i++) sum += inputData[i] * inputData[i];
          const rms = Math.sqrt(sum / inputData.length);
          smoothedVolume = smoothedVolume * 0.8 + rms * 0.2;

          const currentThreshold = isAiSpeakingRef.current ? 0.045 : 0.005;

          if (smoothedVolume > currentThreshold) {
            if (!isUserSpeaking) isUserSpeaking = true;
            lastUserSpeechTime = Date.now();
          } else if (isUserSpeaking && Date.now() - lastUserSpeechTime > liveModeTimeoutMs) {
            isUserSpeaking = false;
            sessionPromise.then((session: any) => {
              const msg = { clientContent: { turnComplete: true } };
              if (session.conn?.readyState === 1) session.conn.send(JSON.stringify(msg));
              else if (typeof session.sendClientContent === 'function') session.sendClientContent({ turnComplete: true });
              else if (typeof session.send === 'function') session.send(msg);
            }).catch(() => {});
          }

          const pcmData = new Int16Array(inputData.length);
          for (let i = 0; i < inputData.length; i++) {
            pcmData[i] = Math.max(-32768, Math.min(32767, inputData[i] * 32768));
          }

          const buffer = new Uint8Array(pcmData.buffer);
          let binary = "";
          for (let i = 0; i < buffer.byteLength; i++) binary += String.fromCharCode(buffer[i]);
          const base64Data = btoa(binary);

          sessionPromise.then((session: any) => {
            if (typeof session.sendRealtimeInput === "function") {
              session.sendRealtimeInput({ audio: { data: base64Data, mimeType: "audio/pcm;rate=16000" } });
            } else {
              const msg = { realtimeInput: { mediaChunks: [{ mimeType: "audio/pcm;rate=16000", data: base64Data }] } };
              if (session.conn?.readyState === 1) session.conn.send(JSON.stringify(msg));
              else if (typeof session.send === 'function') session.send(msg);
            }
          }).catch(() => {});
        };
      } catch (err: any) {
        console.error("Failed to start live session:", err);
        if (!isMounted) return;
        if (!isClosingRef.current && reconnectAttempt < 3) {
          setStatusText(`Reintentando (${reconnectAttempt + 1}/3)...`);
          setReconnectAttempt(prev => prev + 1);
          const delay = Math.min(1500 * Math.pow(2, reconnectAttempt), 10000);
          reconnectTimerRef.current = setTimeout(() => {
            if (isMounted && startLiveSessionRef.current && !isClosingRef.current) {
              startLiveSessionRef.current();
            }
          }, delay);
        } else {
          setError(`Error: ${err?.message || String(err)}`);
          setIsConnecting(false);
          setStatusText("Error de conexion");
        }
      }
    };

    startLiveSessionRef.current = startLiveSession;

    startLiveSession();

    return () => {
      isMounted = false;
      cleanup();
    };
  }, []); // Only run once - system prompt + memory injected at mount

  return (
    <div className="fixed inset-0 z-[200] flex flex-col bg-[#131313] overflow-hidden font-sans antialiased">
      {/* Top Info Bar */}
      <header className="absolute top-0 w-full z-50 flex justify-between items-center px-8 h-14 mt-2">
        <span className="text-[15px] font-semibold text-[#e5e2e1] tracking-tight">Lunes AI</span>
        <div className="flex items-center gap-2 bg-[#1c1b1b] backdrop-blur-xl rounded-full px-4 py-1.5 border border-[rgba(255,255,255,0.06)]">
          <div className={`w-1.5 h-1.5 rounded-full ${error ? 'bg-red-500' : isConnecting ? 'bg-yellow-500' : 'bg-emerald-500'}`} />
          <span className="text-[11px] text-[#c4c7c8] font-medium">
            {error ? "Error" : isConnecting ? "Connecting..." : "Connected"}
          </span>
        </div>
      </header>

      {/* Main Canvas - The Orb */}
      <main className="absolute inset-0 flex flex-col items-center justify-center">
        {/* Ambient Background Rings */}
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-[0.15]">
          {[0, 1.3, 2.6].map((delay, i) => (
            <div
              key={i}
              className="absolute w-[30vw] h-[30vw] rounded-full border border-white/20"
              style={{ animation: `ripple-live 4s cubic-bezier(0.4,0,0.2,1) infinite`, animationDelay: `${delay}s` }}
            />
          ))}
        </div>

        {/* Central Orb */}
        <div
          ref={orbRef}
          className="relative z-10 w-64 h-64 md:w-80 md:h-80 rounded-full flex items-center justify-center transition-transform duration-700 ease-out cursor-default select-none"
          style={{
            boxShadow: '0 0 60px rgba(255,255,255,0.04), inset 0 0 40px rgba(255,255,255,0.03), inset 20px 20px 60px rgba(255,255,255,0.06), inset -20px -20px 60px rgba(0,0,0,0.8)',
            background: 'radial-gradient(circle at 30% 30%, #353534 0%, #121212 60%, #050505 100%)',
            animation: `pulse-orb-live ${isAiSpeaking ? '2s' : '4s'} ease-in-out infinite alternate`,
            filter: isAiSpeaking ? 'brightness(1.1)' : 'brightness(0.9)',
          }}
        >
          {/* Inner visual core */}
          <div
            className="w-1/3 h-1/3 rounded-full bg-white absolute"
            style={{
              opacity: isAiSpeaking ? 0.5 : 0.3,
              filter: 'blur(30px)',
              transform: isAiSpeaking ? 'scale(1.1)' : 'scale(0.8)',
              transition: 'all 0.5s ease',
            }}
          />
          {/* Surface reflection */}
          <div className="absolute top-[10%] left-[15%] w-1/3 h-1/4 rounded-full bg-white opacity-10 blur-xl transform rotate-[-45deg]" />
          <div className="absolute w-full h-full rounded-full bg-[radial-gradient(ellipse_at_top,var(--tw-gradient-stops))] from-white/5 via-transparent to-transparent" />

          {/* Inner loading spinner when connecting */}
          {isConnecting && (
            <div className="absolute inset-0 flex items-center justify-center">
              <Loader2 size={32} className="text-white/30 animate-spin" strokeWidth={1.5} />
            </div>
          )}
        </div>

        {/* Status Text */}
        <div className="absolute bottom-[22%] text-center w-full z-10 pointer-events-none">
          <p className={`text-[13px] tracking-[0.15em] font-medium transition-colors duration-500 ${
            isConnecting ? 'text-[#c4c7c8] animate-pulse' :
            error ? 'text-red-400' :
            isMicMuted ? 'text-amber-400' :
            isAiSpeaking ? 'text-white/80' :
            'text-[#8e9192]'
          }`}>
            {isConnecting ? "Sincronizando..." :
             error ? "Error de conexion" :
             isMicMuted ? "Mic silenced" :
             isAiSpeaking ? "Speaking..." :
             "Listening..."}
          </p>
        </div>

        {/* Transcript bubble */}
        {userTranscript && (
          <div className="absolute bottom-[14%] z-20 px-6 py-3 max-w-[90vw] md:max-w-[460px] rounded-2xl bg-[#1c1b1b]/90 backdrop-blur-2xl border border-[rgba(255,255,255,0.06)] text-center transition-all duration-300">
            <p className="text-white/80 text-sm leading-relaxed">{userTranscript}</p>
          </div>
        )}
      </main>

      {/* Bottom Toolbar */}
      <nav className="absolute bottom-10 left-1/2 -translate-x-1/2 z-50 flex items-center gap-6 px-5 py-2 rounded-full mx-auto"
        style={{
          background: 'rgba(18,18,18,0.4)',
          backdropFilter: 'blur(40px)',
          WebkitBackdropFilter: 'blur(40px)',
          boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.15), 0 8px 32px rgba(0,0,0,0.5)',
          border: '1px solid rgba(255,255,255,0.05)',
          borderTop: '1px solid rgba(255,255,255,0.12)',
        }}
      >
        {/* Back */}
        <button
          onClick={onClose}
          className="flex flex-col items-center justify-center text-white/50 p-3 hover:text-white/80 hover:bg-white/5 rounded-full transition-all duration-200 hover:scale-110 active:scale-90 group relative"
          title="Back"
        >
          <span className="text-[22px] select-none">{'←'}</span>
          <span className="absolute -top-9 bg-[#2a2a2a] text-white text-[10px] px-2.5 py-1 rounded-md border border-[rgba(255,255,255,0.08)] opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none">
            Back
          </span>
        </button>

        {/* Mute Toggle */}
        <button
          onClick={toggleMicMute}
          className={`flex flex-col items-center justify-center p-3 rounded-full transition-all duration-200 hover:scale-110 active:scale-90 group relative ${
            isMicMuted
              ? 'text-red-400 bg-red-500/10 hover:bg-red-500/20'
              : 'text-white/60 hover:text-white hover:bg-white/5'
          }`}
          title={isMicMuted ? "Unmute" : "Mute"}
        >
          <span className="text-[22px] select-none transition-transform duration-300">
            {isMicMuted ? '🔇' : '🎤'}
          </span>
          <span className="absolute -top-9 bg-[#2a2a2a] text-white text-[10px] px-2.5 py-1 rounded-md border border-[rgba(255,255,255,0.08)] opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none">
            {isMicMuted ? "Unmute" : "Mute"}
          </span>
        </button>

        {/* End Call */}
        <button
          onClick={onClose}
          className="flex flex-col items-center justify-center bg-white text-[#131313] rounded-full p-3 hover:bg-white/90 shadow-[0_0_20px_rgba(255,255,255,0.25)] transition-all duration-200 hover:scale-110 active:scale-90 group relative"
          title="End"
        >
          <span className="text-[22px] select-none">{'✕'}</span>
          <span className="absolute -top-9 bg-white text-[#131313] text-[10px] px-2.5 py-1 rounded-md shadow-lg opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none">
            End
          </span>
        </button>
      </nav>

      {/* Inline keyframes */}
      <style>{`
        @keyframes pulse-orb-live {
          0% { transform: scale(0.97); box-shadow: 0 0 50px rgba(255,255,255,0.03), inset 0 0 30px rgba(255,255,255,0.02), inset 20px 20px 50px rgba(255,255,255,0.05), inset -20px -20px 50px rgba(0,0,0,0.7); }
          100% { transform: scale(1.03); box-shadow: 0 0 90px rgba(255,255,255,0.08), inset 0 0 60px rgba(255,255,255,0.08), inset 20px 20px 70px rgba(255,255,255,0.12), inset -20px -20px 70px rgba(0,0,0,0.9); }
        }
        @keyframes ripple-live {
          0% { transform: scale(0.8); opacity: 0.6; border-width: 2px; }
          100% { transform: scale(2); opacity: 0; border-width: 0px; }
        }
      `}</style>
    </div>
  );
};
