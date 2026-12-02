import type { Router } from 'express';
import type {
  ApiDocsResponse,
  ApiEndpointDoc,
  ApiFieldDoc,
  ApiJsonSchema,
  ApiJsonSchemaProperty,
  HttpMethod,
} from '../shared/apiDocsTypes.ts';
import type { UserRole } from '../shared/types.ts';
import type { AuthMiddlewareMeta } from './auth.ts';
import { API_DOCS_CATALOG } from './apiDocsCatalog.ts';
import { parseRoutesFromFile, type ParsedRouteDefinition } from './routesParser.ts';

interface ExpressRouteLayer {
  handle?: unknown;
}

interface ExpressRouterLayer {
  name?: string;
  regexp?: RegExp & { fast_slash?: boolean };
  route?: {
    path: string | string[];
    methods: Record<string, boolean>;
    stack: ExpressRouteLayer[];
  };
  handle?: {
    stack?: ExpressRouterLayer[];
  };
}

interface DiscoveredRoute {
  method: HttpMethod;
  path: string;
  authRequired: boolean;
  roles: UserRole[];
  permission?: string;
  sourceFile: string;
  sourceLine?: number;
  parsedFromRoutesTs?: boolean;
  inferredBodyFields?: ApiFieldDoc[];
  inferredQueryParams?: ApiFieldDoc[];
}

const HTTP_METHODS = new Set<HttpMethod>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

const GROUP_ORDER = [
  'Auth & Users',
  'Catalog & Settings',
  'POS & Checkout',
  'Print Jobs',
  'Customers',
  'Expenses',
  'Cashier Shifts',
  'Inventory & Stock',
  'Suppliers & POs',
  'Sync, Alerts & System',
  'System & Docs',
];

function normalizePath(prefix: string, routePath: string): string {
  const combined = `${prefix}/${routePath}`.replace(/\/+/g, '/');
  if (combined.length > 1 && combined.endsWith('/')) {
    return combined.slice(0, -1);
  }
  return combined.startsWith('/') ? combined : `/${combined}`;
}

