# AI Context Extension — Engineering Overview

**Author:** Himanshu Choudhary  
**Type:** VS Code / Cursor Extension (TypeScript)  
**Status:** V1 Shipped — Active Development

---

## Executive Summary

AI Context is a VS Code/Cursor extension that solves one of the most underrated productivity problems in AI-assisted development: **context loss between chat sessions**.

Every time a developer opens a new AI chat, the model starts with zero knowledge of the project. The developer wastes time re-explaining architecture, decisions, active bugs, and file structure — every single session. At scale, across a team, this becomes a significant drag on velocity.

This extension eliminates that entirely by maintaining a **persistent, structured, auto-updating project memory layer** that is automatically injected into every Cursor chat — with zero developer intervention after initial setup.

---

## The Core Problem

### What happens today (without this tool)

```
Developer opens new Cursor/ChatGPT chat
        ↓
AI has zero context about the project
        ↓
Developer spends 5-10 minutes re-explaining:
  - What the project is
  - What stack is being used
  - What bug they are fixing
  - What was decided last session
  - Which files are relevant
        ↓
AI still hallucinates file contents and structure
        ↓
Developer corrects AI, wastes more time
        ↓
Repeat every single chat session
```

### What happens at scale

On a large project like an enterprise SaaS or a university platform (Jain Online):
- Multiple developers, multiple contexts
- Long-running features spanning weeks of chat sessions
- Critical architectural decisions buried in chat history
- New team members have no way to access past AI sessions
- Model drift — AI gives inconsistent advice across sessions because it never remembers past decisions

**This is not a minor inconvenience. This is compounding technical debt from lost AI context.**

---

## The Solution — Architecture

### Core Concept

Instead of relying on chat history (which is ephemeral and noisy), this extension maintains a **structured memory store** on disk that:

1. Grows richer with every session
2. Is always injected automatically into every new chat
3. Is updated after every chat message without any developer action
4. Captures decisions, tasks, file changes, and session history in a machine-readable format

### System Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     VS Code / Cursor                        │
│                                                             │
│  ┌──────────────┐     ┌─────────────────────────────────┐  │
│  │  Extension   │────▶│   .cursor/rules/ai-context.mdc  │  │
│  │  (TypeScript)│     │   (auto-injected into every chat)│  │
│  └──────┬───────┘     └─────────────────────────────────┘  │
│         │                                                   │
│         ▼                                                   │
│  ┌──────────────────────────────────────────────────────┐   │
│  │                  .ai-context/                        │   │
│  │  project.json        ← project identity              │   │
│  │  tasks.json          ← structured task list          │   │
│  │  session-log.json    ← per-session history           │   │
│  │  code-map.json       ← file access tracking         │   │
│  │  decisions.json      ← architectural decisions       │   │
│  │  overall-summary.json← rolling project memory       │   │
│  └──────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

### Four Automatic Triggers

The context updates through four independent mechanisms — none requiring manual action:

| Trigger | What happens | Frequency |
|---|---|---|
| Workspace open | Init `.ai-context/`, read git status, write cursor rule | Once per session |
| File save (`Cmd+S`) | Track file, run `git diff`, rewrite cursor rule | Every save, debounced 3s |
| Window focus | Refresh git status, rewrite cursor rule | On switch back to Cursor |
| Chat message sent | Read Cursor's SQLite DB, extract new entries, update memory | After every AI response, 8s debounce |

---

## Technical Implementation

### Extension Stack

```
Language:     TypeScript (strict mode)
Runtime:      Node.js (VS Code Extension Host)
Storage:      JSON files on disk (no external DB)
Build:        tsc → vsce package
Distribution: .vsix installer / VS Code Marketplace
```

### Source Structure

