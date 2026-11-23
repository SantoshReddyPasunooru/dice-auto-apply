import cors from 'cors';
import express from 'express';
import { attachAuth, errorHandler, notFound } from './middleware/http.js';
import api from './routes/api.js';

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', attachAuth, api);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
