import { Hono } from 'hono';
import type { Deps } from './deps.ts';
import { createApi } from './routes/api.ts';
import { createInternal } from './routes/internal.ts';

export const createApp = (deps: Deps): Hono => {
  const app = new Hono();
  app.route('/api', createApi(deps));
  app.route('/internal', createInternal(deps));
  return app;
};
