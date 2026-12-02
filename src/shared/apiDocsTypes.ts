import type { UserRole } from './types.ts';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ApiFieldDoc {
  name: string;
  type: string;
  required?: boolean;
  description: string;
  example?: string;
}

export interface ApiResponseDoc {
  status: number;
  label: string;
  description: string;
  fields?: ApiFieldDoc[];
  example: unknown;
}

export interface ApiJsonSchemaProperty {
  type: string;
  description?: string;
  required?: boolean;
  example?: unknown;
}

export interface ApiJsonSchema {
  type: 'object';
  required: string[];
  properties: Record<string, ApiJsonSchemaProperty>;
}

export interface ApiEndpointDoc {
  id: string;
  method: HttpMethod;
  path: string;
  fullPath: string;
  group: string;
  sourceFile: string;
  sourceLine?: number;
  parsedFromRoutesTs?: boolean;
  summary: string;
  description: string;
  authRequired: boolean;
  roles: UserRole[];
  permission?: string;
  pathParams?: ApiFieldDoc[];
  queryParams?: ApiFieldDoc[];
  requestBody?: {
    contentType: string;
    fields: ApiFieldDoc[];
    example: unknown;
    jsonSchema?: ApiJsonSchema;
  };
  responses: ApiResponseDoc[];
  documented: boolean;
}

export interface ApiDocsResponse {
  title: string;
  version: string;
  basePath: string;
  sourceEntry: string;
  parsedFiles?: string[];
  parsedRouteCount?: number;
  generatedAt: string;
  totalEndpoints: number;
  documentedCount: number;
  groups: string[];
  endpoints: ApiEndpointDoc[];
}
