export type TaskStatus = 'todo' | 'in-progress' | 'done' | 'blocked';
export type TaskPriority = 'high' | 'medium' | 'low';

export interface Task {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  files: string[];
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface SessionEntry {
  date: string;
  summary: string;
  filesChanged: string[];
  tasksUpdated: string[];
}

export interface ProjectInfo {
  name: string;
  stack: string;
  goal: string;
  currentFocus: string;
  owner: string;
  lastUpdated: string;
}

export interface CodeMapEntry {
  path: string;
  summary: string;
  lastModified: string;
}

export interface Decision {
  date: string;
  decision: string;
  reason: string;
  files: string[];
}

export interface AIContextData {
  project: ProjectInfo;
  tasks: Task[];
  sessions: SessionEntry[];
  codeMap: Record<string, CodeMapEntry>;
  decisions: Decision[];
  recentFiles: string[];
}

export interface ContextSummary {
  project: ProjectInfo;
  activeTasks: Task[];
  lastSession: SessionEntry | null;
  recentFiles: string[];
  keyDecisions: Decision[];
}

/** Structured extraction from a raw chat transcript */
export interface ChatExtract {
  summary: string;           // 2-3 sentence what-happened
  tasksDone: string[];       // tasks completed in this chat
  tasksCreated: string[];    // new tasks discovered
  decisions: string[];       // architectural/code decisions made
  filesChanged: string[];    // files mentioned/modified
  currentFocus: string;      // what to pick up next
  rawLength: number;         // char count of original chat
  extractedAt: string;
}

/** Rolling overall project history — grows across all sessions */
export interface OverallSummary {
  lastUpdated: string;
  totalSessions: number;
  projectHistory: string;       // rolling narrative of the full project
  allDecisions: Decision[];     // every decision ever made
  completedWork: string[];      // list of things fully done
  chatExtracts: ChatExtract[];  // per-chat structured extracts (last 20)
}
