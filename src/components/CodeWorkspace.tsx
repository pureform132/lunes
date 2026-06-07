import React, { useEffect, useState, useRef } from 'react';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { Code2, Copy, Check, X, Download, Eye, Monitor } from 'lucide-react';

const EXT_MAP: Record<string, string> = {
  javascript: 'js', typescript: 'ts', jsx: 'jsx', tsx: 'tsx',
  html: 'html', css: 'css', python: 'py', json: 'json',
  xml: 'xml', markdown: 'md', yaml: 'yaml', sql: 'sql',
  bash: 'sh', shell: 'sh', c: 'c', cpp: 'cpp', java: 'java',
  go: 'go', rust: 'rs', php: 'php', ruby: 'rb', graphql: 'graphql',
  js: 'js', ts: 'ts', py: 'py', md: 'md',
};

interface CodeWorkspaceProps {
  themeColor: string;
  messages: any[];
  isFullscreen?: boolean;
  setIsFullscreen?: (val: boolean) => void;
  onClose?: () => void;
  onRequestCode?: (text: string) => void;
}

export default function CodeWorkspace({ themeColor, messages = [], isFullscreen, setIsFullscreen, onClose, onRequestCode }: CodeWorkspaceProps) {
  const [codeContent, setCodeContent] = useState<string>('// Esperando codigo de L.U.N.E.S...');
  const [language, setLanguage] = useState<string>('javascript');
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<'code' | 'preview'>('code');
  const [promptInput, setPromptInput] = useState('');
  const [isRequesting, setIsRequesting] = useState(false);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);

  const extractCode = (text: string) => {
    // Try to extract full HTML document first
    const htmlDoc = text.match(/```(?:html|xml)\s*\n([\s\S]*?)```/im);
    if (htmlDoc) return { code: htmlDoc[1], lang: 'html' };

    // Any code block
    const codeMatch = text.match(/```([a-zA-Z0-9_+-]*)\s*\n([\s\S]*?)```/im);
    if (codeMatch) return { code: codeMatch[2], lang: codeMatch[1] || 'javascript' };

    // No code block found - return full text
    return null;
  };

  useEffect(() => {
    if (!messages || messages.length === 0) return;
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      if (msg.role === 'model') {
        const result = extractCode(msg.text || '');
        if (result) {
          setLanguage(result.lang);
          setCodeContent(result.code);
          if (result.lang === 'html') {
            setPreviewSrc(`data:text/html;charset=utf-8,${encodeURIComponent(result.code)}`);
            setActiveTab('preview');
          }
          break;
        }
      }
    }
  }, [messages]);

  const handleCopy = () => {
    navigator.clipboard.writeText(codeContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const ext = EXT_MAP[language] || language || 'txt';
    const mimeMap: Record<string, string> = {
      html: 'text/html', css: 'text/css', js: 'text/javascript',
      ts: 'text/typescript', py: 'text/x-python', json: 'application/json',
      xml: 'application/xml', md: 'text/markdown',
    };
    const mime = mimeMap[ext] || 'text/plain';
    const blob = new Blob([codeContent], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lunes-code.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleOpenInBrowser = () => {
    if (language === 'html') {
      const w = window.open('', '_blank');
      if (w) w.document.write(codeContent);
    }
  };

  const canPreview = language === 'html';

  return (
    <div className="flex flex-col h-full w-full bg-[#1a1a1a] rounded-xl overflow-hidden border border-[rgba(255,255,255,0.08)]">
      {/* Header */}
      <div className="h-10 border-b border-[rgba(255,255,255,0.06)] flex items-center px-4 shrink-0 bg-[#171717] justify-between">
        <div className="flex items-center gap-3">
          <Code2 size={14} className="text-[#b4b4b4]" />
          <span className="text-[11px] font-medium text-[#b4b4b4]">workspace.{EXT_MAP[language] || language || 'txt'}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {canPreview && (
            <div className="flex bg-[#2f2f2f] rounded-md p-0.5 mr-2">
              <button
                onClick={() => setActiveTab('code')}
                className={`px-2.5 py-1 rounded text-[11px] transition-all duration-150 ${
                  activeTab === 'code' ? 'bg-[#3b3b3b] text-[#ececec]' : 'text-[#8e8e8e] hover:text-[#ececec]'
                }`}
              >
                <Code2 size={12} className="inline mr-1" />Code
              </button>
              <button
                onClick={() => setActiveTab('preview')}
                className={`px-2.5 py-1 rounded text-[11px] transition-all duration-150 ${
                  activeTab === 'preview' ? 'bg-[#3b3b3b] text-[#ececec]' : 'text-[#8e8e8e] hover:text-[#ececec]'
                }`}
              >
                <Eye size={12} className="inline mr-1" />Preview
              </button>
            </div>
          )}
          <button onClick={handleCopy} className="flex items-center gap-1 px-2 py-1 rounded-md bg-[#2f2f2f] hover:bg-[#3b3b3b] text-xs text-[#b4b4b4] hover:text-[#ececec] transition-all duration-150 hover:scale-105 active:scale-95">
            {copied ? <Check size={12} className="text-green-400" /> : <Copy size={12} />}
            {copied ? 'Copiado' : 'Copiar'}
          </button>
          <button onClick={handleDownload} className="flex items-center gap-1 px-2 py-1 rounded-md bg-[#2f2f2f] hover:bg-[#3b3b3b] text-xs text-[#b4b4b4] hover:text-[#ececec] transition-all duration-150 hover:scale-105 active:scale-95" title="Descargar archivo">
            <Download size={12} />
            Descargar
          </button>
          {canPreview && (
            <button onClick={handleOpenInBrowser} className="flex items-center gap-1 px-2 py-1 rounded-md bg-[#2f2f2f] hover:bg-[#3b3b3b] text-xs text-[#b4b4b4] hover:text-[#ececec] transition-all duration-150 hover:scale-105 active:scale-95" title="Abrir en navegador">
              <Monitor size={12} />
              Navegador
            </button>
          )}
          {onClose && (
            <button onClick={onClose} className="p-1 rounded-md hover:bg-[#3b3b3b] text-[#8e8e8e] hover:text-[#ececec] transition-all duration-150 hover:scale-105 active:scale-95">
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-hidden relative bg-[#1e1e1e]">
        {activeTab === 'code' || !canPreview ? (
          <div className="h-full overflow-auto">
            <SyntaxHighlighter
              language={language || 'javascript'}
              style={vscDarkPlus}
              customStyle={{
                margin: 0, padding: '1rem', background: '#1e1e1e',
                fontSize: '13px', lineHeight: '1.5',
              }}
              showLineNumbers={true}
            >
              {codeContent}
            </SyntaxHighlighter>
          </div>
        ) : (
          <div className="h-full bg-white">
            <iframe
              srcDoc={codeContent}
              className="w-full h-full border-0"
              sandbox="allow-scripts allow-same-origin allow-forms"
              title="Preview"
            />
          </div>
        )}
      </div>

      {/* Prompt input bar */}
      {onRequestCode && (
        <form onSubmit={(e) => { e.preventDefault(); if (!promptInput.trim() || isRequesting) return; setIsRequesting(true); onRequestCode(`[CODE WORKSPACE]: ${promptInput}`); setPromptInput(''); setTimeout(() => setIsRequesting(false), 2000); }}
          className="h-10 border-t border-[rgba(255,255,255,0.06)] flex items-center px-3 shrink-0 bg-[#171717] gap-2">
          <input
            type="text"
            value={promptInput}
            onChange={e => setPromptInput(e.target.value)}
            placeholder="Pidele a Lunes que genere o modifique codigo..."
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
    </div>
  );
};
