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

export interface ApiEndpointDoc {
  id: string;
  method: HttpMethod;
  path: string;
  fullPath: string;
  group: string;
  sourceFile: string;
  summary: string;
  description: string;
  authRequired: boolean;
  roles: UserRole[];
  pathParams?: ApiFieldDoc[];
  queryParams?: ApiFieldDoc[];
  requestBody?: {
    contentType: string;
    fields: ApiFieldDoc[];
    example: unknown;
  };
  responses: ApiResponseDoc[];
  documented: boolean;
}

export interface ApiDocsResponse {
  title: string;
  version: string;
  basePath: string;
  sourceEntry: string;
  generatedAt: string;
  totalEndpoints: number;
  documentedCount: number;
  groups: string[];
  endpoints: ApiEndpointDoc[];
}
