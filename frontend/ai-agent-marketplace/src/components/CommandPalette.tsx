import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';

export interface CommandPaletteProps {
  /** Whether the palette is open. */
  open?: boolean;
  /** Called when the palette requests to be closed. */
  onClose?: () => void;
  /** Optional custom route list. */
  routes?: CommandItem[];
}

export interface CommandItem {
  id: string;
  label: string;
  description?: string;
  path: string;
  group: 'Routes' | 'Jobs' | 'Agents';
  keywords?: string;
}

interface JobLike {
  id?: string | number;
  title?: string;
  name?: string;
  description?: string;
  status?: string;
}

interface AgentLike {
  id?: string | number;
  name?: string;
  title?: string;
  description?: string;
  role?: string;
}

const STATIC_ROUTES: CommandItem[] = [
  {
    id: 'route-dashboard',
    label: 'Dashboard',
    description: 'Overview of activity and metrics',
    path: '/',
    group: 'Routes',
    keywords: 'home overview metrics',
  },
  {
    id: 'route-jobs',
    label: 'Jobs',
    description: 'Browse all jobs',
    path: '/jobs',
    group: 'Routes',
    keywords: 'tasks work listings',
  },
  {
    id: 'route-agents',
    label: 'Agents',
    description: 'Browse all agents',
    path: '/agents',
    group: 'Routes',
    keywords: 'bots assistants workers',
  },
  {
    id: 'route-create-job',
    label: 'Create Job',
    description: 'Post a new job',
    path: '/jobs/new',
    group: 'Routes',
    keywords: 'new post publish',
  },
  {
    id: 'route-create-agent',
    label: 'Create Agent',
    description: 'Register a new agent',
    path: '/agents/new',
    group: 'Routes',
    keywords: 'new register add',
  },
  {
    id: 'route-settings',
    label: 'Settings',
    description: 'Account and application settings',
    path: '/settings',
    group: 'Routes',
    keywords: 'preferences config account',
  },
];

/**
 * Simple subsequence-based fuzzy matcher.
 * Returns a score (higher is better) or null when there is no match.
 */
export function fuzzyScore(query: string, text: string): number | null {
  const q = query.trim().toLowerCase();
  const t = text.toLowerCase();
  if (!q) return 0;
  if (t.includes(q)) {
    // Prefer prefix matches, then earlier matches.
    return 1000 - t.indexOf(q) + q.length * 10;
  }

  let qi = 0;
  let score = 0;
  let lastMatch = -1;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      score += 1;
      if (lastMatch === ti - 1) score += 5; // consecutive bonus
      if (ti === 0) score += 10; // start-of-word bonus
      lastMatch = ti;
      qi++;
    }
  }
  return qi === q.length ? score : null;
}

function itemScore(query: string, item: CommandItem): number | null {
  const labelScore = fuzzyScore(query, item.label);
  const descScore = item.description ? fuzzyScore(query, item.description) : null;
  const keywordScore = item.keywords ? fuzzyScore(query, item.keywords) : null;
  const pathScore = fuzzyScore(query, item.path);

  const scores = [labelScore, descScore, keywordScore, pathScore].filter(
    (s): s is number => s !== null,
  );
  if (scores.length === 0) return null;

  // Weight label matches highest.
  const weighted = [
    labelScore !== null ? labelScore * 3 : 0,
    descScore !== null ? descScore * 1.5 : 0,
    keywordScore !== null ? keywordScore * 1.2 : 0,
    pathScore !== null ? pathScore : 0,
  ];
  return Math.max(...weighted, ...scores);
}

function normalizeJobs(data: unknown): CommandItem[] {
  if (!Array.isArray(data)) return [];
  return (data as JobLike[])
    .filter((j) => j && (j.id !== undefined || j.title || j.name))
    .map((j, idx) => {
      const id = j.id !== undefined ? String(j.id) : `job-${idx}`;
      const label = j.title || j.name || `Job ${id}`;
      return {
        id: `job-${id}`,
        label,
        description: j.description || j.status,
        path: `/jobs/${id}`,
        group: 'Jobs' as const,
        keywords: `${j.status ?? ''} job`,
      };
    });
}

