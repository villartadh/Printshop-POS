import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  FileCode2,
  ListFilter,
  Lock,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Table2,
  Unlock,
} from 'lucide-react';
import { apiRequest, getMemoryToken, resolveApiUrl } from '../../services/apiClient.ts';
import type {
  ApiDocsResponse,
  ApiEndpointDoc,
  ApiFieldDoc,
  ApiJsonSchema,
  HttpMethod,
} from '../../shared/apiDocsTypes.ts';
import { Button, Input } from '../../components/ui/Primitives.tsx';
import { ErrorState, LoadingState } from '../../components/ui/Overlays.tsx';

interface ApiDocsPageProps {
  standalone?: boolean;
  onBackToApp?: () => void;
}

const METHOD_FILTERS: Array<{ id: 'ALL' | 'GET' | 'POST' | 'WRITE' | 'DELETE'; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'GET', label: 'GET' },
  { id: 'POST', label: 'POST' },
  { id: 'WRITE', label: 'PUT/PATCH' },
  { id: 'DELETE', label: 'DELETE' },
];

const METHOD_STYLE: Record<HttpMethod, string> = {
  GET: 'bg-[#16A34A]/12 text-[#16A34A] border-[#16A34A]/30',
  POST: 'bg-[#2563EB]/12 text-[#2563EB] border-[#2563EB]/30',
  PUT: 'bg-[#D97706]/12 text-[#D97706] border-[#D97706]/30',
  PATCH: 'bg-[#D97706]/12 text-[#D97706] border-[#D97706]/30',
  DELETE: 'bg-[#DC2626]/12 text-[#DC2626] border-[#DC2626]/30',
};

function formatJson(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value ?? '');
  }
}

function deriveJsonSchema(requestBody?: ApiEndpointDoc['requestBody']): ApiJsonSchema | null {
  if (!requestBody) return null;
  if (requestBody.jsonSchema) return requestBody.jsonSchema;

  const required: string[] = [];
  const properties: ApiJsonSchema['properties'] = {};
  const exampleObj =
    requestBody.example &&
    typeof requestBody.example === 'object' &&
    !Array.isArray(requestBody.example)
      ? (requestBody.example as Record<string, unknown>)
      : undefined;

  for (const field of requestBody.fields) {
    if (field.required) required.push(field.name);
    const lower = field.type.toLowerCase();
    const schemaType =
      lower.includes('[]') || lower.startsWith('array')
        ? 'array'
        : lower.includes('number')
          ? 'number'
          : lower.includes('boolean')
            ? 'boolean'
            : lower.includes('string') || lower.includes('role') || lower.includes('method')
              ? 'string'
              : lower === 'unknown'
                ? 'any'
                : 'object';
    properties[field.name] = {
      type: schemaType,
      ...(field.description ? { description: field.description } : {}),
      ...(exampleObj && field.name in exampleObj ? { example: exampleObj[field.name] } : {}),
    };
  }

  return {
    type: 'object',
    required,
    properties,
  };
}

function buildCurlSnippet(ep: ApiEndpointDoc, resolvedPath: string, bodyText: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:3000';
  const lines: string[] = [`curl -X ${ep.method} "${origin}${resolvedPath}" \\`];
  if (ep.authRequired) {
    lines.push('  -H "Authorization: Bearer <SESSION_TOKEN>" \\');
  }
  if (ep.requestBody) {
    lines.push('  -H "Content-Type: application/json" \\');
    const compact = bodyText.trim() || formatJson(ep.requestBody.example);
    lines.push(`  -d '${compact.replace(/'/g, "'\\''")}'`);
  } else {
    const last = lines[lines.length - 1];
    lines[lines.length - 1] = last.replace(/\s*\\$/, '');
  }
  return lines.join('\n');
}

function buildFetchSnippet(ep: ApiEndpointDoc, resolvedPath: string, bodyText: string): string {
  const headers: Record<string, string> = {};
  if (ep.authRequired) headers.Authorization = 'Bearer <SESSION_TOKEN>';
  if (ep.requestBody) headers['Content-Type'] = 'application/json';

  const initLines: string[] = [`  method: '${ep.method}'`];
  if (Object.keys(headers).length > 0) {
    initLines.push(`  headers: ${JSON.stringify(headers, null, 4).replace(/\n/g, '\n  ')}`);
  }
  if (ep.requestBody) {
    const bodyStr = bodyText.trim() || formatJson(ep.requestBody.example);
    initLines.push(`  body: JSON.stringify(${bodyStr.replace(/\n/g, '\n  ')})`);
  }

  return `const response = await fetch('${resolvedPath}', {\n${initLines.join(',\n')}\n});\nconst data = await response.json();`;
}

