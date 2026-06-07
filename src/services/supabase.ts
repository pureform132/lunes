import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://placeholder.supabase.co';
const supabaseAnonKey = 'placeholder_key';

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export interface LunesMemory {
  id: string;
  fact: string;
  created_at: string;
}

export interface LunesTask {
  id: string;
  title: string;
  completed: boolean;
  type: string;
  created_at: number;
}
