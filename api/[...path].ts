import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleVercelApi } from '../server/vercelHandler.ts';

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  handleVercelApi(req, res);
}
