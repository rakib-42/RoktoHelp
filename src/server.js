require('dotenv').config();
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { getDb } = require('./db');
const { seedDatabase } = require('./db/seed');
const { createApiRouter } = require('./routes/api');
const { apiLimiter } = require('./middleware/rateLimits');
const { processEscalationsAndExpiries } = require('./services/alertService');
const { sweepNoResponses } = require('./services/penaltyService');

function validateProductionEnv() {
  if (process.env.NODE_ENV !== 'production') return;
  const missing = [];
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.startsWith('replace-with-')) {
    missing.push('JWT_SECRET');
  }
  if (!process.env.TOKEN_HMAC_SECRET || process.env.TOKEN_HMAC_SECRET.startsWith('replace-with-')) {
    missing.push('TOKEN_HMAC_SECRET');
  }
  if (!process.env.ENCRYPTION_KEY || !/^[0-9a-fA-F]{64}$/.test(process.env.ENCRYPTION_KEY)) {
    missing.push('ENCRYPTION_KEY (64 hex chars)');
  }
  if (missing.length) {
    throw new Error(`Missing or invalid production environment variables: ${missing.join(', ')}`);
  }
}

function createApp(customDbPath = null) {
  validateProductionEnv();
  const db = getDb(customDbPath);
  seedDatabase(db);

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", 'https://cdn.jsdelivr.net'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com'],
          imgSrc: [
            "'self'",
            'data:',
            'blob:',
            'https://tile.openstreetmap.org',
            'https://a.tile.openstreetmap.org',
            'https://b.tile.openstreetmap.org',
            'https://c.tile.openstreetmap.org',
            'https://*.basemaps.cartocdn.com',
            'https://mt0.google.com',
            'https://mt1.google.com',
            'https://mt2.google.com',
            'https://mt3.google.com',
            'https://maps.googleapis.com',
            'https://maps.gstatic.com',
          ],
          connectSrc: ["'self'", 'https://*.supabase.co', 'wss://*.supabase.co', 'https://maps.googleapis.com'],
        },
      },
    })
  );

  app.use(cors());
  app.use(express.json({ limit: '256kb' }));
  app.use('/api/v1', apiLimiter, createApiRouter(db));

  // Serve Leaflet from node_modules so tiles/map work without CDN
  const leafletDist = path.join(__dirname, '..', 'node_modules', 'leaflet', 'dist');
  app.use('/lib/leaflet', express.static(leafletDist));

  const publicDir = path.join(__dirname, '..', 'public');
  app.use(express.static(publicDir));

  // SPA fallback
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    return res.sendFile(path.join(publicDir, 'index.html'));
  });

  // Global error handler — never leaks stack traces to client
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    const payload = { error: err.message || 'Internal server error' };
    if (err.existingRequestId) payload.existingRequestId = err.existingRequestId;
    if (status >= 500) {
      console.error('[RoktoHelp Error]', err.message);
    }
    res.status(status).json(payload);
  });

  return { app, db };
}

if (require.main === module) {
  const { app, db } = createApp();
  const port = Number(process.env.PORT) || 3000;

  const server = app.listen(port, () => {
    console.log(`RoktoHelp running at http://localhost:${port}`);
  });

  const sweepTimer = setInterval(() => {
    try {
      processEscalationsAndExpiries(db);
      sweepNoResponses(db);
    } catch (err) {
      console.error('[Scheduler Error]', err.message);
    }
  }, 60 * 1000);
  sweepTimer.unref();

  process.on('SIGTERM', () => {
    clearInterval(sweepTimer);
    server.close();
  });
}

module.exports = { createApp };
