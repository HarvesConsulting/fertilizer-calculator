import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parsePricesFromUrl,
  PriceParserError,
  searchFertilizerPricesOnWeb,
  type CatalogPromptEntry,
  type SearchPriceQuery,
} from './server/priceParser.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const port = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '512kb' }));

  // Parse fertilizer price(s) from a user-provided supplier/marketplace URL
  app.post('/api/prices/parse-url', async (req, res) => {
    try {
      const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      if (!url || url.length > 2048) {
        res.status(400).json({ error: 'Вкажіть коректне посилання (URL) на сторінку товару або прайс.' });
        return;
      }

      const rawCatalog = Array.isArray(req.body?.catalog) ? req.body.catalog : [];
      const catalog: CatalogPromptEntry[] = rawCatalog
        .slice(0, 100)
        .filter((c: any) => typeof c?.id === 'string' && typeof c?.name === 'string')
        .map((c: any) => ({ id: c.id.slice(0, 80), name: c.name.slice(0, 160) }));

      const result = await parsePricesFromUrl(url, catalog);
      res.json(result);
    } catch (err) {
      if (err instanceof PriceParserError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('Error in /api/prices/parse-url:', err);
      res.status(500).json({ error: 'Не вдалося обробити веб-сторінку. Спробуйте ще раз або введіть ціну вручну.' });
    }
  });

  // Search live fertilizer prices across Ukrainian agro web resources
  app.post('/api/prices/search-web', async (req, res) => {
    try {
      const rawQueries = Array.isArray(req.body?.queries) ? req.body.queries : [];
      const queries: SearchPriceQuery[] = rawQueries
        .slice(0, 10)
        .filter((q: any) => typeof q?.fertilizerId === 'string' && typeof q?.name === 'string' && q.name.trim())
        .map((q: any) => ({
          fertilizerId: q.fertilizerId.slice(0, 80),
          name: q.name.trim().slice(0, 160),
        }));

      if (queries.length === 0) {
        res.status(400).json({ error: 'Оберіть хоча б одне добриво для пошуку цін.' });
        return;
      }

      const region = typeof req.body?.region === 'string' && req.body.region.trim()
        ? req.body.region.trim().slice(0, 80)
        : 'Україна';

      const result = await searchFertilizerPricesOnWeb(queries, region);
      res.json(result);
    } catch (err) {
      if (err instanceof PriceParserError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error('Error in /api/prices/search-web:', err);
      res.status(500).json({ error: 'Не вдалося виконати веб-пошук цін. Спробуйте ще раз або введіть ціну вручну.' });
    }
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
