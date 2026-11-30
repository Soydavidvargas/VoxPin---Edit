import express from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createAuthMiddleware } from './authApiPlugin';
import { createWompiMiddleware } from './wompiPlugin';

const dist = path.resolve('dist');
const indexFile = path.join(dist, 'index.html');
if (!existsSync(indexFile)) {
  console.error('Compila la aplicación con npm run build antes de iniciar el servidor.');
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use(createAuthMiddleware());
app.use(createWompiMiddleware());
app.use('/api', (_req, res) => {
  res.status(404).json({ success: false, error: 'Ruta de API no disponible.' });
});
app.use(express.static(dist, { index: false }));
app.get('*', (req, res, next) => {
  if (!req.accepts('html') || path.extname(req.path)) return next();
  res.sendFile(indexFile);
});

const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
app.listen(port, host, () => console.log(`Votality en http://${host}:${port}`));
