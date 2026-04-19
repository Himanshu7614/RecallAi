import * as fs from 'fs';
import * as path from 'path';
import { ContextManager } from '../context/contextManager';
import { ContextBuilder } from '../context/contextBuilder';
import { ensureDir } from '../utils/fileUtils';
import { getWorkspacePath } from '../utils/pathUtils';
import { buildGitChangeSummary } from '../context/gitTracker';

/**
 * Writes the current AI context into .cursor/rules/ai-context.mdc
 * Cursor reads ALL files in .cursor/rules/ automatically before every chat.
 * This means zero copy-paste — the AI already knows your project state.
 */
export function writeCursorRule(manager: ContextManager): void {
  const workspace = getWorkspacePath();
  if (!workspace) return;

  const rulesDir = path.join(workspace, '.cursor', 'rules');
  const ruleFile = path.join(rulesDir, 'ai-context.mdc');

  ensureDir(rulesDir);

  const builder = new ContextBuilder(manager);
  const project = manager.getProject();
  const activeTasks = manager.getActiveTasks();
  const lastSession = manager.getLastSession();
  const recentFiles = manager.getRecentFiles(6);
  const decisions = manager.getDecisions().slice(0, 3);

  const lines: string[] = [
    '---',
    'description: AI Context — persistent project memory (auto-generated, do not edit manually)',
    'alwaysApply: true',
    '---',
    '',
    '# Project Memory',
    '',
    `**Project:** ${project.name}`,
  ];

  if (project.stack) lines.push(`**Stack:** ${project.stack}`);
  if (project.goal) lines.push(`**Goal:** ${project.goal}`);
  if (project.currentFocus) lines.push(`**Current focus:** ${project.currentFocus}`);

  if (activeTasks.length > 0) {
    lines.push('', '## Active Tasks', '');
    const inProgress = activeTasks.filter(t => t.status === 'in-progress');
    const todo = activeTasks.filter(t => t.status === 'todo');
    const blocked = activeTasks.filter(t => t.status === 'blocked');

    inProgress.forEach(t => {
      lines.push(`- 🔄 **[${t.priority.toUpperCase()}] ${t.title}**`);
      if (t.files.length > 0) lines.push(`  - Files: \`${t.files.join('`, `')}\``);
      if (t.notes) lines.push(`  - Note: ${t.notes}`);
    });

    blocked.forEach(t => {
      lines.push(`- 🚧 **${t.title}** (blocked)`);
      if (t.notes) lines.push(`  - ${t.notes}`);
    });

    todo.slice(0, 4).forEach(t => {
      lines.push(`- 📋 [${t.priority.toUpperCase()}] ${t.title}`);
    });
    if (todo.length > 4) {
      lines.push(`- _...and ${todo.length - 4} more todo tasks_`);
    }
  }

  if (lastSession) {
    const date = new Date(lastSession.date).toLocaleDateString();
    lines.push('', `## Last Session (${date})`, '');
    lines.push(lastSession.summary);
    if (lastSession.filesChanged.length > 0) {
      lines.push(`- Files touched: \`${lastSession.filesChanged.join('`, `')}\``);
    }
  }

  if (recentFiles.length > 0) {
    lines.push('', '## Recently Modified Files', '');
    recentFiles.forEach(f => lines.push(`- \`${f}\``));
  }

  if (decisions.length > 0) {
    lines.push('', '## Key Decisions', '');
    decisions.forEach(d => {
      lines.push(`- **${d.decision}**${d.reason ? ` — ${d.reason}` : ''}`);
    });
  }

  const overallSummary = manager.getOverallSummary();

  if (overallSummary.totalSessions > 0) {
    lines.push('', `## Project History (${overallSummary.totalSessions} sessions)`, '');

    if (overallSummary.completedWork.length > 0) {
      lines.push('**Completed work:**');
      overallSummary.completedWork.slice(-6).forEach(w => lines.push(`- ${w}`));
    }

    if (overallSummary.projectHistory) {
      lines.push('', '**Session log:**');
      const historyLines = overallSummary.projectHistory.split('\n').slice(-6);
      historyLines.forEach(l => lines.push(`- ${l}`));
    }
  }

  // Live git status — updated automatically on every file save
  const gitSummary = buildGitChangeSummary(workspace);
  if (gitSummary) {
    lines.push('', '## Live Code Changes (auto-updated on save)', '');
    gitSummary.split('\n').forEach(l => lines.push(l));
  }

  lines.push(
    '',
    '## Instructions',
    '',
    '- You are continuing this project. Do not restart from scratch.',
    '- Do not hallucinate file contents — ask if you need to see a file.',
    '- Respect past decisions listed above.',
    '- If the current focus is set, prioritize it.',
    `- _Context last updated: ${new Date().toLocaleString()}_`,
    ''
  );

  fs.writeFileSync(ruleFile, lines.join('\n'), 'utf-8');
}

/**
 * Returns the path of the Cursor rule file if it exists.
 */
export function getCursorRulePath(): string | undefined {
  const workspace = getWorkspacePath();
  if (!workspace) return undefined;
  const p = path.join(workspace, '.cursor', 'rules', 'ai-context.mdc');
  return fs.existsSync(p) ? p : undefined;
}