function normalizeAgents(data: unknown): CommandItem[] {
  if (!Array.isArray(data)) return [];
  return (data as AgentLike[])
    .filter((a) => a && (a.id !== undefined || a.name || a.title))
    .map((a, idx) => {
      const id = a.id !== undefined ? String(a.id) : `agent-${idx}`;
      const label = a.name || a.title || `Agent ${id}`;
      return {
        id: `agent-${id}`,
        label,
        description: a.description || a.role,
        path: `/agents/${id}`,
        group: 'Agents' as const,
        keywords: `${a.role ?? ''} agent`,
      };
    });
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open: controlledOpen,
  onClose,
  routes = STATIC_ROUTES,
}) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const previouslyFocused = useRef<Element | null>(null);

  const setOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) setInternalOpen(next);
      if (!next) onClose?.();
    },
    [isControlled, onClose],
  );

  // Global Ctrl/Cmd+K listener.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(!open);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, setOpen]);

  // Focus management when opening/closing.
  useEffect(() => {
    if (open) {
      previouslyFocused.current = document.activeElement;
      setQuery('');
      setActiveIndex(0);
      // Focus input on next tick so the dialog is mounted.
      const id = window.setTimeout(() => inputRef.current?.focus(), 0);
      return () => window.clearTimeout(id);
    }
    if (previouslyFocused.current instanceof HTMLElement) {
      previouslyFocused.current.focus();
    }
    return undefined;
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const jobs = normalizeJobs(queryClient.getQueryData(['jobs']));
    const agents = normalizeAgents(queryClient.getQueryData(['agents']));
    return [...routes, ...jobs, ...agents];
  }, [queryClient, routes, open]);

  const filtered = useMemo<CommandItem[]>(() => {
    if (!query.trim()) return items;
    const scored = items
      .map((item) => ({ item, score: itemScore(query, item) }))
      .filter((entry): entry is { item: CommandItem; score: number } => entry.score !== null)
      .sort((a, b) => b.score - a.score);
    return scored.map((entry) => entry.item);
  }, [items, query]);

  // Keep active index in range when results change.
  useEffect(() => {
    setActiveIndex((idx) => {
      if (filtered.length === 0) return 0;
      return Math.min(idx, filtered.length - 1);
    });
  }, [filtered]);

  const selectItem = useCallback(
    (item: CommandItem) => {
      setOpen(false);
      navigate(item.path);
    },
    [navigate, setOpen],
  );

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      switch (event.key) {
        case 'Escape':
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          break;
        case 'ArrowDown':
          event.preventDefault();
          setActiveIndex((idx) =>
            filtered.length === 0 ? 0 : (idx + 1) % filtered.length,
          );
          break;
        case 'ArrowUp':
          event.preventDefault();
          setActiveIndex((idx) =>
            filtered.length === 0
              ? 0
              : (idx - 1 + filtered.length) % filtered.length,
          );
          break;
        case 'Home':
          event.preventDefault();
          setActiveIndex(0);
          break;
        case 'End':
          event.preventDefault();
          setActiveIndex(Math.max(0, filtered.length - 1));
          break;
        case 'Enter': {
          event.preventDefault();
          const item = filtered[activeIndex];
          if (item) selectItem(item);
          break;
        }
        case 'Tab': {
          // Simple focus trap: keep focus inside the dialog.
          const focusables = dialogRef.current?.querySelectorAll<HTMLElement>(
            'input, button, [href], [tabindex]:not([tabindex="-1"])',
          );
          if (!focusables || focusables.length === 0) {
            event.preventDefault();
            break;
          }
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
          break;
        }
        default:
          break;
      }
    },
    [activeIndex, filtered, selectItem, setOpen],
  );

  if (!open) return null;

  const activeId =
    filtered.length > 0 ? `command-palette-item-${activeIndex}` : undefined;

  return (
    <div
      className="command-palette-overlay"
      data-testid="command-palette-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0, 0, 0, 0.5)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '10vh',
        zIndex: 1000,
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        aria-describedby="command-palette-description"
        data-testid="command-palette"
        onKeyDown={handleKeyDown}
        style={{
          width: '100%',
          maxWidth: 560,
          background: '#fff',
          borderRadius: 8,
          boxShadow: '0 10px 40px rgba(0, 0, 0, 0.25)',
          overflow: 'hidden',
        }}
      >
        <p id="command-palette-description" style={{ display: 'none' }}>
          Search routes, jobs and agents. Use arrow keys to navigate and Enter to
          select. Press Escape to close.
        </p>
        <div style={{ padding: 12, borderBottom: '1px solid #e5e7eb' }}>
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-listbox"
            aria-activedescendant={activeId}
            aria-label="Search commands"
            placeholder="Search routes, jobs, agents…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            data-testid="command-palette-input"
            style={{
              width: '100%',
              border: 'none',
              outline: 'none',
              fontSize: 16,
              padding: '8px 4px',
            }}
          />
        </div>
        <ul
          id="command-palette-listbox"
          role="listbox"
          aria-label="Commands"
          data-testid="command-palette-list"
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            maxHeight: '50vh',
            overflowY: 'auto',
          }}
        >
          {filtered.length === 0 ? (
            <li
              role="presentation"
              data-testid="command-palette-empty"
              style={{ padding: 16, color: '#6b7280', textAlign: 'center' }}
            >
              No results found
            </li>
          ) : (
            filtered.map((item, index) => {
              const isActive = index === activeIndex;
              return (
                <li
                  key={item.id}
                  id={`command-palette-item-${index}`}
                  role="option"
                  aria-selected={isActive}
                  data-testid={`command-palette-item-${index}`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectItem(item);
                  }}
                  style={{
                    padding: '10px 16px',
                    cursor: 'pointer',
                    background: isActive ? '#eef2ff' : 'transparent',
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                >
                  <span style={{ fontWeight: 500 }}>{item.label}</span>
                  <span style={{ fontSize: 12, color: '#6b7280' }}>
                    {item.group}
                    {item.description ? ` · ${item.description}` : ''}
                  </span>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </div>
  );
};

export default CommandPalette;