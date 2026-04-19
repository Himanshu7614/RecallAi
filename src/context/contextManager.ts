import * as path from 'path';
import { Task, SessionEntry, ProjectInfo, CodeMapEntry, Decision, AIContextData, OverallSummary, ChatExtract } from '../types';
import { readJSON, writeJSON, ensureDir, fileExists, generateId, formatDate } from '../utils/fileUtils';
import { getContextDir, FILES } from '../utils/pathUtils';

const DEFAULT_PROJECT: ProjectInfo = {
  name: 'My Project',
  stack: '',
  goal: '',
  currentFocus: '',
  owner: '',
  lastUpdated: formatDate(),
};

export class ContextManager {
  private contextDir: string;

  constructor(contextDir: string) {
    this.contextDir = contextDir;
  }

  private file(name: string): string {
    return path.join(this.contextDir, name);
  }

  // ─── Lifecycle ────────────────────────────────────────────────────────────

  initialize(): void {
    ensureDir(this.contextDir);

    if (!fileExists(this.file(FILES.PROJECT))) {
      writeJSON(this.file(FILES.PROJECT), DEFAULT_PROJECT);
    }
    if (!fileExists(this.file(FILES.TASKS))) {
      writeJSON(this.file(FILES.TASKS), []);
    }
    if (!fileExists(this.file(FILES.SESSION_LOG))) {
      writeJSON(this.file(FILES.SESSION_LOG), []);
    }
    if (!fileExists(this.file(FILES.CODE_MAP))) {
      writeJSON(this.file(FILES.CODE_MAP), {});
    }
    if (!fileExists(this.file(FILES.DECISIONS))) {
      writeJSON(this.file(FILES.DECISIONS), []);
    }
  }

  isInitialized(): boolean {
    return fileExists(this.contextDir) && fileExists(this.file(FILES.PROJECT));
  }

  // ─── Project ──────────────────────────────────────────────────────────────

  getProject(): ProjectInfo {
    return readJSON<ProjectInfo>(this.file(FILES.PROJECT), DEFAULT_PROJECT);
  }

  saveProject(project: Partial<ProjectInfo>): void {
    const current = this.getProject();
    writeJSON(this.file(FILES.PROJECT), {
      ...current,
      ...project,
      lastUpdated: formatDate(),
    });
  }

  // ─── Tasks ────────────────────────────────────────────────────────────────

  getTasks(): Task[] {
    return readJSON<Task[]>(this.file(FILES.TASKS), []);
  }

  addTask(task: Omit<Task, 'id' | 'createdAt' | 'updatedAt'>): Task {
    const tasks = this.getTasks();
    const newTask: Task = {
      ...task,
      id: generateId(),
      createdAt: formatDate(),
      updatedAt: formatDate(),
    };
    tasks.push(newTask);
    writeJSON(this.file(FILES.TASKS), tasks);
    return newTask;
  }

  updateTask(id: string, updates: Partial<Task>): boolean {
    const tasks = this.getTasks();
    const idx = tasks.findIndex(t => t.id === id);
    if (idx === -1) return false;
    tasks[idx] = { ...tasks[idx], ...updates, updatedAt: formatDate() };
    writeJSON(this.file(FILES.TASKS), tasks);
    return true;
  }

  deleteTask(id: string): boolean {
    const tasks = this.getTasks();
    const filtered = tasks.filter(t => t.id !== id);
    if (filtered.length === tasks.length) return false;
    writeJSON(this.file(FILES.TASKS), filtered);
    return true;
  }

  getActiveTasks(): Task[] {
    return this.getTasks().filter(t => t.status !== 'done');
  }

  // ─── Sessions ─────────────────────────────────────────────────────────────

  getSessions(): SessionEntry[] {
    return readJSON<SessionEntry[]>(this.file(FILES.SESSION_LOG), []);
  }

  addSession(entry: Omit<SessionEntry, 'date'>): SessionEntry {
    const sessions = this.getSessions();
    const newEntry: SessionEntry = { ...entry, date: formatDate() };
    sessions.unshift(newEntry);
    writeJSON(this.file(FILES.SESSION_LOG), sessions.slice(0, 50));
    return newEntry;
  }

  getLastSession(): SessionEntry | null {
    const sessions = this.getSessions();
    return sessions.length > 0 ? sessions[0] : null;
  }

  // ─── Code Map ─────────────────────────────────────────────────────────────

