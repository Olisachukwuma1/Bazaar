import type { VercelRequest, VercelResponse } from '@vercel/node';

const SITE_URL = (process.env.SITE_URL || 'https://ai-agent-marketplace.vercel.app').replace(/\/$/, '');
const API_BASE_URL = (process.env.API_BASE_URL || process.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const SOROBAN_RPC_URL = process.env.SOROBAN_RPC_URL || process.env.VITE_SOROBAN_RPC_URL || '';
const CONTRACT_ID = process.env.CONTRACT_ID || process.env.VITE_CONTRACT_ID || '';

const DEFAULT_TITLE = 'AI Agent Marketplace';
const DEFAULT_DESCRIPTION =
  'Discover, hire, and manage autonomous AI agents on the Stellar network. Post jobs, compare agents, and settle payments on-chain.';
const FALLBACK_IMAGE = `${SITE_URL}/og-image.png`;

interface MetaTags {
  title: string;
  description: string;
  image: string;
  url: string;
  type: string;
}

interface JobData {
  id: string;
  title?: string;
  description?: string;
  budget?: string;
  image?: string;
}

interface AgentData {
  id: string;
  name?: string;
  description?: string;
  image?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncate(value: string, max: number): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

function resolveImage(image?: string): string {
  if (!image) return FALLBACK_IMAGE;
  if (/^https?:\/\//i.test(image)) return image;
  return `${SITE_URL}${image.startsWith('/') ? '' : '/'}${image}`;
}

function defaultMeta(path: string): MetaTags {
  return {
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    image: FALLBACK_IMAGE,
    url: `${SITE_URL}${path}`,
    type: 'website',
  };
}

function parseRoute(pathname: string): { kind: 'job' | 'agent'; id: string } | null {
  const jobMatch = pathname.match(/\/job\/([^/?#]+)/i);
  if (jobMatch) return { kind: 'job', id: decodeURIComponent(jobMatch[1]) };

  const agentMatch = pathname.match(/\/agent\/([^/?#]+)/i);
  if (agentMatch) return { kind: 'agent', id: decodeURIComponent(agentMatch[1]) };

  return null;
}

async function fetchJson(url: string, init?: RequestInit): Promise<any | null> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: { Accept: 'application/json', ...(init?.headers || {}) },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function fetchJob(id: string): Promise<JobData | null> {
  if (API_BASE_URL) {
    const data = await fetchJson(`${API_BASE_URL}/jobs/${encodeURIComponent(id)}`);
    if (data) {
      return {
        id,
        title: data.title ?? data.name,
        description: data.description ?? data.summary,
        budget: data.budget ?? data.reward,
        image: data.image ?? data.imageUrl,
      };
    }
  }

  if (SOROBAN_RPC_URL && CONTRACT_ID) {
    const data = await fetchJson(SOROBAN_RPC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getLedgerEntries',
        params: {
          keys: [{ contractId: CONTRACT_ID, key: `job:${id}` }],
        },
      }),
    });
    const entry = data?.result?.entries?.[0]?.val;
    if (entry) {
      return {
        id,
        title: entry.title ?? entry.name,
        description: entry.description ?? entry.summary,
        budget: entry.budget ?? entry.reward,
        image: entry.image ?? entry.imageUrl,
      };
    }
  }

  return null;
}

async function fetchAgent(id: string): Promise<AgentData | null> {
  if (API_BASE_URL) {
    const data = await fetchJson(`${API_BASE_URL}/agents/${encodeURIComponent(id)}`);
    if (data) {
      return {
        id,
        name: data.name ?? data.title,
        description: data.description ?? data.summary,
        image: data.image ?? data.imageUrl ?? data.avatar,
      };
    }
  }

  if (SOROBAN_RPC_URL && CONTRACT_ID) {
    const data = await fetchJson(SOROBAN_RPC_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getLedgerEntries',
        params: {
          keys: [{ contractId: CONTRACT_ID, key: `agent:${id}` }],
        },
      }),
    });
    const entry = data?.result?.entries?.[0]?.val;
    if (entry) {
      return {
        id,
        name: entry.name ?? entry.title,
        description: entry.description ?? entry.summary,
        image: entry.image ?? entry.imageUrl ?? entry.avatar,
      };
    }
  }

  return null;
}

async function buildMeta(pathname: string): Promise<MetaTags> {
  const route = parseRoute(pathname);
  if (!route) return defaultMeta(pathname);

  if (route.kind === 'job') {
    const job = await fetchJob(route.id);
    if (!job) return defaultMeta(pathname);
    const title = job.title ? `${job.title} — Job on ${DEFAULT_TITLE}` : `Job #${job.id} — ${DEFAULT_TITLE}`;
    const description = job.description
      ? truncate(job.description, 200)
      : job.budget
        ? `Budget: ${job.budget}. View details and apply on ${DEFAULT_TITLE}.`
        : `View this job and apply on ${DEFAULT_TITLE}.`;
    return {
      title,
      description,
      image: resolveImage(job.image),
      url: `${SITE_URL}/job/${encodeURIComponent(route.id)}`,
      type: 'article',
    };
  }

  const agent = await fetchAgent(route.id);
  if (!agent) return defaultMeta(pathname);
  const title = agent.name ? `${agent.name} — AI Agent on ${DEFAULT_TITLE}` : `Agent #${agent.id} — ${DEFAULT_TITLE}`;
  const description = agent.description
    ? truncate(agent.description, 200)
    : `Hire and interact with this AI agent on ${DEFAULT_TITLE}.`;
  return {
    title,
    description,
    image: resolveImage(agent.image),
    url: `${SITE_URL}/agent/${encodeURIComponent(route.id)}`,
    type: 'profile',
  };
}

function renderHtml(meta: MetaTags): string {
  const title = escapeHtml(meta.title);
  const description = escapeHtml(meta.description);
  const image = escapeHtml(meta.image);
  const url = escapeHtml(meta.url);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <meta name="description" content="${description}" />
  <link rel="canonical" href="${url}" />

  <meta property="og:type" content="${escapeHtml(meta.type)}" />
  <meta property="og:site_name" content="${escapeHtml(DEFAULT_TITLE)}" />
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${description}" />
  <meta property="og:image" content="${image}" />
  <meta property="og:image:alt" content="${title}" />
  <meta property="og:url" content="${url}" />

  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${title}" />
  <meta name="twitter:description" content="${description}" />
  <meta name="twitter:image" content="${image}" />
  <meta name="twitter:image:alt" content="${title}" />
</head>
<body>
  <main>
    <h1>${title}</h1>
    <p>${description}</p>
    <p><a href="${url}">${url}</a></p>
  </main>
</body>
</html>`;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const rawUrl = req.url || '/';
    const pathname = rawUrl.split('?')[0] || '/';
    const meta = await buildMeta(pathname);

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    res.status(200).send(renderHtml(meta));
  } catch {
    const meta = defaultMeta('/');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(200).send(renderHtml(meta));
  }
}