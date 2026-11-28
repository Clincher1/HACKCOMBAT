import { handleWeeklyGoalAction } from '../_lib/gameEngine';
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
 * v2.0 (пакет E): сбор награды за недельную цель.
 *
 * Клиент присылает только индекс цели на доске (0–2). Таргет, прогресс, награда
 * и предмет за полный сбор недели живут на сервере; ключ недели сервер считает
 * сам (UTC+3, сброс в понедельник), поэтому старый индекс с прошлой недели
 * награду не даст.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (!enforceHttpSecurity(req, res)) return;
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
  }
  try {
    const body = await readJsonBody<{
      action?: 'claim';
      goalIndex?: number;
      clicks?: number;
      initData?: string;
    }>(req);
    const user = authenticateRequest(req, body);
    if (body.action !== 'claim') {
      return sendJson(res, 400, { ok: false, error: 'Valid weekly goal action is required' });
    }
    const goalIndex = Number(body.goalIndex);
    if (!Number.isInteger(goalIndex) || goalIndex < 0 || goalIndex > 2) {
      return sendJson(res, 400, { ok: false, error: 'Weekly goal index must be 0, 1 or 2' });
    }
    const result = await handleWeeklyGoalAction(user, goalIndex, sanitizeClicks(body.clicks));
    return sendJson(res, 200, result);
  } catch (err) {
    return sendJson(res, 400, {
      ok: false,
      error: err instanceof Error ? err.message : 'Weekly goal action failed',
    });
  }
}
