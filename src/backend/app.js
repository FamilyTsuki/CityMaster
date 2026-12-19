import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import compression from 'compression';
import { ROOT_DIR, PUBLIC_DIR, UPLOADS_DIR } from './config/paths.js';
import { configureHelmet, globalRateLimiter } from './middleware/security.js';
import {
  renderIndexHtml,
  renderRobots,
  renderSitemap,
  resolvePage,
} from './services/SeoService.js';

import authRoutes from './routes/auth.routes.js';
import scoreRoutes from './routes/scores.routes.js';
import overpassRoutes from './routes/overpass.routes.js';
import profileRoutes from './routes/profile.routes.js';
import citiesRoutes from './routes/cities.routes.js';
import gameRoutes from './routes/game.routes.js';
import adminRoutes from './routes/admin.routes.js';
import roomRoutes from './routes/room.routes.js';
import moderationRoutes from './routes/moderation.routes.js';
import reportsRoutes from './routes/reports.routes.js';
import editsRoutes from './routes/edits.routes.js';

export function createApp() {
  const app = express();

  if (process.env.TRUST_PROXY) {
    const hops = Number(process.env.TRUST_PROXY);
    app.set('trust proxy', Number.isInteger(hops) ? hops : process.env.TRUST_PROXY);
  }

  app.use(configureHelmet());
  app.use(globalRateLimiter);

  const corsOrigins = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.use(cors({ origin: corsOrigins.length > 0 ? corsOrigins : false }));
  app.use(express.json());

  app.use(compression());
  app.use(
    express.static(PUBLIC_DIR, {
      index: false,
      setHeaders: (res, filepath) => {
        if (filepath.endsWith('sw.js')) {
          res.setHeader('Service-Worker-Allowed', '/');
          res.setHeader(
            'Cache-Control',
            'no-store, no-cache, must-revalidate, proxy-revalidate',
          );
        } else if (
          filepath.endsWith('.html') ||
          filepath.endsWith('manifest.json')
        ) {
          res.setHeader(
            'Cache-Control',
            'no-store, no-cache, must-revalidate, proxy-revalidate',
          );
        } else if (
          filepath.endsWith('.css') ||
          filepath.endsWith('.js') ||
          filepath.endsWith('.json')
        ) {
          res.setHeader('Cache-Control', 'no-cache');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=86400');
        }
      },
    }),
  );
  app.use(
    '/src',
    (req, res, next) => {
      if (req.path.startsWith('/backend') || req.path.includes('..')) {
        return res.status(403).json({ error: 'Access denied' });
      }
      res.setHeader('Cache-Control', 'no-cache');
      next();
    },
    express.static(path.join(ROOT_DIR, 'src')),
  );
  app.get('/vendor/turf.min.js', (req, res) => {
    res.sendFile(path.join(ROOT_DIR, 'node_modules/@turf/turf/turf.min.js'), {
      maxAge: '7d',
    });
  });
  const vendorStatic = (dir) => [
    express.static(path.join(ROOT_DIR, 'node_modules', dir), { maxAge: '7d' }),
    (req, res) => res.sendStatus(404),
  ];
  app.use('/vendor/leaflet', vendorStatic('leaflet/dist'));
  app.use(
    '/vendor/fonts/bricolage-grotesque',
    vendorStatic('@fontsource-variable/bricolage-grotesque/files'),
  );
  app.use(
    '/vendor/fonts/jetbrains-mono',
    vendorStatic('@fontsource/jetbrains-mono/files'),
  );
  app.use(
    '/vendor/fonts/plus-jakarta-sans',
    vendorStatic('@fontsource/plus-jakarta-sans/files'),
  );
  app.use(
    '/uploads',
    express.static(UPLOADS_DIR, {
      maxAge: '1d',
    }),
  );

  app.use('/api', authRoutes);
  app.use('/api/scores', scoreRoutes);
  app.use('/api/overpass', overpassRoutes);
  app.use('/api/profile', profileRoutes);
  app.use('/api/cities', citiesRoutes);
  app.use('/api/game', gameRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/rooms', roomRoutes);
  app.use('/api/reports', reportsRoutes);
  app.use('/api/moderation', moderationRoutes);
  app.use('/api/edits', editsRoutes);

  app.get('/api/version', (req, res) => {
    try {
      const pkg = JSON.parse(
        fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'),
      );
      res.json({ version: pkg.version });
    } catch (err) {
      console.error('Unable to read package.json:', err);
      res.json({ version: 'unknown' });
    }
  });

  app.get('/api/changelog', (req, res) => {
    try {
      const changelogPath = path.join(ROOT_DIR, 'CHANGELOG.md');
      if (fs.existsSync(changelogPath)) {
        const content = fs.readFileSync(changelogPath, 'utf8');
        return res.type('text/plain; charset=utf-8').send(content);
      }
      res.status(404).json({ error: 'Changelog not found' });
    } catch (err) {
      console.error('Unable to read CHANGELOG.md:', err);
      res.status(500).json({ error: 'Failed to read changelog' });
    }
  });

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  app.get('/robots.txt', (req, res) => {
    res.type('text/plain; charset=utf-8').send(renderRobots());
  });

  app.get('/sitemap.xml', (req, res) => {
    res.type('application/xml; charset=utf-8').send(renderSitemap());
  });

  app.get(/^(?!\/api).*/, (req, res) => {
    if (path.extname(req.path)) {
      return res.sendStatus(404);
    }
    const page = resolvePage(req.path, req.query);
    res.setHeader(
      'Cache-Control',
      'no-store, no-cache, must-revalidate, proxy-revalidate',
    );
    res.status(page.route ? 200 : 404).type('html').send(renderIndexHtml(page));
  });

  return app;
}
