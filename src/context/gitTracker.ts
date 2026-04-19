import { execSync } from 'child_process';
import * as path from 'path';

export interface GitChange {
  file: string;
  status: 'modified' | 'added' | 'deleted' | 'renamed';
  diff: string; // short summary of what changed
}

export interface GitStatus {
  branch: string;
  changes: GitChange[];
  stagedFiles: string[];
  unstagedFiles: string[];
  recentCommits: string[];
}

function run(cmd: string, cwd: string): string {
  try {
    return execSync(cmd, { cwd, timeout: 5000, encoding: 'utf-8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  } catch {
    return '';
  }
}

export function isGitRepo(workspacePath: string): boolean {
  const result = run('git rev-parse --is-inside-work-tree', workspacePath);
  return result === 'true';
}

export function getGitStatus(workspacePath: string): GitStatus | null {
  if (!isGitRepo(workspacePath)) return null;

  const branch = run('git branch --show-current', workspacePath) || 'unknown';

  // Files changed since last commit (staged + unstaged)
  const statusRaw = run('git status --porcelain', workspacePath);
  const stagedFiles: string[] = [];
  const unstagedFiles: string[] = [];
  const changes: GitChange[] = [];

  if (statusRaw) {
    for (const line of statusRaw.split('\n')) {
      if (!line.trim()) continue;
      const staged = line[0];
      const unstaged = line[1];
      const filePart = line.slice(3).trim();
      const file = filePart.includes(' -> ') ? filePart.split(' -> ')[1] : filePart;

      if (staged !== ' ' && staged !== '?') stagedFiles.push(file);
      if (unstaged !== ' ' && unstaged !== '?') unstagedFiles.push(file);

      const statusChar = staged !== ' ' && staged !== '?' ? staged : unstaged;
      const statusMap: Record<string, GitChange['status']> = {
        M: 'modified', A: 'added', D: 'deleted', R: 'renamed',
      };
      const status = statusMap[statusChar] ?? 'modified';

      changes.push({ file, status, diff: '' });
    }
  }

  // Short diff stat (what actually changed)
  const diffStat = run('git diff --stat HEAD', workspacePath);
  const diffLines = diffStat.split('\n').slice(0, -1); // remove summary line

  // Annotate changes with diff info
  for (const change of changes) {
    const diffLine = diffLines.find(l => l.includes(change.file));
    if (diffLine) change.diff = diffLine.trim();
  }

  // Recent commits (last 5)
  const logRaw = run('git log --oneline -5', workspacePath);
  const recentCommits = logRaw ? logRaw.split('\n').filter(Boolean) : [];

  return { branch, changes, stagedFiles, unstagedFiles, recentCommits };
}

/**
 * Returns a short human-readable summary of what changed in the repo right now.
 * This goes directly into the cursor rule so the AI always sees live changes.
 */
export function buildGitChangeSummary(workspacePath: string): string {
  const status = getGitStatus(workspacePath);
  if (!status) return '';

  const lines: string[] = [];

  lines.push(`Branch: ${status.branch}`);

  if (status.changes.length > 0) {
    lines.push(`Uncommitted changes (${status.changes.length} files):`);
    status.changes.slice(0, 8).forEach(c => {
      const icon = c.status === 'added' ? '+' : c.status === 'deleted' ? '-' : '~';
      lines.push(`  ${icon} ${c.file}${c.diff ? `  (${c.diff})` : ''}`);
    });
    if (status.changes.length > 8) {
      lines.push(`  ...and ${status.changes.length - 8} more`);
    }
  } else {
    lines.push('No uncommitted changes');
  }

  if (status.recentCommits.length > 0) {
    lines.push(`Recent commits:`);
    status.recentCommits.forEach(c => lines.push(`  • ${c}`));
  }

  return lines.join('\n');
}
