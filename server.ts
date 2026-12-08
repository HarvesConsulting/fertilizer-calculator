import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  handleParseUrlRequest,
  handlePriceApiStatusRequest,
  handleSearchWebRequest,
} from './server/priceApiHandlers.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const port = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '512kb' }));

  app.get('/api/prices/status', (req, res) => {
    handlePriceApiStatusRequest(req, res, 'express');
  });

  // Parse fertilizer price(s) from a user-provided supplier/marketplace URL
  app.post('/api/prices/parse-url', async (req, res) => {
    await handleParseUrlRequest(req, res);
  });

  // Search live fertilizer prices across Ukrainian agro web resources
  app.post('/api/prices/search-web', async (req, res) => {
    await handleSearchWebRequest(req, res);
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
