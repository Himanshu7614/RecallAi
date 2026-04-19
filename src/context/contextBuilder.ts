import { ContextManager } from './contextManager';
import { Task, SessionEntry, Decision, OverallSummary } from '../types';
import { buildGitChangeSummary } from './gitTracker';
import { getWorkspacePath } from '../utils/pathUtils';

/**
 * contextBuilder converts raw stored data into a clean, minimal, signal-rich
 * prompt that the AI can consume without noise.
 *
 * The quality of this output is THE core product differentiator.
 */
export class ContextBuilder {
  constructor(private manager: ContextManager) {}

  /**
   * Build the full context prompt to be injected into an AI chat.
   */
  buildPrompt(): string {
    const project = this.manager.getProject();
    const activeTasks = this.manager.getActiveTasks();
    const lastSession = this.manager.getLastSession();
    const recentFiles = this.manager.getRecentFiles(8);
    const decisions = this.manager.getDecisions().slice(0, 5);
    const overallSummary = this.manager.getOverallSummary();

    const workspace = getWorkspacePath();
    const gitSummary = workspace ? buildGitChangeSummary(workspace) : '';

    const sections: string[] = [
      this.buildHeader(),
      this.buildProjectSection(project),
      this.buildOverallHistorySection(overallSummary),
      this.buildTasksSection(activeTasks),
      this.buildLastSessionSection(lastSession),
      this.buildRecentFilesSection(recentFiles),
      this.buildDecisionsSection(decisions),
      gitSummary ? this.buildGitSection(gitSummary) : '',
      this.buildInstructions(),
    ];

    return sections.filter(Boolean).join('\n\n');
  }

  /**
   * Build a short summary (used in sidebar preview, notifications, etc.)
   */
  buildShortSummary(): string {
    const project = this.manager.getProject();
    const activeTasks = this.manager.getActiveTasks();
    const lastSession = this.manager.getLastSession();

    const lines: string[] = [`Project: ${project.name}`];

    if (project.currentFocus) {
      lines.push(`Focus: ${project.currentFocus}`);
    }

    if (activeTasks.length > 0) {
      const inProgress = activeTasks.filter(t => t.status === 'in-progress');
      if (inProgress.length > 0) {
        lines.push(`In progress: ${inProgress.map(t => t.title).join(', ')}`);
      } else {
        lines.push(`${activeTasks.length} open task(s)`);
      }
    }

    if (lastSession) {
      const date = new Date(lastSession.date).toLocaleDateString();
      lines.push(`Last session: ${date} — ${lastSession.summary.slice(0, 80)}...`);
    }

    return lines.join('\n');
  }

  // ─── Private section builders ─────────────────────────────────────────────

  private buildHeader(): string {
    return [
      '╔══════════════════════════════════════════════════════╗',
      '║          AI CONTEXT — PERSISTENT PROJECT MEMORY       ║',
      '╚══════════════════════════════════════════════════════╝',
      '',
      'You are continuing work on an existing coding project.',
      'The following context was automatically generated. Use it to:',
      '  • Resume exactly where the last session left off',
      '  • Maintain consistency with past decisions',
      '  • Prioritize the correct tasks',
    ].join('\n');
  }

  private buildProjectSection(project: ReturnType<ContextManager['getProject']>): string {
    const lines = ['━━━ PROJECT ━━━'];
    lines.push(`Name:    ${project.name || 'Unnamed'}`);
    if (project.stack) lines.push(`Stack:   ${project.stack}`);
    if (project.goal) lines.push(`Goal:    ${project.goal}`);
    if (project.currentFocus) lines.push(`Focus:   ${project.currentFocus}`);
    return lines.join('\n');
  }

  private buildTasksSection(tasks: Task[]): string {
    if (tasks.length === 0) return '';

    const lines = ['━━━ ACTIVE TASKS ━━━'];

    const inProgress = tasks.filter(t => t.status === 'in-progress');
    const todo = tasks.filter(t => t.status === 'todo');
    const blocked = tasks.filter(t => t.status === 'blocked');

    if (inProgress.length > 0) {
      lines.push('🔄 In Progress:');
      inProgress.forEach(t => {
        lines.push(`  • [${t.priority.toUpperCase()}] ${t.title}`);
        if (t.files.length > 0) lines.push(`    Files: ${t.files.join(', ')}`);
        if (t.notes) lines.push(`    Note:  ${t.notes}`);
      });
    }

    if (blocked.length > 0) {
      lines.push('🚧 Blocked:');
      blocked.forEach(t => {
        lines.push(`  • ${t.title}`);
        if (t.notes) lines.push(`    Note:  ${t.notes}`);
      });
    }

    if (todo.length > 0) {
      lines.push('📋 Todo:');
      todo.slice(0, 5).forEach(t => {
        lines.push(`  • [${t.priority.toUpperCase()}] ${t.title}`);
      });
      if (todo.length > 5) {
        lines.push(`  ... and ${todo.length - 5} more`);
      }
    }

    return lines.join('\n');
  }

  private buildLastSessionSection(session: SessionEntry | null): string {
    if (!session) return '';

    const date = new Date(session.date).toLocaleString();
    const lines = [`━━━ LAST SESSION (${date}) ━━━`];
    lines.push(session.summary);

    if (session.filesChanged.length > 0) {
      lines.push(`Files touched: ${session.filesChanged.join(', ')}`);
    }
    if (session.tasksUpdated.length > 0) {
      lines.push(`Tasks updated: ${session.tasksUpdated.join(', ')}`);
    }

    return lines.join('\n');
  }

  private buildRecentFilesSection(files: string[]): string {
    if (files.length === 0) return '';

    const lines = ['━━━ RECENTLY MODIFIED FILES ━━━'];
    files.forEach(f => lines.push(`  • ${f}`));
    return lines.join('\n');
  }

  private buildOverallHistorySection(summary: OverallSummary): string {
    if (!summary.projectHistory && summary.totalSessions === 0) return '';

    const lines = [`━━━ PROJECT HISTORY (${summary.totalSessions} session(s)) ━━━`];

    if (summary.completedWork.length > 0) {
      lines.push('✅ Completed work:');
      summary.completedWork.slice(-8).forEach(w => lines.push(`  • ${w}`));
    }

    if (summary.projectHistory) {
      lines.push('📅 Session log:');
      const historyLines = summary.projectHistory.split('\n').slice(-8);
      historyLines.forEach(l => lines.push(`  ${l}`));
    }

    return lines.join('\n');
  }

  private buildDecisionsSection(decisions: Decision[]): string {
    if (decisions.length === 0) return '';

    const lines = ['━━━ KEY DECISIONS ━━━'];
    decisions.forEach(d => {
      const date = new Date(d.date).toLocaleDateString();
      lines.push(`[${date}] ${d.decision}`);
      lines.push(`  Reason: ${d.reason}`);
      if (d.files.length > 0) lines.push(`  Files:  ${d.files.join(', ')}`);
    });
    return lines.join('\n');
  }

  private buildGitSection(gitSummary: string): string {
    return ['━━━ LIVE CODE CHANGES ━━━', gitSummary].join('\n');
  }

  private buildInstructions(): string {
    return [
      '━━━ INSTRUCTIONS ━━━',
      'Continue this project based on the above context.',
      'If something is unclear, ask. Do not assume or hallucinate file contents.',
      'Always respect the decisions made. Flag conflicts if any.',
    ].join('\n');
  }
}
