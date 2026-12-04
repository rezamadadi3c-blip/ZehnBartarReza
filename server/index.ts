import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { createApiRouter } from './routes.js';
import { getDb } from './db.js';

export async function createAppServer(options?: { dev?: boolean }) {
  // Initialize DB & seed data if first run
  getDb();

  const app = express();
  const httpServer = http.createServer(app);

  app.use(express.json({ limit: '25mb' }));

  // Mount REST API
  app.use('/api', createApiRouter());

  // Direct APK & offline bundle download route with proper MIME headers
  app.get('/downloads/:filename', (req, res, next) => {
    const safeName = path.basename(req.params.filename);
    const filePath = path.resolve(process.cwd(), 'public', 'downloads', safeName);
    if (!fs.existsSync(filePath)) {
      next();
      return;
    }
    if (safeName.endsWith('.apk')) {
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    }
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeName}"`
    );
    res.sendFile(filePath);
  });

  const isProd =
    options?.dev !== undefined
      ? !options.dev
      : process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const clientDir = path.resolve(process.cwd(), 'dist', 'client');
    if (fs.existsSync(clientDir)) {
      app.use(express.static(clientDir));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api')) {
          next();
          return;
        }
        res.sendFile(path.join(clientDir, 'index.html'));
      });
    }
  }

  return { app, httpServer };
}

const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith('server/index.ts') ||
    process.argv[1].endsWith('server/index.js'));

if (isDirectRun) {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '0.0.0.0';
  createAppServer().then(({ httpServer }) => {
    httpServer.listen(port, host, () => {
      console.log(`🧠 Zehn Bartar Server running at http://${host}:${port}`);
    });
  });
}