const FieldTable: React.FC<{ title: string; fields: ApiFieldDoc[] }> = ({ title, fields }) => {
  if (fields.length === 0) return null;
  return (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold text-[var(--pos-text-muted)] tracking-wide">
        {title}
      </h4>
      <div className="border border-[var(--pos-border)] rounded-lg overflow-x-auto bg-[var(--pos-surface)]">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--pos-border)] bg-[var(--pos-bg)]/60 text-[var(--pos-text-muted)]">
              <th className="py-2 px-3 font-semibold">Field</th>
              <th className="py-2 px-3 font-semibold">Type</th>
              <th className="py-2 px-3 font-semibold">Rule</th>
              <th className="py-2 px-3 font-semibold">Description</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--pos-border)]">
            {fields.map((f) => (
              <tr key={f.name} className="hover:bg-[var(--pos-bg)]/40">
                <td className="py-2 px-3 font-mono-num font-semibold text-[var(--pos-text)] whitespace-nowrap">
                  {f.name}
                </td>
                <td className="py-2 px-3 font-mono-num text-[var(--pos-primary)] whitespace-nowrap">
                  {f.type}
                </td>
                <td className="py-2 px-3 whitespace-nowrap">
                  <span
                    className={
                      f.required
                        ? 'text-[#DC2626] font-semibold'
                        : 'text-[var(--pos-text-muted)]'
                    }
                  >
                    {f.required ? 'Required' : 'Optional'}
                  </span>
                </td>
                <td className="py-2 px-3 text-[var(--pos-text-muted)] leading-relaxed">
                  {f.description}
                  {f.example ? (
                    <span className="ml-1.5 font-mono-num text-[11px] text-[var(--pos-text)]">
                      (e.g. {f.example})
                    </span>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const ApiDocsPage: React.FC<ApiDocsPageProps> = ({ standalone = false, onBackToApp }) => {
  const [docs, setDocs] = useState<ApiDocsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [methodFilter, setMethodFilter] = useState<'ALL' | 'GET' | 'POST' | 'WRITE' | 'DELETE'>('ALL');
  const [groupFilter, setGroupFilter] = useState<string>('ALL');
  const [authFilter, setAuthFilter] = useState<'ALL' | 'PUBLIC' | 'PROTECTED'>('ALL');
  const [selectedId, setSelectedId] = useState<string>('');

  const [activeRespIndex, setActiveRespIndex] = useState(0);
  const [snippetTab, setSnippetTab] = useState<'curl' | 'fetch'>('curl');
  const [bodyPreviewTab, setBodyPreviewTab] = useState<'example' | 'schema'>('example');
  const [viewMode, setViewMode] = useState<'all' | 'table' | 'explorer'>('all');
  const [expandedSchemaIds, setExpandedSchemaIds] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(true);
  const inspectorRef = useRef<HTMLElement | null>(null);

  // Live endpoint tester state
  const [paramValues, setParamValues] = useState<Record<string, string>>({});
  const [requestBodyDraft, setRequestBodyDraft] = useState('');
  const [tryLoading, setTryLoading] = useState(false);
  const [tryResult, setTryResult] = useState<{
    status: number;
    durationMs: number;
    body: string;
  } | null>(null);

  const loadDocs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<ApiDocsResponse>('/api/docs');
      setDocs(data);
      if (data.endpoints.length > 0) {
        setSelectedId((prev) =>
          prev && data.endpoints.some((e) => e.id === prev) ? prev : data.endpoints[0].id,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load API specification.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDocs();
  }, [loadDocs]);

  const filteredEndpoints = useMemo(() => {
    if (!docs) return [];
    const q = searchQuery.trim().toLowerCase();
    return docs.endpoints.filter((ep) => {
      if (methodFilter === 'GET' && ep.method !== 'GET') return false;
      if (methodFilter === 'POST' && ep.method !== 'POST') return false;
      if (methodFilter === 'WRITE' && ep.method !== 'PUT' && ep.method !== 'PATCH') return false;
      if (methodFilter === 'DELETE' && ep.method !== 'DELETE') return false;
      if (groupFilter !== 'ALL' && ep.group !== groupFilter) return false;
      if (authFilter === 'PUBLIC' && ep.authRequired) return false;
      if (authFilter === 'PROTECTED' && !ep.authRequired) return false;
      if (!q) return true;
      return (
        ep.fullPath.toLowerCase().includes(q) ||
        ep.summary.toLowerCase().includes(q) ||
        ep.description.toLowerCase().includes(q) ||
        ep.group.toLowerCase().includes(q) ||
        ep.method.toLowerCase().includes(q) ||
        Boolean(ep.requestBody?.fields.some((f) => f.name.toLowerCase().includes(q)))
      );
    });
  }, [docs, searchQuery, methodFilter, groupFilter, authFilter]);

  const activeEndpoint = useMemo<ApiEndpointDoc | null>(() => {
    if (filteredEndpoints.length === 0) return docs?.endpoints[0] || null;
    return (
      filteredEndpoints.find((ep) => ep.id === selectedId) || filteredEndpoints[0]
    );
  }, [filteredEndpoints, selectedId, docs]);

  // Reset tester state when changing selected endpoint
  useEffect(() => {
    if (!activeEndpoint) return;
    setActiveRespIndex(0);
    setTryResult(null);
    const defaults: Record<string, string> = {};
    for (const p of activeEndpoint.pathParams || []) {
      defaults[p.name] = p.example || `${p.name}_01`;
    }
    setParamValues(defaults);
    setRequestBodyDraft(
      activeEndpoint.requestBody ? formatJson(activeEndpoint.requestBody.example) : '',
    );
  }, [activeEndpoint]);

  const groupedEndpoints = useMemo(() => {
    const map = new Map<string, ApiEndpointDoc[]>();
    for (const ep of filteredEndpoints) {
      const list = map.get(ep.group) || [];
      list.push(ep);
      map.set(ep.group, list);
    }
    return Array.from(map.entries());
  }, [filteredEndpoints]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 1500);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  const handleDownloadOpenApi = async () => {
    try {
      const spec = await apiRequest<Record<string, unknown>>('/api/docs?format=openapi');
      const blob = new Blob([JSON.stringify(spec, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'printshop-pos-openapi.json';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch {
      // Ignored if download fails
    }
  };

  const resolvedPath = useMemo(() => {
    if (!activeEndpoint) return '';
    return activeEndpoint.fullPath.replace(/:([a-zA-Z0-9_]+)/g, (_m, key: string) =>
      encodeURIComponent(paramValues[key] || key),
    );
  }, [activeEndpoint, paramValues]);

  const handleRunEndpointTest = async () => {
    if (!activeEndpoint) return;
    setTryLoading(true);
    const startedAt = performance.now();
    try {
      const headers: Record<string, string> = {};
      const token = getMemoryToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const init: RequestInit = { method: activeEndpoint.method, headers };
      if (activeEndpoint.requestBody && activeEndpoint.method !== 'GET') {
        headers['Content-Type'] = 'application/json';
        init.body = requestBodyDraft;
      }
      const res = await fetch(resolveApiUrl(resolvedPath), init);
      const text = await res.text();
      let formatted = text;
      try {
        formatted = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        // Leave non-JSON body as-is
      }
      setTryResult({
        status: res.status,
        durationMs: Math.round(performance.now() - startedAt),
        body: formatted,
      });
    } catch (err) {
      setTryResult({
        status: 0,
        durationMs: Math.round(performance.now() - startedAt),
        body: err instanceof Error ? err.message : 'Network request failed.',
      });
    } finally {
      setTryLoading(false);
    }
  };

  if (loading && !docs) {
    return (
      <div className={standalone ? 'min-h-dvh p-6 max-w-6xl mx-auto bg-[var(--pos-bg)]' : ''}>
        <LoadingState rows={8} />
      </div>
    );
  }

  if (error && !docs) {
    return (
      <div className={standalone ? 'min-h-dvh p-6 max-w-4xl mx-auto bg-[var(--pos-bg)]' : ''}>
        <ErrorState message={error} onRetry={() => void loadDocs()} />
      </div>
    );
  }

  if (!docs) return null;

  const activeResponse =
    activeEndpoint?.responses[activeRespIndex] || activeEndpoint?.responses[0];
  const hasToken = Boolean(getMemoryToken());

  return (
    <div
      className={
        standalone
          ? 'min-h-dvh bg-[var(--pos-bg)] text-[var(--pos-text)]'
          : 'space-y-4'
      }
    >
      <div className={standalone ? 'max-w-[1400px] mx-auto px-4 sm:px-6 py-5 space-y-4' : 'space-y-4'}>
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--pos-border)]">
          <div className="flex items-center gap-3 min-w-0">
            {standalone && onBackToApp && (
              <Button variant="secondary" size="sm" onClick={onBackToApp}>
                <ArrowLeft className="w-4 h-4" />
                <span>Back to App</span>
              </Button>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2.5">
                <Code2 className="w-5 h-5 text-[var(--pos-primary)] shrink-0" />
                <h1 className="text-lg sm:text-xl font-bold text-[var(--pos-text)] truncate">
                  {docs.title} Reference
                </h1>
              </div>
              <p className="text-xs text-[var(--pos-text-muted)] mt-0.5 font-mono-num">
                Auto-generated from {docs.sourceEntry} · {docs.totalEndpoints} live endpoints · Base path {docs.basePath}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowOnboarding((prev) => !prev)}
            >
              {showOnboarding ? 'Hide Quick Start' : 'Show Quick Start'}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void handleDownloadOpenApi()}>
              <Download className="w-4 h-4" />
              <span>OpenAPI JSON</span>
            </Button>
            <Button variant="ghost" size="sm" onClick={() => void loadDocs()} aria-label="Refresh API Docs">
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
          </div>
        </div>

        {/* Developer Onboarding Quick-Start Strip */}
        {showOnboarding && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-0 border border-[var(--pos-border)] rounded-lg bg-[var(--pos-surface)] divide-y md:divide-y-0 md:divide-x divide-[var(--pos-border)]">
            <div className="p-4 space-y-1">
              <div className="text-xs font-semibold text-[var(--pos-text)]">
                01. Live Discovery & Spec
              </div>
              <p className="text-xs text-[var(--pos-text-muted)] leading-relaxed">
                Endpoints are introspected directly from <code className="font-mono-num text-[var(--pos-text)]">src/server/routes.ts</code>. Query <code className="font-mono-num text-[var(--pos-text)]">GET /api/docs</code> anytime or export OpenAPI 3.0.3 JSON.
              </p>
            </div>
            <div className="p-4 space-y-1">
              <div className="text-xs font-semibold text-[var(--pos-text)]">
                02. Bearer Authentication
              </div>
              <p className="text-xs text-[var(--pos-text-muted)] leading-relaxed">
                Sign in via <code className="font-mono-num text-[var(--pos-text)]">POST /api/auth/login</code> or <code className="font-mono-num text-[var(--pos-text)]">/pin-login</code> and attach <code className="font-mono-num text-[var(--pos-text)]">Authorization: Bearer &lt;token&gt;</code> on protected endpoints.
              </p>
            </div>
            <div className="p-4 space-y-1">
              <div className="text-xs font-semibold text-[var(--pos-text)]">
                03. Idempotent POS Writes
              </div>
              <p className="text-xs text-[var(--pos-text-muted)] leading-relaxed">
                Sales and offline sync batches use <code className="font-mono-num text-[var(--pos-text)]">clientMutationId</code> so retries never double-deduct stock or create duplicate receipts.
              </p>
            </div>
          </div>
        )}

        {/* Filter & Search Toolbar */}
        <div className="flex flex-wrap items-center gap-2.5 bg-[var(--pos-surface)] border border-[var(--pos-border)] rounded-lg p-3">
          <div className="flex-1 min-w-[220px]">
            <Input
              leftIcon={<Search className="w-4 h-4" />}
              placeholder="Search endpoints, paths, groups, or payload fields (e.g. /services, clientMutationId)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <div
            role="group"
            aria-label="Filter by HTTP method"
            className="flex items-center gap-1 p-1 rounded-lg bg-[var(--pos-bg)] border border-[var(--pos-border)]"
          >
            {METHOD_FILTERS.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMethodFilter(m.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  methodFilter === m.id
                    ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                    : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by endpoint group"
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className="h-9 px-2.5 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-surface)] text-xs text-[var(--pos-text)]"
          >
            <option value="ALL">All Groups ({docs.totalEndpoints})</option>
            {docs.groups.map((grp) => (
              <option key={grp} value={grp}>
                {grp}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by authentication requirement"
            value={authFilter}
            onChange={(e) => setAuthFilter(e.target.value as 'ALL' | 'PUBLIC' | 'PROTECTED')}
            className="h-9 px-2.5 rounded-lg border border-[var(--pos-border)] bg-[var(--pos-surface)] text-xs text-[var(--pos-text)]"
          >
            <option value="ALL">All Access Levels</option>
            <option value="PUBLIC">Public (No Token)</option>
            <option value="PROTECTED">Protected (Bearer Auth)</option>
          </select>

          <div
            role="group"
            aria-label="Documentation layout view"
            className="flex items-center gap-1 p-1 rounded-lg bg-[var(--pos-bg)] border border-[var(--pos-border)]"
          >
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                viewMode === 'all'
                  ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                  : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
              }`}
            >
              <ListFilter className="w-3.5 h-3.5" />
              <span>Combined</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                viewMode === 'table'
                  ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                  : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" />
              <span>Routes Table</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('explorer')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                viewMode === 'explorer'
                  ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                  : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
              }`}
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>Explorer</span>
            </button>
          </div>
        </div>

        {/* Main Split Workspace: Endpoint Explorer + Endpoint Inspector */}
        {viewMode !== 'table' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Rail: Grouped Endpoint List */}
          <aside
            aria-label="Endpoint directory"
            className="lg:col-span-4 xl:col-span-4 border border-[var(--pos-border)] rounded-lg bg-[var(--pos-surface)] overflow-hidden"
          >
            <div className="px-3.5 py-2.5 border-b border-[var(--pos-border)] flex items-center justify-between text-xs">
              <span className="font-semibold text-[var(--pos-text)]">Endpoints</span>
              <span className="font-mono-num text-[var(--pos-text-muted)]">
                {filteredEndpoints.length} shown
              </span>
            </div>

            <div className="max-h-[68vh] overflow-y-auto divide-y divide-[var(--pos-border)]">
              {groupedEndpoints.length === 0 ? (
                <div className="p-6 text-center text-xs text-[var(--pos-text-muted)]">
                  No endpoints matched your current filters.
                </div>
              ) : (
                groupedEndpoints.map(([groupName, groupEndpoints]) => (
                  <div key={groupName} className="py-2">
                    <div className="px-3.5 py-1.5 text-[11px] font-semibold text-[var(--pos-text-muted)] tracking-wide flex items-center justify-between">
                      <span>{groupName}</span>
                      <span className="font-mono-num">{groupEndpoints.length}</span>
                    </div>
                    <div className="space-y-0.5 px-1.5">
                      {groupEndpoints.map((ep) => {
                        const selected = activeEndpoint?.id === ep.id;
                        return (
                          <button
                            key={ep.id}
                            type="button"
                            onClick={() => setSelectedId(ep.id)}
                            className={`w-full text-left px-2.5 py-2 rounded-md transition-colors cursor-pointer flex items-start gap-2.5 ${
                              selected
                                ? 'bg-[var(--pos-primary)]/10 text-[var(--pos-text)]'
                                : 'hover:bg-[var(--pos-bg)]/70 text-[var(--pos-text)]'
                            }`}
                          >
                            <span
                              className={`font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 mt-0.5 w-14 text-center ${METHOD_STYLE[ep.method]}`}
                            >
                              {ep.method}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="font-mono-num text-xs font-semibold truncate">
                                {ep.fullPath}
                              </div>
                              <div className="text-[11px] text-[var(--pos-text-muted)] truncate mt-0.5">
                                {ep.summary}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>

          {/* Right Panel: Selected Endpoint Payload & Live Tester */}
          <section
            ref={inspectorRef}
            className="lg:col-span-8 xl:col-span-8 border border-[var(--pos-border)] rounded-lg bg-[var(--pos-surface)] overflow-hidden"
          >
            {!activeEndpoint ? (
              <div className="p-8 text-center text-sm text-[var(--pos-text-muted)]">
                Select an endpoint on the left to inspect its request and response payloads.
              </div>
            ) : (
              <div className="divide-y divide-[var(--pos-border)]">
                {/* Endpoint Header */}
                <div className="p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`font-mono-num text-xs font-bold px-2 py-1 rounded border shrink-0 ${METHOD_STYLE[activeEndpoint.method]}`}
                      >
                        {activeEndpoint.method}
                      </span>
                      <code className="font-mono-num text-sm sm:text-base font-bold text-[var(--pos-text)] break-all">
                        {activeEndpoint.fullPath}
                      </code>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void copyText('path', activeEndpoint.fullPath)}
                    >
                      {copiedKey === 'path' ? (
                        <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedKey === 'path' ? 'Copied Path' : 'Copy Path'}</span>
                    </Button>
                  </div>

                  <div>
                    <h2 className="text-base font-bold text-[var(--pos-text)]">
                      {activeEndpoint.summary}
                    </h2>
                    <p className="text-xs text-[var(--pos-text-muted)] leading-relaxed mt-1">
                      {activeEndpoint.description}
                    </p>
                  </div>

                  {/* Clean unboxed metadata row */}
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--pos-text-muted)]">
                    <span className="inline-flex items-center gap-1 font-medium text-[var(--pos-text)]">
                      {activeEndpoint.authRequired ? (
                        <Lock className="w-3.5 h-3.5 text-[#D97706]" />
                      ) : (
                        <Unlock className="w-3.5 h-3.5 text-[#16A34A]" />
                      )}
                      {activeEndpoint.authRequired ? 'Bearer Token Required' : 'Public Endpoint'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {activeEndpoint.roles.length > 0
                        ? `Roles: ${activeEndpoint.roles.join(', ')}`
                        : activeEndpoint.authRequired
                          ? 'Roles: Any authenticated staff'
                          : 'Roles: None'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">
                      {activeEndpoint.sourceFile}
                      {activeEndpoint.sourceLine ? `:${activeEndpoint.sourceLine}` : ''}
                    </span>
                  </div>
                </div>

                {/* Request Specification */}
                <div className="p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[var(--pos-text)]">Request Payload</h3>
                    {activeEndpoint.requestBody && (
                      <span className="font-mono-num text-[11px] text-[var(--pos-text-muted)]">
                        {activeEndpoint.requestBody.contentType}
                      </span>
                    )}
                  </div>

                  <FieldTable
                    title="Path Parameters"
                    fields={activeEndpoint.pathParams || []}
                  />
                  <FieldTable
                    title="Query Parameters"
                    fields={activeEndpoint.queryParams || []}
                  />

                  {activeEndpoint.requestBody ? (
                    <div className="space-y-3">
                      <FieldTable
                        title="JSON Body Schema"
                        fields={activeEndpoint.requestBody.fields}
                      />
                      <div className="border border-[var(--pos-border)] rounded-lg overflow-hidden">
                        <div className="px-3 py-2 bg-[var(--pos-bg)]/60 border-b border-[var(--pos-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-1 p-0.5 rounded-md bg-[var(--pos-surface)] border border-[var(--pos-border)]">
                            <button
                              type="button"
                              onClick={() => setBodyPreviewTab('example')}
                              className={`px-2 py-0.5 rounded text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                                bodyPreviewTab === 'example'
                                  ? 'bg-[var(--pos-bg)] text-[var(--pos-text)]'
                                  : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
                              }`}
                            >
                              Expected Request Example
                            </button>
                            <button
                              type="button"
                              onClick={() => setBodyPreviewTab('schema')}
                              className={`px-2 py-0.5 rounded text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                                bodyPreviewTab === 'schema'
                                  ? 'bg-[var(--pos-bg)] text-[var(--pos-text)]'
                                  : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
                              }`}
                            >
                              JSON Schema Object
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              void copyText(
                                'req-json',
                                formatJson(
                                  bodyPreviewTab === 'schema'
                                    ? deriveJsonSchema(activeEndpoint.requestBody)
                                    : activeEndpoint.requestBody?.example,
                                ),
                              )
                            }
                            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--pos-primary)] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {copiedKey === 'req-json' ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {copiedKey === 'req-json'
                                ? 'Copied'
                                : bodyPreviewTab === 'schema'
                                  ? 'Copy Schema'
                                  : 'Copy JSON'}
                            </span>
                          </button>
                        </div>
                        <pre className="p-3.5 text-xs font-mono-num text-[var(--pos-text)] bg-[var(--pos-bg)]/30 overflow-x-auto leading-relaxed">
                          {formatJson(
                            bodyPreviewTab === 'schema'
                              ? deriveJsonSchema(activeEndpoint.requestBody)
                              : activeEndpoint.requestBody.example,
                          )}
                        </pre>
                      </div>
                    </div>
                  ) : (
                    !activeEndpoint.pathParams?.length &&
                    !activeEndpoint.queryParams?.length && (
                      <p className="text-xs text-[var(--pos-text-muted)]">
                        No request body or URL parameters required.
                        {activeEndpoint.authRequired
                          ? ' Send Authorization: Bearer <token> header.'
                          : ''}
                      </p>
                    )
                  )}
                </div>

                {/* Expected Response Payloads */}
                <div className="p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[var(--pos-text)]">
                      Expected Response Payloads
                    </h3>
                    <div
                      role="tablist"
                      aria-label="Response status codes"
                      className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[var(--pos-bg)] border border-[var(--pos-border)]"
                    >
                      {activeEndpoint.responses.map((resp, idx) => (
                        <button
                          key={`${resp.status}-${idx}`}
                          type="button"
                          role="tab"
                          aria-selected={activeRespIndex === idx}
                          onClick={() => setActiveRespIndex(idx)}
                          className={`px-2.5 py-1 rounded-md text-xs font-mono-num font-semibold cursor-pointer transition-colors ${
                            activeRespIndex === idx
                              ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                              : 'text-[var(--pos-text-muted)] hover:text-[var(--pos-text)]'
                          }`}
                        >
                          {resp.status} {resp.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {activeResponse && (
                    <div className="space-y-3">
                      <p className="text-xs text-[var(--pos-text-muted)]">
                        {activeResponse.description}
                      </p>

                      {activeResponse.fields && activeResponse.fields.length > 0 && (
                        <FieldTable
                          title={`Response Fields (${activeResponse.status})`}
                          fields={activeResponse.fields}
                        />
                      )}

                      <div className="border border-[var(--pos-border)] rounded-lg overflow-hidden">
                        <div className="px-3 py-2 bg-[var(--pos-bg)]/60 border-b border-[var(--pos-border)] flex items-center justify-between text-xs">
                          <span className="font-semibold text-[var(--pos-text)] font-mono-num">
                            HTTP {activeResponse.status} · application/json
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void copyText('resp-json', formatJson(activeResponse.example))
                            }
                            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--pos-primary)] hover:underline cursor-pointer"
                          >
                            {copiedKey === 'resp-json' ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copiedKey === 'resp-json' ? 'Copied' : 'Copy JSON'}</span>
                          </button>
                        </div>
                        <pre className="p-3.5 text-xs font-mono-num text-[var(--pos-text)] bg-[var(--pos-bg)]/30 overflow-x-auto leading-relaxed">
                          {formatJson(activeResponse.example)}
                        </pre>
                      </div>
                    </div>
                  )}
                </div>

                {/* Code Snippet & Interactive Test Runner */}
                <div className="p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[var(--pos-text)]">
                      Developer Snippet & Live Request Runner
                    </h3>
                    <div className="flex items-center gap-1 p-1 rounded-lg bg-[var(--pos-bg)] border border-[var(--pos-border)]">
                      <button
                        type="button"
                        onClick={() => setSnippetTab('curl')}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                          snippetTab === 'curl'
                            ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                            : 'text-[var(--pos-text-muted)]'
                        }`}
                      >
                        cURL
                      </button>
                      <button
                        type="button"
                        onClick={() => setSnippetTab('fetch')}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                          snippetTab === 'fetch'
                            ? 'bg-[var(--pos-surface)] text-[var(--pos-text)] shadow-xs'
                            : 'text-[var(--pos-text-muted)]'
                        }`}
                      >
                        TypeScript fetch
                      </button>
                    </div>
                  </div>

                  {/* Path parameter inputs when trying an endpoint */}
                  {activeEndpoint.pathParams && activeEndpoint.pathParams.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {activeEndpoint.pathParams.map((p) => (
                        <Input
                          key={p.name}
                          label={`Path param :${p.name}`}
                          value={paramValues[p.name] || ''}
                          onChange={(e) =>
                            setParamValues((prev) => ({ ...prev, [p.name]: e.target.value }))
                          }
                        />
                      ))}
                    </div>
                  )}

                  {activeEndpoint.requestBody && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="api-docs-try-body"
                        className="block text-xs font-medium text-[var(--pos-text-muted)]"
                      >
                        Request Body (editable for live test)
                      </label>
                      <textarea
                        id="api-docs-try-body"
                        rows={5}
                        value={requestBodyDraft}
                        onChange={(e) => setRequestBodyDraft(e.target.value)}
                        className="w-full rounded-lg border border-[var(--pos-border)] bg-[var(--pos-bg)]/40 p-3 text-xs font-mono-num text-[var(--pos-text)] focus:outline-none focus:ring-2 focus:ring-[var(--pos-primary)]/40"
                      />
                    </div>
                  )}

                  <div className="border border-[var(--pos-border)] rounded-lg overflow-hidden">
                    <div className="px-3 py-2 bg-[var(--pos-bg)]/60 border-b border-[var(--pos-border)] flex items-center justify-between text-xs">
                      <span className="font-mono-num text-[var(--pos-text-muted)]">
                        {snippetTab === 'curl' ? 'Shell / cURL' : 'TypeScript / Browser'}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void copyText(
                            'snippet',
                            snippetTab === 'curl'
                              ? buildCurlSnippet(activeEndpoint, resolvedPath, requestBodyDraft)
                              : buildFetchSnippet(activeEndpoint, resolvedPath, requestBodyDraft),
                          )
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-[var(--pos-primary)] hover:underline cursor-pointer"
                      >
                        {copiedKey === 'snippet' ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedKey === 'snippet' ? 'Copied' : 'Copy Snippet'}</span>
                      </button>
                    </div>
                    <pre className="p-3.5 text-xs font-mono-num text-[var(--pos-text)] bg-[var(--pos-bg)]/30 overflow-x-auto leading-relaxed">
                      {snippetTab === 'curl'
                        ? buildCurlSnippet(activeEndpoint, resolvedPath, requestBodyDraft)
                        : buildFetchSnippet(activeEndpoint, resolvedPath, requestBodyDraft)}
                    </pre>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <span className="text-xs text-[var(--pos-text-muted)]">
                      {activeEndpoint.authRequired && !hasToken
                        ? 'Tip: Sign in to the POS terminal to attach an active Bearer token automatically.'
                        : hasToken
                          ? 'Active terminal session token will be attached automatically.'
                          : 'Public endpoint ready to invoke.'}
                    </span>
                    <Button
                      size="sm"
                      loading={tryLoading}
                      onClick={() => void handleRunEndpointTest()}
                    >
                      <Play className="w-3.5 h-3.5" />
                      <span>Send Request ({activeEndpoint.method})</span>
                    </Button>
                  </div>

                  {tryResult && (
                    <div className="border border-[var(--pos-border)] rounded-lg overflow-hidden">
                      <div className="px-3 py-2 bg-[var(--pos-bg)]/60 border-b border-[var(--pos-border)] flex items-center justify-between text-xs font-mono-num">
                        <span
                          className={
                            tryResult.status >= 200 && tryResult.status < 300
                              ? 'text-[#16A34A] font-bold'
                              : 'text-[#DC2626] font-bold'
                          }
                        >
                          Response Status: {tryResult.status || 'Network Error'}
                        </span>
                        <span className="text-[var(--pos-text-muted)]">
                          {tryResult.durationMs} ms
                        </span>
                      </div>
                      <pre className="p-3.5 text-xs font-mono-num text-[var(--pos-text)] bg-[var(--pos-bg)]/30 max-h-72 overflow-auto leading-relaxed">
                        {tryResult.body}
                      </pre>
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
        )}

        {/* Parsed Route Directory & Expected JSON Body Schemas */}
        {viewMode !== 'explorer' && (
          <section
            aria-label="Available API routes parsed from src/server/routes.ts"
            className="border border-[var(--pos-border)] rounded-lg bg-[var(--pos-surface)] overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-[var(--pos-border)] flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-[var(--pos-text)]">
                  Available API Routes & Expected JSON Body Schemas
                </h2>
                <p className="text-xs text-[var(--pos-text-muted)] font-mono-num mt-0.5">
                  Parsed from {docs.sourceEntry}
                  {docs.parsedFiles && docs.parsedFiles.length > 0
                    ? ` (${docs.parsedFiles.length} route module files)`
                    : ''}
                  {' · '}
                  {filteredEndpoints.length} matching routes
                </p>
              </div>
              <span className="text-xs text-[var(--pos-text-muted)] font-mono-num">
                Method · Path · JSON Body Schema
              </span>
            </div>

            {filteredEndpoints.length === 0 ? (
              <div className="p-6 text-center text-xs text-[var(--pos-text-muted)]">
                No routes matched your current filters.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[var(--pos-border)] bg-[var(--pos-bg)]/60 text-[var(--pos-text-muted)]">
                      <th className="py-2.5 px-3.5 font-semibold whitespace-nowrap">Method</th>
                      <th className="py-2.5 px-3.5 font-semibold whitespace-nowrap">Path & Source</th>
                      <th className="py-2.5 px-3.5 font-semibold">Expected JSON Body Schema</th>
                      <th className="py-2.5 px-3.5 font-semibold text-right whitespace-nowrap">
                        Inspector
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--pos-border)]">
                    {filteredEndpoints.map((ep) => {
                      const schema = deriveJsonSchema(ep.requestBody);
                      const isExpanded = Boolean(expandedSchemaIds[ep.id]);
                      const isSelected = activeEndpoint?.id === ep.id;

                      return (
                        <tr
                          key={`route-row-${ep.id}`}
                          className={`align-top transition-colors ${
                            isSelected
                              ? 'bg-[var(--pos-primary)]/5'
                              : 'hover:bg-[var(--pos-bg)]/40'
                          }`}
                        >
                          <td className="py-3 px-3.5 whitespace-nowrap">
                            <span
                              className={`inline-block font-mono-num text-[11px] font-bold px-2 py-0.5 rounded border text-center w-16 ${METHOD_STYLE[ep.method]}`}
                            >
                              {ep.method}
                            </span>
                          </td>

                          <td className="py-3 px-3.5 min-w-[230px]">
                            <code className="font-mono-num font-semibold text-[var(--pos-text)] break-all">
                              {ep.fullPath}
                            </code>
                            <div className="text-[11px] text-[var(--pos-text-muted)] mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span>{ep.group}</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono-num">
                                {ep.sourceFile}
                                {ep.sourceLine ? `:${ep.sourceLine}` : ''}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{ep.authRequired ? 'Bearer Auth' : 'Public'}</span>
                            </div>
                          </td>

                          <td className="py-3 px-3.5 min-w-[320px]">
                            {ep.requestBody && schema ? (
                              <div className="space-y-2">
                                <div className="flex flex-wrap items-center gap-1.5 font-mono-num text-[11px]">
                                  {ep.requestBody.fields.map((f) => (
                                    <span
                                      key={`${ep.id}-schema-field-${f.name}`}
                                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--pos-border)] bg-[var(--pos-bg)]/50 text-[var(--pos-text)]"
                                    >
                                      <span className="font-semibold">{f.name}</span>
                                      <span className="text-[var(--pos-text-muted)]">:</span>
                                      <span className="text-[var(--pos-primary)]">{f.type}</span>
                                      {f.required && (
                                        <span className="text-[#DC2626] font-bold" title="Required field">
                                          *
                                        </span>
                                      )}
                                    </span>
                                  ))}
                                </div>

                                <div className="flex flex-wrap items-center gap-3 text-[11px]">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedSchemaIds((prev) => ({
                                        ...prev,
                                        [ep.id]: !prev[ep.id],
                                      }))
                                    }
                                    className="inline-flex items-center gap-1 font-medium text-[var(--pos-primary)] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                                  >
                                    {isExpanded ? (
                                      <ChevronDown className="w-3.5 h-3.5" />
                                    ) : (
                                      <ChevronRight className="w-3.5 h-3.5" />
                                    )}
                                    <span>{isExpanded ? 'Hide JSON Schema' : 'View JSON Schema'}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      void copyText(`schema-${ep.id}`, formatJson(schema))
                                    }
                                    className="inline-flex items-center gap-1 text-[var(--pos-text-muted)] hover:text-[var(--pos-text)] cursor-pointer whitespace-nowrap shrink-0"
                                  >
                                    {copiedKey === `schema-${ep.id}` ? (
                                      <Check className="w-3 h-3 text-[#16A34A]" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                    <span>
                                      {copiedKey === `schema-${ep.id}`
                                        ? 'Schema Copied'
                                        : 'Copy JSON Schema'}
                                    </span>
                                  </button>
                                </div>

                                {isExpanded && (
                                  <pre className="p-2.5 rounded border border-[var(--pos-border)] bg-[var(--pos-bg)]/40 text-[11px] font-mono-num text-[var(--pos-text)] overflow-x-auto leading-relaxed">
                                    {formatJson(schema)}
                                  </pre>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11px] text-[var(--pos-text-muted)]">
                                {ep.queryParams?.length
                                  ? `No JSON body · Query: ${ep.queryParams.map((q) => q.name).join(', ')}`
                                  : ep.pathParams?.length
                                    ? `No JSON body · Path: ${ep.pathParams.map((p) => `:${p.name}`).join(', ')}`
                                    : 'No JSON request body'}
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-3.5 text-right whitespace-nowrap">
                            <Button
                              variant={isSelected ? 'primary' : 'secondary'}
                              size="sm"
                              onClick={() => {
                                setSelectedId(ep.id);
                                if (viewMode === 'table') {
                                  setViewMode('all');
                                }
                                window.setTimeout(() => {
                                  inspectorRef.current?.scrollIntoView?.({
                                    behavior: 'smooth',
                                    block: 'start',
                                  });
                                }, 40);
                              }}
                            >
                              <span>Inspect</span>
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
