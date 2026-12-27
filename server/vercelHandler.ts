import type { IncomingMessage, ServerResponse } from 'node:http';
import { getApiApp } from '../server.ts';

export function handleVercelApi(req: IncomingMessage, res: ServerResponse): void {
  void getApiApp()
    .then(app => app(req as never, res as never))
    .catch(error => {
      console.error('Vercel API failed to initialize:', error);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ message: 'Une erreur serveur est survenue.' }));
      }
    });
}
