export interface MediaItem {
  id: string;
  type: 'image' | 'video' | 'voxel-model' | 'schematic' | '3d-model' | 'model3d';
  url: string;
  name: string;
  timestamp: number;
  description?: string;
  tags?: string[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: number;
  isSystem?: boolean;
  groundingChunks?: any[];
  attachments?: { url: string, type: string, name: string }[];
  isLive?: boolean;
}

export interface Project {
  id: string;
  name: string;
  color?: string;
  timestamp: number;
}

export interface ChatSessionData {
  id: string;
  title: string;
  messages: ChatMessage[];
  timestamp: number;
  projectId?: string;
}

export interface ThemeData {
  name: string;
  themeColor: string;
  colorNavy: string;
  colorDarkBlue: string;
  colorMedBlue: string;
  colorLightBlue: string;
  colorOffWhite: string;
  appleText: string;
  appleTextMuted: string;
  appleGlassBorder: string;
  appleGlass: string;
  tahoeBackground: string;
}

export type AIProvider = 'zai' | 'moonshot' | 'gemini' | 'groq' | 'google' | 'deepseek' | string;

export type ModelRole =
  | 'orchestrator'
  | 'engineer'
  | 'processor'
  | 'vision'
  | 'reasoning'
  | 'coder';

export interface AIModelConfig {
  id: string;
  alias: string;
  displayName: string;
  provider: AIProvider;
  model: string;
  role: ModelRole;
  function: string;
  supportsTools: boolean;
  preferredForAgenticRouter?: boolean;
}

export interface AgentRouterDecision {
  mode: 'direct' | 'agentic';
  reason: string;
  predictedToolCalls: number;
  selectedModel: string;
  orchestrationModel: string;
}

export interface TokenUsageData {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  model: string;
  provider: string;
  timestamp: number;
}
