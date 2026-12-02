import { serve } from '@hono/node-server';
import { createServer, getServerPort } from '@devvit/web/server';
import { createApp } from './app.ts';
import { devvitDeps } from './devvit.ts';

serve({
  fetch: createApp(devvitDeps).fetch,
  createServer,
  port: getServerPort(),
});