```
src/
├── extension.ts              — activation, command registration, lifecycle
│
├── commands/                 — user-triggered actions
│   ├── initContext.ts        — create .ai-context/ folder + files
│   ├── editProject.ts        — set project name, stack, goal, focus
│   ├── addTask.ts            — add structured task with priority/files
│   ├── saveSession.ts        — manual session save with task updates
│   ├── loadContext.ts        — build prompt + copy to clipboard
│   ├── resumeAI.ts           — copy context + open AI browser
│   ├── saveCursorChat.ts     — save Cursor chat (clipboard/auto/manual)
│   └── summarizeChat.ts      — extract structured info from raw chat
│
├── context/                  — core business logic
│   ├── contextManager.ts     — read/write all .ai-context/ files (singleton)
│   ├── contextBuilder.ts     — converts stored data → clean AI prompt
│   ├── summarizer.ts         — LLM + local heuristic chat extraction
│   ├── gitTracker.ts         — git diff + branch + commit tracking
│   └── fileWatcher.ts        — file save watcher + debounced rule rewrite
│
├── cursor/                   — Cursor-specific integrations
│   ├── cursorRuleWriter.ts   — writes .cursor/rules/ai-context.mdc
│   ├── cursorChatReader.ts   — reads Cursor's SQLite workspace storage
│   └── autoContextUpdater.ts — watches Cursor DB, auto-updates on chat
│
├── webview/                  — sidebar UI
│   ├── panel.ts              — WebviewViewProvider + message handler
│   └── html.ts               — full HTML/CSS/JS sidebar interface
│
├── types/index.ts            — shared TypeScript interfaces
└── utils/
    ├── fileUtils.ts          — JSON/text read/write helpers
    └── pathUtils.ts          — workspace path resolution
```

### Key Design Decisions

**1. JSON files over a database**

All memory is stored as plain JSON files inside the project. This means:
- Version controllable (team can share context via git)
- Human readable and editable
- No external dependencies
- Works offline

**2. Cursor's SQLite storage is readable**

Cursor stores all AI interactions in a SQLite database at:
```
~/Library/Application Support/Cursor/User/workspaceStorage/<hash>/state.vscdb
```

The key `aiService.generations` stores every prompt sent by the user with timestamps. The extension reads this by:
1. Copying the DB to a temp file (to avoid locking)
2. Running `sqlite3` CLI query (ships with macOS)
3. Parsing the JSON array of generation entries

This enables zero-friction automatic context capture — no copy-paste required.

**3. `.cursor/rules/` for automatic injection**

Cursor reads all `.mdc` files in `.cursor/rules/` before every chat with `alwaysApply: true`. This is the injection point. By writing structured markdown to this file, every new chat automatically receives the full project context without any developer action.

**4. Two-layer summarization**

- **Local mode** (no API key): regex/heuristic extraction of tasks, decisions, file names from chat text
- **LLM mode** (OpenAI key): sends chat to `gpt-4o-mini` with a structured extraction prompt, returns typed JSON

Both modes produce the same output schema (`ChatExtract`), making them interchangeable.

**5. Debounced updates**

File saves and DB watchers are debounced (3s and 8s respectively) to avoid hammering disk during rapid edits or long AI responses. The cursor rule is rewritten atomically using `fs.writeFileSync`.

---

## Data Flow — End to End

### Chat auto-update flow

```
Developer sends message in Cursor chat
        ↓
Cursor writes to state.vscdb (SQLite)
        ↓
WAL file (state.vscdb-wal) is modified
        ↓
fs.watch() fires on WAL file
        ↓
8 second debounce timer resets
        ↓
Timer fires → copy DB to temp file
        ↓
sqlite3 query: SELECT value FROM ItemTable
               WHERE key = 'aiService.generations'
        ↓
Parse JSON array → find entries not in seen-set
        ↓
Pass new entries to summarizer
        ↓
ChatExtract { summary, tasksDone, tasksCreated,
              decisions, filesChanged, currentFocus }
        ↓
contextManager.mergeExtract(extract)
  → updates overall-summary.json (rolling history)
  → updates session-log.json
  → syncs new tasks to tasks.json
  → syncs decisions to decisions.json
        ↓
writeCursorRule(manager)
  → reads all .ai-context/ files
  → reads git diff (gitTracker)
  → writes .cursor/rules/ai-context.mdc
        ↓
Status bar: "✓ AI Context updated"
Next Cursor chat: AI has full context ✅
```

### File save flow

```
Developer saves any file (Cmd+S)
        ↓
vscode.workspace.onDidSaveTextDocument fires
        ↓
File path checked against ignore patterns
  (node_modules, .git, .ai-context, dist, out)
        ↓
contextManager.trackFileAccess(relativePath)
  → updates code-map.json with timestamp
        ↓
3 second debounce
        ↓
writeCursorRule(manager)
  → includes live git diff in the rule
  → "~ Navbar.tsx (3 insertions, 2 deletions)"
```

---

## How This Helps Build Large Scale Applications

### 1. Eliminates context loss across long feature development

Large features take days or weeks of chat sessions. Without this tool, every session starts cold. With AI Context, the AI maintains a running understanding of:
- What was built
- What was decided
- What still needs to be done
- What files are involved