  getCodeMap(): Record<string, CodeMapEntry> {
    return readJSON<Record<string, CodeMapEntry>>(this.file(FILES.CODE_MAP), {});
  }

  updateCodeMapEntry(relativePath: string, summary: string): void {
    const map = this.getCodeMap();
    map[relativePath] = {
      path: relativePath,
      summary,
      lastModified: formatDate(),
    };
    writeJSON(this.file(FILES.CODE_MAP), map);
  }

  trackFileAccess(relativePath: string): void {
    const map = this.getCodeMap();
    if (!map[relativePath]) {
      map[relativePath] = {
        path: relativePath,
        summary: '',
        lastModified: formatDate(),
      };
    } else {
      map[relativePath].lastModified = formatDate();
    }
    writeJSON(this.file(FILES.CODE_MAP), map);
  }

  getRecentFiles(limit = 10): string[] {
    const map = this.getCodeMap();
    return Object.values(map)
      .sort((a, b) => new Date(b.lastModified).getTime() - new Date(a.lastModified).getTime())
      .slice(0, limit)
      .map(e => e.path);
  }

  // ─── Decisions ────────────────────────────────────────────────────────────

  getDecisions(): Decision[] {
    return readJSON<Decision[]>(this.file(FILES.DECISIONS), []);
  }

  addDecision(decision: Omit<Decision, 'date'>): Decision {
    const decisions = this.getDecisions();
    const newDecision: Decision = { ...decision, date: formatDate() };
    decisions.unshift(newDecision);
    writeJSON(this.file(FILES.DECISIONS), decisions.slice(0, 30));
    return newDecision;
  }

  // ─── Overall summary (rolling project history) ───────────────────────────

  getOverallSummary(): OverallSummary {
    return readJSON<OverallSummary>(this.file(FILES.OVERALL_SUMMARY), {
      lastUpdated: formatDate(),
      totalSessions: 0,
      projectHistory: '',
      allDecisions: [],
      completedWork: [],
      chatExtracts: [],
    });
  }

  /**
   * Merges a new ChatExtract into the rolling overall summary.
   * Updates: project history narrative, decisions, completed work, extract log.
   */
  mergeExtract(extract: ChatExtract): void {
    const current = this.getOverallSummary();

    // Append to the rolling history narrative
    const date = new Date(extract.extractedAt).toLocaleDateString();
    const historyEntry = `[${date}] ${extract.summary}`;
    const history = current.projectHistory
      ? `${current.projectHistory}\n${historyEntry}`
      : historyEntry;

    // Merge decisions (avoid exact duplicates)
    const existingDecisionTexts = new Set(current.allDecisions.map(d => d.decision));
    const newDecisions = extract.decisions
      .filter(d => !existingDecisionTexts.has(d))
      .map(d => ({
        date: extract.extractedAt,
        decision: d,
        reason: '',
        files: extract.filesChanged,
      }));

    // Add completed work
    const completedWork = [
      ...current.completedWork,
      ...extract.tasksDone,
    ].slice(-50); // keep last 50

    // Store extract (keep last 20)
    const chatExtracts = [extract, ...current.chatExtracts].slice(0, 20);

    const updated: OverallSummary = {
      lastUpdated: formatDate(),
      totalSessions: current.totalSessions + 1,
      projectHistory: history,
      allDecisions: [...current.allDecisions, ...newDecisions].slice(0, 50),
      completedWork,
      chatExtracts,
    };

    writeJSON(this.file(FILES.OVERALL_SUMMARY), updated);

    // Also persist decisions to the main decisions file for contextBuilder
    for (const d of newDecisions) {
      this.addDecision({ decision: d.decision, reason: d.reason, files: d.files });
    }
  }

  // ─── Full export ──────────────────────────────────────────────────────────

  getAll(): AIContextData {
    return {
      project: this.getProject(),
      tasks: this.getTasks(),
      sessions: this.getSessions(),
      codeMap: this.getCodeMap(),
      decisions: this.getDecisions(),
      recentFiles: this.getRecentFiles(),
    };
  }
}

// Singleton factory ─ one manager per workspace
let _instance: ContextManager | undefined;

export function getContextManager(): ContextManager | undefined {
  if (_instance) return _instance;
  const dir = getContextDir();
  if (!dir) return undefined;
  _instance = new ContextManager(dir);
  return _instance;
}

export function resetContextManager(): void {
  _instance = undefined;
}
