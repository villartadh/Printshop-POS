import express from 'express';
import { requireAuth, requirePermission } from './auth.ts';
import { buildApiDocumentation, buildOpenApiSpec } from './apiDocsService.ts';
import { adminRouter } from './routes/adminRoutes.ts';
import { authRouter } from './routes/authRoutes.ts';
import { catalogRouter } from './routes/catalogRoutes.ts';
import { inventoryRouter } from './routes/inventoryRoutes.ts';
import { posRouter } from './routes/posRoutes.ts';
import { supplierRouter } from './routes/supplierRoutes.ts';

export const apiRouter = express.Router();

apiRouter.use(authRouter);
apiRouter.use(catalogRouter);
apiRouter.use(posRouter);
apiRouter.use(inventoryRouter);
apiRouter.use(supplierRouter);
apiRouter.use(adminRouter);

apiRouter.get(
  '/docs',
  requireAuth,
  requirePermission('manage_settings', ['admin', 'manager']),
  (req, res) => {
    const docs = buildApiDocumentation(apiRouter);
    if (req.query.format === 'openapi') {
      return res.json(buildOpenApiSpec(docs));
    }
    return res.json(docs);
  },
);
