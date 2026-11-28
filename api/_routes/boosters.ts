import { handleBoosterPurchase } from '../_lib/gameEngine';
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
 * v1.9: «Три бустера дня» — покупка бустера за чипы.
 *
 * Клиент присылает ТОЛЬКО ключ бустера. Цена (по порядку покупки), проверка
 * лимита 3/сутки, списание чипов и выдача эффекта — на сервере. Клиент не может
 * ни выбрать себе цену, ни купить четвёртый бустер, ни повторить тип.
 */
export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (!enforceHttpSecurity(req, res)) return;
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
  }
  try {
    const body = await readJsonBody<{
      action?: 'buy';
      boosterKey?: string;
      clicks?: number;
      initData?: string;
    }>(req);
    const user = authenticateRequest(req, body);
    if (body.action !== 'buy') {
      return sendJson(res, 400, { ok: false, error: 'Valid booster action is required' });
    }
    const boosterKey = typeof body.boosterKey === 'string' ? body.boosterKey.slice(0, 60) : '';
    if (!boosterKey) {
      return sendJson(res, 400, { ok: false, error: 'Не указан бустер' });
    }
    const result = await handleBoosterPurchase(user, boosterKey, sanitizeClicks(body.clicks));
    return sendJson(res, 200, result);
  } catch (err) {
    return sendJson(res, 400, {
      ok: false,
      error: err instanceof Error ? err.message : 'Booster purchase failed',
    });
  }
}
