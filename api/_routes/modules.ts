import { handleSetModuleEnabled } from '../_lib/gameEngine';
import {
  authenticateRequest,
  enforceHttpSecurity,
  readJsonBody,
  sanitizeClicks,
  sendJson,
  type ApiRequest,
  type ApiResponse,
} from '../_lib/http';

/**
 * v2.2: включить/выключить модуль (флаг CPU_UPKEEP_V1).
 *
 * Тело: { cardKey: string, enabled: boolean, clicks?: number }.
 * Ответ — обычный sync-снимок: клиенту не нужен отдельный формат, а хвост
 * неотправленных кликов приезжает тем же запросом, что и у покупки.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (!enforceHttpSecurity(req, res)) return;
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
  }
  try {
    const body = await readJsonBody<{
      cardKey?: string;
      enabled?: boolean;
      clicks?: number;
      initData?: string;
    }>(req);
    const user = authenticateRequest(req, body);
    if (!body.cardKey || typeof body.cardKey !== 'string') {
      return sendJson(res, 400, { ok: false, error: 'cardKey is required' });
    }
    if (typeof body.enabled !== 'boolean') {
      return sendJson(res, 400, { ok: false, error: 'enabled must be a boolean' });
    }
    const result = await handleSetModuleEnabled(
      user,
      body.cardKey.slice(0, 64),
      body.enabled,
      sanitizeClicks(body.clicks)
    );
    return sendJson(res, 200, result);
  } catch (err) {
    return sendJson(res, 400, {
      ok: false,
      error: err instanceof Error ? err.message : 'Module toggle failed',
    });
  }
}
