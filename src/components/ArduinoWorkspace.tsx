import React, { useEffect, useState } from 'react';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import mermaid from 'mermaid';
import { Code2, GitBranch, Play, ZoomIn, ZoomOut, Maximize, X, Cpu } from 'lucide-react';
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';

interface ArduinoWorkspaceProps {
  themeColor: string;
  messages: any[];
  isFullscreen?: boolean;
  setIsFullscreen?: (val: boolean) => void;
  onClose?: () => void;
  onRequestCode?: (text: string) => void;
}

export default function ArduinoWorkspace({ themeColor, messages = [], isFullscreen = true, setIsFullscreen, onClose, onRequestCode }: ArduinoWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<'code' | 'diagram'>('code');
  const [codeContent, setCodeContent] = useState<string>('// Esperando código de L.U.N.E.S...');
  const [mermaidContent, setMermaidContent] = useState<string>('');
  const [promptInput, setPromptInput] = useState('');
  const [isRequesting, setIsRequesting] = useState(false);

  useEffect(() => {
    mermaid.initialize({ 
      startOnLoad: true, 
      theme: 'dark',
      securityLevel: 'loose',
      fontFamily: 'monospace',
      flowchart: {
        htmlLabels: true,
        curve: 'basis'
      }
    });
  }, []);

  useEffect(() => {
    if (!messages || messages.length === 0) return;
    let foundCode = '';
    let foundMermaid = '';

    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      if (msg.role === 'model') {
        const text = msg.text || '';
        
        // Extract mermaid
        const mermaidMatch = text.match(/```mermaid\n([\s\S]*?)```/);
        if (mermaidMatch && !foundMermaid) {
          foundMermaid = mermaidMatch[1];
        }

        // Extract cpp/arduino code
        const codeMatch = text.match(/```(?:cpp|arduino|c\+\+|c)\n([\s\S]*?)```/);
        if (codeMatch && !foundCode) {
          foundCode = codeMatch[1];
        }
      }
    }

    if (foundCode) setCodeContent(foundCode);
    if (foundMermaid) {
      setMermaidContent(foundMermaid);
      if (!foundCode && activeTab === 'code') setActiveTab('diagram');
    }
  }, [messages]);

  useEffect(() => {
    if (activeTab === 'diagram' && mermaidContent) {
      const renderDiagram = async () => {
        try {
          const element = document.getElementById('mermaid-container');
          if (element) {
            element.innerHTML = '';
            const { svg } = await mermaid.render('mermaid-svg', mermaidContent);
            element.innerHTML = svg;
          }
        } catch (e) {
          console.error('Mermaid render error:', e);
        }
      };
      renderDiagram();
    }
  }, [activeTab, mermaidContent]);

  return (
    <div className="w-full h-full flex flex-col bg-[#1a1a1a] rounded-xl overflow-hidden border border-[rgba(255,255,255,0.08)] shadow-2xl relative">
      {/* Header */}
      <div className="h-10 border-b border-[rgba(255,255,255,0.06)] flex items-center px-4 shrink-0 bg-[#171717] justify-between">
        <div className="flex items-center gap-3">
          <Cpu size={14} className="text-emerald-500/80" />
          <span className="text-[11px] font-medium text-[#b4b4b4]">Arduino Workspace</span>
        </div>
        <div className="flex gap-1">
          {onClose && (
            <button onClick={onClose} className="p-1 rounded-md hover:bg-[#3b3b3b] text-[#8e8e8e] hover:text-[#ececec] transition-colors">
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-hidden relative bg-[#1e1e1e]">
        <div className="flex items-center gap-1 px-4 py-2 bg-[#171717] border-b border-[rgba(255,255,255,0.04)]">
          <button onClick={() => setActiveTab('code')} className={`px-3 py-1 rounded-md text-[11px] transition-colors ${activeTab === 'code' ? 'bg-[#2f2f2f] text-[#ececec]' : 'text-[#8e8e8e] hover:text-[#ececec]'}`}><Code2 size={12} className="inline mr-1" />Código</button>
          <button onClick={() => setActiveTab('diagram')} className={`px-3 py-1 rounded-md text-[11px] transition-colors ${activeTab === 'diagram' ? 'bg-[#2f2f2f] text-[#ececec]' : 'text-[#8e8e8e] hover:text-[#ececec]'}`}><GitBranch size={12} className="inline mr-1" />Diagrama</button>
        </div>
        {activeTab === 'code' ? (
          <div className="w-full h-full overflow-auto" style={{ scrollbarWidth: 'thin', scrollbarColor: '#3b3b3b #1e1e1e' }}>
            <SyntaxHighlighter 
              language="cpp" 
              style={vscDarkPlus}
              customStyle={{ margin: 0, padding: '1.5rem', background: '#1e1e1e', height: '100%', fontSize: '12px', lineHeight: '1.6' }}
              showLineNumbers={true}
            >
              {codeContent}
            </SyntaxHighlighter>
          </div>
        ) : (
          <div className="w-full h-full overflow-hidden relative bg-[#1e1e1e]">
            {mermaidContent ? (
              <TransformWrapper
                initialScale={1}
                minScale={0.1}
                maxScale={10}
                centerOnInit={true}
                wheel={{ step: 0.1 }}
                limitToBounds={false}
                panning={{ disabled: false, velocityDisabled: false }}
              >
                {({ zoomIn, zoomOut, resetTransform }) => (
                  <React.Fragment>
                    <div className="absolute top-4 right-4 z-10 flex gap-2 bg-[#2f2f2f] p-1.5 rounded-lg border border-[rgba(255,255,255,0.08)]">
                      <button onClick={() => zoomIn()} className="p-1.5 hover:bg-[#3b3b3b] rounded text-[#b4b4b4] hover:text-[#ececec] transition-colors" title="Acercar">
                        <ZoomIn size={16} />
                      </button>
                      <button onClick={() => zoomOut()} className="p-1.5 hover:bg-[#3b3b3b] rounded text-[#b4b4b4] hover:text-[#ececec] transition-colors" title="Alejar">
                        <ZoomOut size={16} />
                      </button>
                      <button onClick={() => resetTransform()} className="p-1.5 hover:bg-[#3b3b3b] rounded text-[#b4b4b4] hover:text-[#ececec] transition-colors" title="Centrar">
                        <Maximize size={16} />
                      </button>
                    </div>
                    <TransformComponent wrapperStyle={{ width: "100%", height: "100%" }} contentStyle={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <div id="mermaid-container" className="flex justify-center items-center w-full h-full p-8 cursor-grab active:cursor-grabbing"></div>
                    </TransformComponent>
                  </React.Fragment>
                )}
              </TransformWrapper>
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <div className="text-[#8e8e8e] text-sm text-center">
                  Esperando esquema de circuito de L.U.N.E.S...
                  <div className="text-[#6e6e6e] text-xs mt-2">Procesamiento en curso</div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      
      {/* Prompt input bar */}
      {onRequestCode && (
        <form onSubmit={(e) => { e.preventDefault(); if (!promptInput.trim() || isRequesting) return; setIsRequesting(true); onRequestCode(`[ARDUINO WORKSPACE]: ${promptInput}`); setPromptInput(''); setTimeout(() => setIsRequesting(false), 2000); }}
          className="h-10 border-t border-[rgba(255,255,255,0.06)] flex items-center px-3 shrink-0 bg-[#171717] gap-2">
          <input
            type="text"
            value={promptInput}
            onChange={e => setPromptInput(e.target.value)}
            placeholder="Pidele a Lunes que genere o modifique codigo Arduino..."
            className="flex-1 bg-transparent text-[12px] text-[#ececec] placeholder-[#6e6e6e] outline-none"
            disabled={isRequesting}
          />
          <button type="submit" disabled={!promptInput.trim() || isRequesting}
            className={`px-3 py-1 rounded-md text-[11px] font-medium transition-all duration-150 hover:scale-105 active:scale-95 ${
              promptInput.trim() && !isRequesting ? 'bg-[#ececec] text-[#212121]' : 'bg-[#2f2f2f] text-[#6e6e6e]'
            }`}>
            {isRequesting ? '...' : 'Generar'}
          </button>
        </form>
      )}

      {/* Footer */}
      <div className="h-7 border-t border-[rgba(255,255,255,0.04)] flex items-center px-4 shrink-0 bg-[#171717] text-[#6e6e6e] text-[10px] justify-between">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5 text-emerald-500/60"><div className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Ready</span>
          <span>Arduino Uno R3</span>
          <span>COM3 115200</span>
        </div>
        <span>UTF-8</span>
      </div>
    </div>
  );
}
