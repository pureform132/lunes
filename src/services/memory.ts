import { supabase } from './supabase';

export interface Task {
  id: string;
  title: string;
  completed: boolean;
  type: 'task' | 'habit';
  createdAt: number;
}

export async function getMemory(): Promise<string[]> {
  try {
    const { data, error } = await supabase
      .from('lunes_memory')
      .select('fact')
      .order('created_at', { ascending: true });
      
    if (error) throw error;
    return data ? data.map(row => row.fact) : [];
  } catch (e) {
    console.warn("Error reading memory from Supabase", e);
    return [];
  }
}

export async function addMemory(fact: string): Promise<void> {
  try {
    const { error } = await supabase
      .from('lunes_memory')
      .insert([{ fact }]);
      
    if (error && error.code !== '23505') { // Ignore unique violation
      throw error;
    }
  } catch (e) {
    console.error("Error saving memory to Supabase", e);
  }
}

export async function removeMemory(fact: string): Promise<void> {
  try {
    const { error } = await supabase
      .from('lunes_memory')
      .delete()
      .eq('fact', fact);
      
    if (error) throw error;
  } catch (e) {
    console.error("Error removing memory from Supabase", e);
  }
}

export async function getTasks(): Promise<Task[]> {
  try {
    const { data, error } = await supabase
      .from('lunes_tasks')
      .select('*')
      .order('created_at', { ascending: true });
      
    if (error) throw error;
    return data ? data.map(row => ({
      id: row.id,
      title: row.title,
      completed: row.completed,
      type: row.type as 'task' | 'habit',
      createdAt: Number(row.created_at)
    })) : [];
  } catch (e) {
    console.warn("Error reading tasks from Supabase", e);
    return [];
  }
}

export async function saveTasks(tasks: Task[]): Promise<void> {
  try {
    // Supabase doesn't have a simple "replace all" for an array, 
    // so we'll upsert the tasks.
    const tasksToUpsert = tasks.map(t => ({
      id: t.id,
      title: t.title,
      completed: t.completed,
      type: t.type,
      created_at: t.createdAt
    }));
    
    if (tasksToUpsert.length > 0) {
      const { error } = await supabase
        .from('lunes_tasks')
        .upsert(tasksToUpsert);
      if (error) throw error;
    }
    
    // Also delete tasks that are no longer in the list
    const currentTasks = await getTasks();
    const newIds = tasks.map(t => t.id);
    const idsToDelete = currentTasks.filter(t => !newIds.includes(t.id)).map(t => t.id);
    
    if (idsToDelete.length > 0) {
      const { error } = await supabase
        .from('lunes_tasks')
        .delete()
        .in('id', idsToDelete);
      if (error) throw error;
    }
  } catch (e) {
    console.error("Error saving tasks to Supabase", e);
  }
}
