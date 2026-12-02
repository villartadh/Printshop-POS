import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../test-utils.ts';
import { ApiDocsPage } from '../../modules/docs/ApiDocsPage.tsx';
import type { ApiDocsResponse } from '../../shared/apiDocsTypes.ts';

const MOCK_DOCS: ApiDocsResponse = {
  title: 'Printshop POS API',
  version: '1.0.0',
  basePath: '/api',
  sourceEntry: 'src/server/routes.ts',
  generatedAt: '2026-11-28T10:00:00.000Z',
  totalEndpoints: 3,
  documentedCount: 3,
  groups: ['System & Docs', 'Catalog & Settings', 'POS & Checkout'],
  endpoints: [
    {
      id: 'get-health',
      method: 'GET',
      path: '/health',
      fullPath: '/api/health',
      group: 'System & Docs',
      sourceFile: 'src/server/app.ts',
      summary: 'Health check',
      description: 'Checks API server readiness.',
      authRequired: false,
      roles: [],
      responses: [
        {
          status: 200,
          label: 'OK',
          description: 'API server is healthy.',
          example: { status: 'ok', time: '2026-11-28T10:00:00.000Z' },
        },
      ],
      documented: true,
    },
    {
      id: 'post-services',
      method: 'POST',
      path: '/services',
      fullPath: '/api/services',
      group: 'Catalog & Settings',
      sourceFile: 'src/server/routes/catalogRoutes.ts',
      summary: 'Create dynamic printing service',
      description: 'Creates a reusable printing service with bulk tiers and option groups.',
      authRequired: true,
      roles: ['admin', 'manager'],
      requestBody: {
        contentType: 'application/json',
        fields: [
          { name: 'sku', type: 'string', required: true, description: 'Unique SKU code.' },
          { name: 'name', type: 'string', required: true, description: 'Service name.' },
        ],
        example: { sku: 'MUG-01', name: 'Mug Print', basePrice: 180 },
      },
      responses: [
        {
          status: 201,
          label: 'Created',
          description: 'Saved PrintService object.',
          example: { id: 'srv_01', sku: 'MUG-01', name: 'Mug Print' },
        },
        {
          status: 400,
          label: 'Bad Request',
          description: 'Validation failed.',
          example: { error: 'Service name is required.' },
        },
      ],
      documented: true,
    },
    {
      id: 'post-transactions',
      method: 'POST',
      path: '/transactions',
      fullPath: '/api/transactions',
      group: 'POS & Checkout',
      sourceFile: 'src/server/routes/posRoutes.ts',
      summary: 'Create POS sale, quotation, or held order',
      description: 'Idempotently creates a transaction using clientMutationId.',
      authRequired: true,
      roles: [],
      requestBody: {
        contentType: 'application/json',
        fields: [
          {
            name: 'clientMutationId',
            type: 'string',
            required: true,
            description: 'Client idempotency key.',
          },
        ],
        example: { clientMutationId: 'mut_01', type: 'sale', totalAmount: 250 },
      },
      responses: [
        {
          status: 201,
          label: 'Created',
          description: 'Transaction recorded.',
          example: { transaction: { id: 'txn_01', totalAmount: 250 }, duplicate: false },
        },
      ],
      documented: true,
    },
  ],
};

function createDocsFetchMock() {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes('/api/docs?format=openapi')) {
      return new Response(JSON.stringify({ openapi: '3.0.3', paths: {} }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/api/docs')) {
      return new Response(JSON.stringify(MOCK_DOCS), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/api/health')) {
      return new Response(JSON.stringify({ status: 'ok', time: '2026-11-28T10:00:00.000Z' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ needsSetup: false, quickUsers: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as unknown as typeof fetch;
}

describe('ApiDocsPage UI', () => {
  it('displays discovered endpoints, filters by payload field/method, switches response tabs, and runs live endpoint tests', async () => {
    const onBack = vi.fn();
    const { user } = renderWithProviders(<ApiDocsPage standalone onBackToApp={onBack} />, {
      fetchMock: createDocsFetchMock(),
    });

    await screen.findByText('Printshop POS API Reference');
    expect(screen.getByText(/3 live endpoints/i)).toBeInTheDocument();

    // Run live request on default selected GET /api/health
    await user.click(screen.getByRole('button', { name: /Send Request \(GET\)/i }));
    await screen.findByText(/Response Status: 200/i);

    // Search by request payload field name (clientMutationId)
    const searchInput = screen.getByPlaceholderText(/Search endpoints, paths, groups/i);
    await user.type(searchInput, 'clientMutationId');
    expect(
      screen.getByRole('heading', { name: 'Create POS sale, quotation, or held order' }),
    ).toBeInTheDocument();

    // Clear search and filter by POST method
    await user.clear(searchInput);
    await user.click(screen.getByRole('button', { name: 'POST' }));

    // Select POST /api/services
    await user.click(screen.getByRole('button', { name: /POST \/api\/services/i }));
    expect(screen.getByText('Roles: admin, manager')).toBeInTheDocument();
    expect(screen.getByText('Unique SKU code.')).toBeInTheDocument();

    // Switch response status tab to 400 Bad Request
    await user.click(screen.getByRole('tab', { name: /400 Bad Request/i }));
    await waitFor(() => {
      expect(screen.getByText(/Validation failed\./i)).toBeInTheDocument();
    });

    // Back to App callback works in standalone mode
    await user.click(screen.getByRole('button', { name: /Back to App/i }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('renders available API routes table parsed from src/server/routes.ts with method, path, and expected JSON body schema', async () => {
    const { within } = await import('@testing-library/react');
    const { user } = renderWithProviders(<ApiDocsPage />, {
      fetchMock: createDocsFetchMock(),
    });

    const routesSection = await screen.findByRole('region', {
      name: /Available API routes parsed from src\/server\/routes\.ts/i,
    });
    expect(routesSection).toBeInTheDocument();
    expect(within(routesSection).getByText(/Parsed from src\/server\/routes\.ts/i)).toBeInTheDocument();

    // Switch to dedicated Routes Table view
    await user.click(screen.getByRole('button', { name: /Routes Table/i }));

    // Verify methods, paths, and expected JSON body schema fields are shown
    expect(within(routesSection).getByText('/api/services')).toBeInTheDocument();
    expect(within(routesSection).getByText('/api/transactions')).toBeInTheDocument();
    expect(within(routesSection).getByText('clientMutationId')).toBeInTheDocument();
    expect(within(routesSection).getByText('No JSON request body')).toBeInTheDocument();

    // Expand inline JSON Schema preview on POST /api/services
    const expandButtons = within(routesSection).getAllByRole('button', {
      name: /View JSON Schema/i,
    });
    await user.click(expandButtons[0]);
    expect(within(routesSection).getByText(/"properties":/i)).toBeInTheDocument();

    // Inspect button jumps back into explorer with endpoint selected and JSON Schema tab available
    const inspectButtons = within(routesSection).getAllByRole('button', { name: 'Inspect' });
    await user.click(inspectButtons[1]);

    await screen.findByRole('heading', { name: 'Create dynamic printing service' });
    await user.click(screen.getByRole('button', { name: /JSON Schema Object/i }));
    expect(screen.getAllByText(/"required":/i).length).toBeGreaterThan(0);
  });
});