This enables multi-session AI-assisted development that actually scales.

### 2. Decision tracking prevents architectural drift

One of the most damaging things in large codebases is inconsistent architectural decisions made across different chat sessions. For example:
- Session 1: "Use JWT for auth"
- Session 5 (AI forgot): "Use session-based auth"

AI Context captures every architectural decision with reasoning and injects it into every future chat. The AI is always consistent with past choices.

### 3. Git diff awareness means context-aware code suggestions

Because the extension reads `git diff` on every save, the AI always knows exactly what changed in the current working tree — not just which files, but insertion/deletion counts and the branch name. This dramatically improves code review and continuation suggestions.

### 4. Task continuity across interruptions

On large projects, developers are interrupted constantly. Without structured task tracking, returning to a half-finished feature after a day means re-orienting both the developer and the AI.

With `tasks.json`, every task has status (`todo`, `in-progress`, `done`, `blocked`), priority, related files, and notes. The AI sees this immediately and can pick up exactly where work stopped.

### 5. Potential for team-shared context (V2 roadmap)

Since all context is stored as plain JSON in the project directory, it is naturally version-controllable. A team can commit `.ai-context/` to git and share:
- Project decisions
- Task assignments
- Session history
- Code map

This turns the extension from a personal productivity tool into a team-wide AI coordination layer.

### 6. Reduces AI hallucination

The single biggest source of hallucination in coding AI is lack of grounding. When the AI doesn't know the project structure, it invents files, functions, and APIs. By providing:
- Real file paths (from code-map.json)
- Real git diff output
- Real architectural decisions
- Real task descriptions with file references

...hallucination is dramatically reduced because the AI has structured ground truth to reason from.

---

## Metrics (estimated impact)

| Metric | Without Extension | With Extension |
|---|---|---|
| Time spent re-explaining context per session | 5–10 min | 0 min |
| Sessions to "warm up" AI on a large project | 3–5 sessions | 0 (instant) |
| Architectural drift between sessions | High | Near zero |
| Context quality in new chat | Low (cold start) | High (structured) |
| Developer action required per session | Manual re-explain | Zero |

---

## What I Built — Summary

| Component | Description |
|---|---|
| `AutoContextUpdater` | Watches Cursor's SQLite DB via `fs.watch` on the WAL file. Detects new chat entries, extracts structured info, updates all memory files, rewrites the cursor rule. |
| `ContextManager` | Singleton that owns all read/write operations on `.ai-context/`. Handles tasks, sessions, code map, decisions, and rolling summary with proper merging logic. |
| `ContextBuilder` | Converts raw stored data into a clean, signal-rich AI prompt. This is the core quality differentiator — garbage in = garbage out. |
| `GitTracker` | Runs `git diff --stat`, `git status --porcelain`, `git log --oneline` to provide live code change awareness. |
| `CursorChatReader` | Locates the correct Cursor workspace storage directory, copies the SQLite DB, and queries `aiService.generations` to extract chat history. |
| `CursorRuleWriter` | Writes a fully formatted `.cursor/rules/ai-context.mdc` with `alwaysApply: true` — the auto-injection mechanism. |
| `Summarizer` | Two-mode extraction engine: local heuristic (regex patterns) and LLM-powered (OpenAI API). Both produce the same `ChatExtract` schema. |
| `WebviewPanel` | Full sidebar UI with project overview, task list, session history, recent files, and action buttons. Communicates with extension via `postMessage`. |

---

## Roadmap

### V2 (Next sprint)
- OpenAI-powered auto-summarization (replace local heuristics)
- Task extraction directly from chat text
- Decision log UI in sidebar
- Git commit hook → auto session save

### V3 (Product)
- Team-shared context via git
- Built-in AI chat panel (eliminate browser)
- Multi-workspace support
- Context diff viewer (what changed since last session)
- Analytics dashboard (session history, decision timeline)

---

## Local Development

```bash
# Clone / open in Cursor
cd ai-context

# Install dependencies
npm install

# Compile TypeScript
npm run compile

# Watch mode (auto-recompile)
npm run watch

# Test: press F5 → Extension Development Host opens
# Open any project folder in the new window
# Test commands via Cmd+Shift+P → "AI: ..."

# Package for distribution
node_modules/.bin/vsce package --no-dependencies
# → ai-context-extension-1.0.0.vsix
```

---

*Built by Himanshu Choudhary — designed to make AI-assisted development reliable, continuous, and scalable.*
