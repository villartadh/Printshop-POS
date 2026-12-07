import fs from 'node:fs';
import path from 'node:path';
import type { ApiFieldDoc, HttpMethod } from '../shared/apiDocsTypes.ts';
import type { UserRole } from '../shared/types.ts';

export interface ParsedRouteDefinition {
  method: HttpMethod;
  path: string;
  fullPath: string;
  sourceFile: string;
  sourceLine: number;
  routerVar: string;
  authRequired: boolean;
  roles: UserRole[];
  permission?: string;
  pathParams: ApiFieldDoc[];
  inferredQueryParams: ApiFieldDoc[];
  inferredBodyFields: ApiFieldDoc[];
}

export interface ParsedRoutesResult {
  sourceEntry: string;
  parsedFiles: string[];
  routes: ParsedRouteDefinition[];
}

const HTTP_METHOD_SET = new Set(['get', 'post', 'put', 'patch', 'delete']);
const ALLOWED_ROLES = new Set<UserRole>(['admin', 'manager', 'cashier', 'operator']);

function toPosixRelative(rootDir: string, absFile: string): string {
  return path.relative(rootDir, absFile).split(path.sep).join('/');
}

function normalizeRoutePath(prefix: string, routePath: string): string {
  const combined = `${prefix}/${routePath}`.replace(/\/+/g, '/');
  if (combined.length > 1 && combined.endsWith('/')) {
    return combined.slice(0, -1);
  }
  return combined.startsWith('/') ? combined : `/${combined}`;
}

/**
 * Strips JavaScript/TypeScript comments while preserving newline counts so
 * character indices map 1:1 back to 1-indexed source line numbers.
 */
function stripCommentsPreservingLines(source: string): string {
  let out = '';
  let i = 0;
  let quote: string | null = null;
  let escaped = false;

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (quote) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
      }
      i += 1;
      continue;
    }

    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        out += source[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      if (i < source.length) {
        out += '  ';
        i += 2;
      }
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

function getLineNumberAt(source: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < source.length; i += 1) {
    if (source[i] === '\n') line += 1;
  }
  return line;
}

function findMatchingParen(source: string, openIndex: number): number {
  let depth = 0;
  let quote: string | null = null;
  let escaped = false;

  for (let i = openIndex; i < source.length; i += 1) {
    const ch = source[i];
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '(') {
      depth += 1;
    } else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTopLevelArgs(argListSource: string): string[] {
  const args: string[] = [];
  let start = 0;
  let parenDepth = 0;
  let braceDepth = 0;
  let bracketDepth = 0;
  let quote: string | null = null;
  let escaped = false;

  for (let i = 0; i < argListSource.length; i += 1) {
    const ch = argListSource[i];
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '(') parenDepth += 1;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === '{') braceDepth += 1;
    else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
    else if (ch === '[') bracketDepth += 1;
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === ',' && parenDepth === 0 && braceDepth === 0 && bracketDepth === 0) {
      const slice = argListSource.slice(start, i).trim();
      if (slice) args.push(slice);
      start = i + 1;
    }
  }

  const tail = argListSource.slice(start).trim();
  if (tail) args.push(tail);
  return args;
}

