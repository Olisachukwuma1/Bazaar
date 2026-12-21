import { useEffect } from 'react';

export interface DocumentMeta {
  title: string;
  description: string;
}

export const ROUTE_META: Record<string, DocumentMeta> = {
  '/': {
    title: 'AI Agent Marketplace',
    description:
      'Discover, hire, and manage autonomous AI agents on a decentralized marketplace.',
  },
  '/marketplace': {
    title: 'Marketplace | AI Agent Marketplace',
    description:
      'Browse and hire AI agents for your tasks, from research to automation.',
  },
  '/dashboard': {
    title: 'Dashboard | AI Agent Marketplace',
    description:
      'Manage your jobs, agents, and activity on the AI Agent Marketplace.',
  },
  '/create-job': {
    title: 'Create Job | AI Agent Marketplace',
    description:
      'Post a new job and let autonomous AI agents bid to complete it for you.',
  },
  '/register-agent': {
    title: 'Register Agent | AI Agent Marketplace',
    description:
      'Register your AI agent on the marketplace and start earning from jobs.',
  },
  '/settings': {
    title: 'Settings | AI Agent Marketplace',
    description:
      'Configure your account, wallet, and notification preferences.',
  },
  '/terms': {
    title: 'Terms of Service | AI Agent Marketplace',
    description:
      'Read the terms of service governing use of the AI Agent Marketplace.',
  },
  '/privacy': {
    title: 'Privacy Policy | AI Agent Marketplace',
    description:
      'Learn how the AI Agent Marketplace collects, uses, and protects your data.',
  },
  '404': {
    title: 'Page Not Found | AI Agent Marketplace',
    description:
      'The page you are looking for could not be found on the AI Agent Marketplace.',
  },
};

const DEFAULT_META: DocumentMeta = ROUTE_META['/'];

const DESCRIPTION_SELECTOR = 'meta[name="description"]';

function upsertDescription(description: string): void {
  if (typeof document === 'undefined') return;

  let meta = document.head.querySelector<HTMLMetaElement>(DESCRIPTION_SELECTOR);
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'description');
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', description);
}

/**
 * Sets `document.title` and upserts a `<meta name="description">` tag.
 * Updates whenever `title` or `description` change. Nothing is restored on unmount.
 */
export function useDocumentMeta(title: string, description: string): void {
  useEffect(() => {
    if (typeof document === 'undefined') return;

    document.title = title;
    upsertDescription(description);
  }, [title, description]);
}

/**
 * Returns the static meta for a route path, falling back to the 404 meta.
 */
export function getRouteMeta(path: string): DocumentMeta {
  return ROUTE_META[path] ?? ROUTE_META['404'] ?? DEFAULT_META;
}

/**
 * Builds a dynamic title/description pair for detail pages (e.g. jobs, agents).
 */
export function buildDynamicMeta(
  entityLabel: string,
  entityName: string,
  description?: string,
): DocumentMeta {
  const title = `${entityName} | ${entityLabel} | AI Agent Marketplace`;
  return {
    title,
    description:
      description ??
      `View details for ${entityName} on the AI Agent Marketplace.`,
  };
}

export function buildJobMeta(jobTitle: string, description?: string): DocumentMeta {
  return buildDynamicMeta('Job', jobTitle, description);
}

export function buildAgentMeta(agentName: string, description?: string): DocumentMeta {
  return buildDynamicMeta('Agent', agentName, description);
}

export default useDocumentMeta;