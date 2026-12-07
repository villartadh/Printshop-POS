import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createApiApp } from '../src/server/app.ts';
import {
  evaluateAndDispatchCriticalAlerts,
  evaluateBackgroundReorderThresholdMonitor,
} from '../src/server/criticalAlertService.ts';
import { closeDatabase, initDatabase } from '../src/server/db.ts';

export interface DesktopServerOptions {
  port?: number;
  host?: string;
  distDir: string;
}

export interface DesktopServerHandle {
  port: number;
  url: string;
  close: () => Promise<void>;
}

export async function startDesktopServer(
  options: DesktopServerOptions,
): Promise<DesktopServerHandle> {
  const host = options.host || '127.0.0.1';
  const requestedPort = typeof options.port === 'number' ? options.port : 0;
  const distPath = path.resolve(options.distDir);

  initDatabase();

  const initialTimer = setTimeout(() => {
    try {
      evaluateBackgroundReorderThresholdMonitor();
    } catch (err) {
      console.error('Initial reorder threshold monitor check failed:', err);
    }
    void evaluateAndDispatchCriticalAlerts().catch((err) => {
      console.error('Initial critical alert monitor check failed:', err);
    });
  }, 3000);
  initialTimer.unref();

  const monitorInterval = setInterval(() => {
    try {
      evaluateBackgroundReorderThresholdMonitor();
    } catch (err) {
      console.error('Reorder threshold monitor check failed:', err);
    }
    void evaluateAndDispatchCriticalAlerts().catch((err) => {
      console.error('Critical alert monitor check failed:', err);
    });
  }, 60_000);
  monitorInterval.unref();

  const app = createApiApp();
  if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(requestedPort, host, () => {
      httpServer.off('error', reject);
      resolve();
    });
  });

  const address = httpServer.address();
  const actualPort = typeof address === 'object' && address ? address.port : requestedPort;
  const url = `http://${host}:${actualPort}`;

  const close = async () => {
    clearTimeout(initialTimer);
    clearInterval(monitorInterval);
    await new Promise<void>((resolve) => {
      httpServer.close(() => resolve());
    });
    closeDatabase();
  };

  return { port: actualPort, url, close };
}