function unquoteStringLiteral(expr: string): string | null {
  const trimmed = expr.trim();
  const match = /^(['"`])((?:\\.|(?!\1)[\s\S])*)\1$/.exec(trimmed);
  if (!match) return null;
  if (match[1] === '`' && match[2].includes('${')) return null;
  return match[2];
}

function resolveImportPath(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null;
  const baseDir = path.dirname(fromFile);
  const direct = path.resolve(baseDir, specifier);
  const candidates = [
    direct,
    `${direct}.ts`,
    `${direct}.tsx`,
    `${direct}.js`,
    path.join(direct, 'index.ts'),
    path.join(direct, 'index.js'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function extractImportedSymbols(
  cleanedSource: string,
  filePath: string,
): Map<string, string> {
  const imports = new Map<string, string>();
  const importRegex = /import\s+(?:type\s+)?([\s\S]*?)\s+from\s+(['"])([^'"]+)\2\s*;?/g;

  let match: RegExpExecArray | null;
  while ((match = importRegex.exec(cleanedSource)) !== null) {
    const clause = match[1].trim();
    const specifier = match[3];
    if (clause.startsWith('type ')) continue;
    const resolved = resolveImportPath(filePath, specifier);
    if (!resolved) continue;

    // Named imports: { a, b as c }
    const braceMatch = /\{([\s\S]*?)\}/.exec(clause);
    if (braceMatch) {
      const items = braceMatch[1].split(',');
      for (const item of items) {
        const cleaned = item.replace(/\btype\s+/g, '').trim();
        if (!cleaned) continue;
        const asParts = cleaned.split(/\s+as\s+/);
        const localName = (asParts[1] || asParts[0]).trim();
        if (localName) imports.set(localName, resolved);
      }
    }

    // Default identifier binding without braces
    const withoutBraces = clause.replace(/\{[\s\S]*?\}/g, '').replace(/,/g, '').trim();
    if (withoutBraces && !withoutBraces.startsWith('*')) {
      imports.set(withoutBraces, resolved);
    }
  }

  return imports;
}

function extractRouterVariables(cleanedSource: string): Set<string> {
  const vars = new Set<string>();
  const declRegex =
    /\b(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:express\.)?Router\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = declRegex.exec(cleanedSource)) !== null) {
    vars.add(match[1]);
  }
  return vars;
}

function parseMiddlewareMetadata(middlewareArgs: string[]): {
  authRequired: boolean;
  roles: UserRole[];
  permission?: string;
} {
  let authRequired = false;
  const roles = new Set<UserRole>();
  let permission: string | undefined;

  for (const arg of middlewareArgs) {
    if (/\brequireAuth\b/.test(arg)) {
      authRequired = true;
    }

    const permMatch = /\brequirePermission\s*\(\s*(['"])([^'"]+)\1(?:\s*,\s*\[([^\]]*)\])?/.exec(
      arg,
    );
    if (permMatch) {
      authRequired = true;
      permission = permMatch[2];
      const rawRoles = permMatch[3] || '';
      const roleTokenRegex = /(['"])([^'"]+)\1/g;
      let roleMatch: RegExpExecArray | null;
      while ((roleMatch = roleTokenRegex.exec(rawRoles)) !== null) {
        const candidate = roleMatch[2] as UserRole;
        if (ALLOWED_ROLES.has(candidate)) {
          roles.add(candidate);
        }
      }
    }

    const roleOnlyMatch = /\brequireRole\s*\(\s*\[([^\]]*)\]/.exec(arg);
    if (roleOnlyMatch) {
      authRequired = true;
      const roleTokenRegex = /(['"])([^'"]+)\1/g;
      let roleMatch: RegExpExecArray | null;
      while ((roleMatch = roleTokenRegex.exec(roleOnlyMatch[1])) !== null) {
        const candidate = roleMatch[2] as UserRole;
        if (ALLOWED_ROLES.has(candidate)) {
          roles.add(candidate);
        }
      }
    }
  }

  return {
    authRequired,
    roles: Array.from(roles),
    ...(permission ? { permission } : {}),
  };
}

function inferBodyFieldsFromHandler(handlerSource: string): ApiFieldDoc[] {
  const fields = new Map<string, { type: string; required: boolean }>();

  const addField = (rawName: string, type = 'unknown', required = false) => {
    const name = rawName.trim();
    if (!name || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return;
    if (['length', 'map', 'filter', 'some', 'every', 'trim'].includes(name)) return;
    const prev = fields.get(name);
    fields.set(name, {
      type: prev && prev.type !== 'unknown' ? prev.type : type,
      required: Boolean(prev?.required || required),
    });
  };

  // Detect alias variables assigned from req.body
  const bodyAliases = new Set<string>();
  const aliasRegex =
    /\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:requirePlainObject\s*\(\s*)?(?:\(\s*)?req\.body\b/g;
  let aliasMatch: RegExpExecArray | null;
  while ((aliasMatch = aliasRegex.exec(handlerSource)) !== null) {
    bodyAliases.add(aliasMatch[1]);
  }

  // Destructuring from req.body or an alias: const { a, b = 1 } = req.body || {}
  const targetNames = ['req\\.body', ...Array.from(bodyAliases).map((a) => `\\b${a}\\b`)];
  const destructureRegex = new RegExp(
    `\\b(?:const|let)\\s*\\{([^}]+)\\}\\s*=\\s*(?:${targetNames.join('|')})`,
    'g',
  );
  let destMatch: RegExpExecArray | null;
  while ((destMatch = destructureRegex.exec(handlerSource)) !== null) {
    const parts = destMatch[1].split(',');
    for (const part of parts) {
      const cleaned = part.replace(/=[\s\S]*$/, '').split(':')[0].trim();
      if (cleaned && !cleaned.startsWith('...')) {
        addField(cleaned);
      }
    }
  }

  // Property accesses: req.body?.foo, body.foo, payload.foo, etc.
  const propSources = ['req\\.body', ...Array.from(bodyAliases)];
  for (const src of propSources) {
    const propRegex = new RegExp(`(?:^|[^.\\w$])${src}\\??\\.([A-Za-z_][A-Za-z0-9_]*)`, 'g');
    let propMatch: RegExpExecArray | null;
    while ((propMatch = propRegex.exec(handlerSource)) !== null) {
      addField(propMatch[1]);
    }
  }

  // Infer required/type hints from requireNonEmptyString / parseFiniteNumber / Array.isArray
  for (const name of Array.from(fields.keys())) {
    const reqNonEmpty = new RegExp(`requireNonEmptyString\\([^)]*\\.${name}\\b`).test(
      handlerSource,
    );
    const numCheck = new RegExp(`parseFiniteNumber\\([^)]*\\.${name}\\b`).test(handlerSource);
    const arrayCheck = new RegExp(`Array\\.isArray\\([^)]*\\.${name}\\b`).test(handlerSource);
    const stringCheck = new RegExp(`typeof\\s+[^\\s)]*\\.?${name}\\s*===\\s*['"]string['"]`).test(
      handlerSource,
    );
    const boolCheck = new RegExp(`typeof\\s+[^\\s)]*\\.?${name}\\s*===\\s*['"]boolean['"]`).test(
      handlerSource,
    );

    const inferredType = arrayCheck
      ? 'array'
      : numCheck
        ? 'number'
        : boolCheck
          ? 'boolean'
          : reqNonEmpty || stringCheck
            ? 'string'
            : 'unknown';

    fields.set(name, {
      type: inferredType,
      required: reqNonEmpty,
    });
  }

  return Array.from(fields.entries()).map(([name, meta]) => ({
    name,
    type: meta.type,
    required: meta.required,
    description: `Parsed from request handler (${name}).`,
  }));
}

function inferQueryParamsFromHandler(handlerSource: string): ApiFieldDoc[] {
  const params = new Set<string>();
  const queryRegex = /\breq\.query\??\.([A-Za-z_][A-Za-z0-9_]*)/g;
  let match: RegExpExecArray | null;
  while ((match = queryRegex.exec(handlerSource)) !== null) {
    params.add(match[1]);
  }
  return Array.from(params).map((name) => ({
    name,
    type: 'string',
    required: false,
    description: `Query parameter "${name}" parsed from route handler.`,
  }));
}

function parseRouterFile(
  absFilePath: string,
  rootDir: string,
  prefix: string,
  targetRouterVar: string | null,
  visited: Set<string>,
  parsedFiles: Set<string>,
  acc: ParsedRouteDefinition[],
) {
  const visitKey = `${absFilePath}::${prefix}::${targetRouterVar || '*'}`;
  if (visited.has(visitKey) || !fs.existsSync(absFilePath)) return;
  visited.add(visitKey);

  const relPath = toPosixRelative(rootDir, absFilePath);
  parsedFiles.add(relPath);

  const rawSource = fs.readFileSync(absFilePath, 'utf8');
  const cleanedSource = stripCommentsPreservingLines(rawSource);
  const imports = extractImportedSymbols(cleanedSource, absFilePath);
  const localRouters = extractRouterVariables(cleanedSource);
  const activeRouters = targetRouterVar
    ? new Set([targetRouterVar, ...localRouters])
    : localRouters;

  if (activeRouters.size === 0) return;

  const callRegex = /\b([A-Za-z_$][\w$]*)\.(use|get|post|put|patch|delete)\s*\(/g;
  let match: RegExpExecArray | null;

  while ((match = callRegex.exec(cleanedSource)) !== null) {
    const routerVar = match[1];
    const callKind = match[2];
    if (!activeRouters.has(routerVar)) continue;

    const openParenIndex = match.index + match[0].length - 1;
    const closeParenIndex = findMatchingParen(cleanedSource, openParenIndex);
    if (closeParenIndex === -1) continue;

    const argsRaw = cleanedSource.slice(openParenIndex + 1, closeParenIndex);
    const args = splitTopLevelArgs(argsRaw);
    if (args.length === 0) continue;

    if (callKind === 'use') {
      const firstLiteral = unquoteStringLiteral(args[0]);
      const subPrefix = firstLiteral ? normalizeRoutePath(prefix, firstLiteral) : prefix;
      const candidateArgs = firstLiteral ? args.slice(1) : args;

      for (const arg of candidateArgs) {
        const identMatch = /^([A-Za-z_$][\w$]*)$/.exec(arg.trim());
        if (!identMatch) continue;
        const symbol = identMatch[1];
        const targetFile = imports.get(symbol);
        if (targetFile) {
          parseRouterFile(
            targetFile,
            rootDir,
            subPrefix,
            symbol,
            visited,
            parsedFiles,
            acc,
          );
        }
      }
      continue;
    }

    if (!HTTP_METHOD_SET.has(callKind)) continue;
    const rawRoutePath = unquoteStringLiteral(args[0]);
    if (!rawRoutePath) continue;

    const routePath = normalizeRoutePath(prefix, rawRoutePath);
    const middlewareArgs = args.slice(1, Math.max(1, args.length - 1));
    const handlerSource = args.length > 1 ? args[args.length - 1] : '';
    const authMeta = parseMiddlewareMetadata(middlewareArgs);

    const pathParams: ApiFieldDoc[] = routePath
      .split('/')
      .filter((seg) => seg.startsWith(':'))
      .map((seg) => ({
        name: seg.slice(1),
        type: 'string',
        required: true,
        description: `Path parameter "${seg.slice(1)}"`,
        example: `${seg.slice(1)}_01`,
      }));

    const inferredBodyFields =
      callKind === 'get' || callKind === 'delete'
        ? []
        : inferBodyFieldsFromHandler(handlerSource);
    const inferredQueryParams = inferQueryParamsFromHandler(handlerSource);

    acc.push({
      method: callKind.toUpperCase() as HttpMethod,
      path: routePath,
      fullPath: `/api${routePath}`,
      sourceFile: relPath,
      sourceLine: getLineNumberAt(rawSource, match.index),
      routerVar,
      authRequired: authMeta.authRequired,
      roles: authMeta.roles,
      ...(authMeta.permission ? { permission: authMeta.permission } : {}),
      pathParams,
      inferredQueryParams,
      inferredBodyFields,
    });
  }
}

export function parseRoutesFromFile(
  entryRelativePath = 'src/server/routes.ts',
  projectRoot = process.env.PRINTSHOP_ROOT_DIR || process.cwd(),
): ParsedRoutesResult {
  const rootDir = path.resolve(projectRoot);
  const absEntry = path.resolve(rootDir, entryRelativePath);
  const routes: ParsedRouteDefinition[] = [];
  const visited = new Set<string>();
  const parsedFiles = new Set<string>();

  if (fs.existsSync(absEntry)) {
    parseRouterFile(absEntry, rootDir, '', null, visited, parsedFiles, routes);
  }

  return {
    sourceEntry: entryRelativePath.split(path.sep).join('/'),
    parsedFiles: Array.from(parsedFiles),
    routes,
  };
}
