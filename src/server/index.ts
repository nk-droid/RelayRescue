import { serve } from '@hono/node-server';
import { createServer, getServerPort } from '@devvit/web/server';
import { createApp } from './app.ts';

serve({
  fetch: createApp().fetch,
  createServer,
  port: getServerPort(),
});