function inferMountPrefix(layer: ExpressRouterLayer): string {
  if (!layer.regexp || layer.regexp.fast_slash) return '';
  const src = layer.regexp.source;
  const match = /^\^\\\/([^\\?$(]+)/.exec(src);
  if (!match) return '';
  return `/${match[1].replace(/\\\//g, '/')}`;
}

function inferGroupAndSource(routePath: string): { group: string; sourceFile: string } {
  if (routePath === '/health' || routePath === '/docs') {
    return {
      group: 'System & Docs',
      sourceFile: routePath === '/health' ? 'src/server/app.ts' : 'src/server/routes.ts',
    };
  }
  if (routePath.startsWith('/auth')) {
    return { group: 'Auth & Users', sourceFile: 'src/server/routes/authRoutes.ts' };
  }
  if (
    routePath === '/bootstrap' ||
    routePath === '/settings' ||
    routePath.startsWith('/categories') ||
    routePath.startsWith('/services')
  ) {
    return { group: 'Catalog & Settings', sourceFile: 'src/server/routes/catalogRoutes.ts' };
  }
  if (routePath.startsWith('/transactions')) {
    return { group: 'POS & Checkout', sourceFile: 'src/server/routes/posRoutes.ts' };
  }
  if (routePath.startsWith('/print-jobs')) {
    return { group: 'Print Jobs', sourceFile: 'src/server/routes/posRoutes.ts' };
  }
  if (routePath.startsWith('/customers')) {
    return { group: 'Customers', sourceFile: 'src/server/routes/posRoutes.ts' };
  }
  if (routePath.startsWith('/expenses')) {
    return { group: 'Expenses', sourceFile: 'src/server/routes/posRoutes.ts' };
  }
  if (routePath.startsWith('/shifts')) {
    return { group: 'Cashier Shifts', sourceFile: 'src/server/routes/posRoutes.ts' };
  }
  if (routePath.startsWith('/inventory')) {
    return { group: 'Inventory & Stock', sourceFile: 'src/server/routes/inventoryRoutes.ts' };
  }
  if (routePath.startsWith('/supplier')) {
    return { group: 'Suppliers & POs', sourceFile: 'src/server/routes/supplierRoutes.ts' };
  }
  return { group: 'Sync, Alerts & System', sourceFile: 'src/server/routes/adminRoutes.ts' };
}

function extractMiddlewareAuth(stack: ExpressRouteLayer[]): {
  authRequired: boolean;
  roles: UserRole[];
} {
  let authRequired = false;
  const roles = new Set<UserRole>();

  for (const item of stack) {
    const fn = item.handle as AuthMiddlewareMeta | undefined;
    if (!fn) continue;
    if (fn.requiresAuth) {
      authRequired = true;
    }
    if (Array.isArray(fn.requiredRoles)) {
      authRequired = true;
      for (const role of fn.requiredRoles) {
        roles.add(role);
      }
    }
  }

  return {
    authRequired,
    roles: Array.from(roles),
  };
}

function collectRoutesFromRouter(
  routerOrStack: ExpressRouterLayer[] | undefined,
  prefix: string,
  acc: DiscoveredRoute[],
) {
  if (!Array.isArray(routerOrStack)) return;

  for (const layer of routerOrStack) {
    if (layer.route) {
      const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
      const { authRequired, roles } = extractMiddlewareAuth(layer.route.stack || []);

      for (const rawPath of paths) {
        const cleanPath = normalizePath(prefix, String(rawPath));
        const { sourceFile } = inferGroupAndSource(cleanPath);
        for (const [rawMethod, enabled] of Object.entries(layer.route.methods || {})) {
          if (!enabled) continue;
          const method = rawMethod.toUpperCase() as HttpMethod;
          if (!HTTP_METHODS.has(method)) continue;
          acc.push({
            method,
            path: cleanPath,
            authRequired,
            roles,
            sourceFile,
          });
        }
      }
    } else if (layer.name === 'router' && layer.handle?.stack) {
      const subPrefix = normalizePath(prefix, inferMountPrefix(layer));
      collectRoutesFromRouter(layer.handle.stack, subPrefix === '/' ? '' : subPrefix, acc);
    }
  }
}

function normalizeSchemaType(fieldType: string): string {
  const lower = fieldType.toLowerCase();
  if (lower.includes('[]') || lower.startsWith('array')) return 'array';
  if (lower.includes('number')) return 'number';
  if (lower.includes('boolean')) return 'boolean';
  if (lower.includes('string') || lower.includes('userrole') || lower.includes('method')) {
    return 'string';
  }
  if (lower === 'unknown') return 'any';
  return 'object';
}

export function buildJsonSchemaFromFields(
  fields: ApiFieldDoc[],
  example?: unknown,
): ApiJsonSchema {
  const required: string[] = [];
  const properties: Record<string, ApiJsonSchemaProperty> = {};
  const exampleObj =
    example && typeof example === 'object' && !Array.isArray(example)
      ? (example as Record<string, unknown>)
      : undefined;

  for (const field of fields) {
    if (field.required) {
      required.push(field.name);
    }
    const sampleValue =
      field.example !== undefined
        ? field.example
        : exampleObj && field.name in exampleObj
          ? exampleObj[field.name]
          : undefined;
    properties[field.name] = {
      type: normalizeSchemaType(field.type),
      ...(field.description ? { description: field.description } : {}),
      ...(sampleValue !== undefined ? { example: sampleValue } : {}),
    };
  }

  return {
    type: 'object',
    required,
    properties,
  };
}

function buildSampleExampleFromFields(fields: ApiFieldDoc[]): Record<string, unknown> {
  const sample: Record<string, unknown> = {};
  for (const field of fields) {
    if (field.type === 'number') sample[field.name] = 0;
    else if (field.type === 'boolean') sample[field.name] = true;
    else if (field.type === 'array') sample[field.name] = [];
    else sample[field.name] = field.example ?? `<${field.name}>`;
  }
  return sample;
}

function buildAutoFallbackSpec(route: DiscoveredRoute) {
  const segments = route.path.split('/').filter(Boolean);
  const pathParams = segments
    .filter((seg) => seg.startsWith(':'))
    .map((seg) => ({
      name: seg.slice(1),
      type: 'string',
      required: true,
      description: `Path parameter "${seg.slice(1)}"`,
      example: `${seg.slice(1)}_01`,
    }));

  const bodyFields = route.inferredBodyFields || [];
  const requestBody =
    bodyFields.length > 0
      ? {
          contentType: 'application/json',
          fields: bodyFields,
          example: buildSampleExampleFromFields(bodyFields),
          jsonSchema: buildJsonSchemaFromFields(bodyFields),
        }
      : undefined;

  return {
    summary: `${route.method} ${route.path}`,
    description: `Automatically discovered from ${route.sourceFile}${route.sourceLine ? `:${route.sourceLine}` : ''}.`,
    ...(pathParams.length > 0 ? { pathParams } : {}),
    ...(route.inferredQueryParams && route.inferredQueryParams.length > 0
      ? { queryParams: route.inferredQueryParams }
      : {}),
    ...(requestBody ? { requestBody } : {}),
    responses: [
      {
        status: route.method === 'POST' ? 201 : 200,
        label: route.method === 'POST' ? 'Created' : 'OK',
        description: 'Successful JSON response.',
        example: { ok: true },
      },
    ],
  };
}

export function buildApiDocumentation(apiRouter?: Router): ApiDocsResponse {
  const parsedSource = parseRoutesFromFile('src/server/routes.ts');
  const parsedByKey = new Map<string, ParsedRouteDefinition>(
    parsedSource.routes.map((r) => [`${r.method} ${r.path}`, r]),
  );

  const discovered: DiscoveredRoute[] = [
    {
      method: 'GET',
      path: '/health',
      authRequired: false,
      roles: [],
      sourceFile: 'src/server/app.ts',
    },
  ];

  const runtimeRoutes: DiscoveredRoute[] = [];
  if (apiRouter) {
    const internalStack = (apiRouter as unknown as { stack?: ExpressRouterLayer[] }).stack;
    collectRoutesFromRouter(internalStack, '', runtimeRoutes);
    for (const rt of runtimeRoutes) {
      const parsed = parsedByKey.get(`${rt.method} ${rt.path}`);
      discovered.push({
        ...rt,
        sourceFile: parsed?.sourceFile || rt.sourceFile,
        sourceLine: parsed?.sourceLine,
        permission: parsed?.permission,
        parsedFromRoutesTs: Boolean(parsed),
        inferredBodyFields: parsed?.inferredBodyFields,
        inferredQueryParams: parsed?.inferredQueryParams,
      });
    }
  }

  const isMainRoutesEntry =
    !apiRouter || runtimeRoutes.some((rt) => rt.method === 'GET' && rt.path === '/docs');

  if (isMainRoutesEntry) {
    const seenRuntimeKeys = new Set(discovered.map((r) => `${r.method} ${r.path}`));
    for (const parsed of parsedSource.routes) {
      const key = `${parsed.method} ${parsed.path}`;
      if (seenRuntimeKeys.has(key)) continue;
      discovered.push({
        method: parsed.method,
        path: parsed.path,
        authRequired: parsed.authRequired,
        roles: parsed.roles,
        permission: parsed.permission,
        sourceFile: parsed.sourceFile,
        sourceLine: parsed.sourceLine,
        parsedFromRoutesTs: true,
        inferredBodyFields: parsed.inferredBodyFields,
        inferredQueryParams: parsed.inferredQueryParams,
      });
    }
  }

  const seen = new Set<string>();
  const endpoints: ApiEndpointDoc[] = [];

  for (const route of discovered) {
    const key = `${route.method} ${route.path}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const catalogSpec = API_DOCS_CATALOG[key];
    const fallbackSpec = catalogSpec ?? buildAutoFallbackSpec(route);
    const inferred = inferGroupAndSource(route.path);
    const group = catalogSpec?.group || inferred.group;

    const rawRequestBody = catalogSpec?.requestBody || fallbackSpec.requestBody;
    const requestBody = rawRequestBody
      ? {
          ...rawRequestBody,
          jsonSchema: buildJsonSchemaFromFields(rawRequestBody.fields, rawRequestBody.example),
        }
      : undefined;

    endpoints.push({
      id: `${route.method.toLowerCase()}-${route.path.replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '')}`,
      method: route.method,
      path: route.path,
      fullPath: `/api${route.path}`,
      group,
      sourceFile: route.sourceFile,
      ...(route.sourceLine ? { sourceLine: route.sourceLine } : {}),
      parsedFromRoutesTs: Boolean(route.parsedFromRoutesTs),
      summary: fallbackSpec.summary,
      description: fallbackSpec.description,
      authRequired: route.authRequired,
      roles: route.roles,
      ...(route.permission ? { permission: route.permission } : {}),
      pathParams: fallbackSpec.pathParams,
      queryParams: catalogSpec?.queryParams || fallbackSpec.queryParams,
      ...(requestBody ? { requestBody } : {}),
      responses: fallbackSpec.responses,
      documented: Boolean(catalogSpec),
    });
  }

  endpoints.sort((a, b) => {
    const gA = GROUP_ORDER.indexOf(a.group);
    const gB = GROUP_ORDER.indexOf(b.group);
    const rankA = gA === -1 ? 999 : gA;
    const rankB = gB === -1 ? 999 : gB;
    if (rankA !== rankB) return rankA - rankB;
    return a.fullPath.localeCompare(b.fullPath) || a.method.localeCompare(b.method);
  });

  const groups = Array.from(new Set(endpoints.map((e) => e.group)));

  return {
    title: 'Printshop POS API',
    version: '1.0.0',
    basePath: '/api',
    sourceEntry: 'src/server/routes.ts',
    parsedFiles: parsedSource.parsedFiles,
    parsedRouteCount: parsedSource.routes.length,
    generatedAt: new Date().toISOString(),
    totalEndpoints: endpoints.length,
    documentedCount: endpoints.filter((e) => e.documented).length,
    groups,
    endpoints,
  };
}

export function buildOpenApiSpec(docs: ApiDocsResponse) {
  const paths: Record<string, Record<string, unknown>> = {};

  for (const ep of docs.endpoints) {
    const openApiPath = ep.fullPath.replace(/:([a-zA-Z0-9_]+)/g, '{$1}');
    if (!paths[openApiPath]) {
      paths[openApiPath] = {};
    }

    const parameters = [
      ...(ep.pathParams || []).map((p) => ({
        name: p.name,
        in: 'path',
        required: true,
        description: p.description,
        schema: { type: 'string' },
      })),
      ...(ep.queryParams || []).map((q) => ({
        name: q.name,
        in: 'query',
        required: Boolean(q.required),
        description: q.description,
        schema: { type: q.type.includes('number') ? 'number' : 'string' },
      })),
    ];

    const responses: Record<string, unknown> = {};
    for (const r of ep.responses) {
      responses[String(r.status)] = {
        description: r.description,
        content: {
          'application/json': {
            example: r.example,
          },
        },
      };
    }

    paths[openApiPath][ep.method.toLowerCase()] = {
      tags: [ep.group],
      summary: ep.summary,
      description: ep.description,
      ...(ep.authRequired ? { security: [{ bearerAuth: [] }] } : {}),
      ...(parameters.length > 0 ? { parameters } : {}),
      ...(ep.requestBody
        ? {
            requestBody: {
              required: true,
              content: {
                [ep.requestBody.contentType]: {
                  ...(ep.requestBody.jsonSchema ? { schema: ep.requestBody.jsonSchema } : {}),
                  example: ep.requestBody.example,
                },
              },
            },
          }
        : {}),
      responses,
    };
  }

  return {
    openapi: '3.0.3',
    info: {
      title: docs.title,
      version: docs.version,
      description: `Automated API specification generated from ${docs.sourceEntry}.`,
    },
    servers: [{ url: '/', description: 'Current host' }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'HMAC Session Token',
        },
      },
    },
    paths,
  };
}
