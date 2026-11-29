import { sendJson, type ApiRequest, type ApiResponse } from './_lib/http';
import base from './_routes/base';
import boosters from './_routes/boosters';
import buyCard from './_routes/buy-card';
import click from './_routes/click';
import contracts from './_routes/contracts';
import daily from './_routes/daily';
import dailyGoals from './_routes/daily-goals';
import weeklyGoals from './_routes/weekly-goals';
import dailyIncident from './_routes/daily-incident';
import dailyTasks from './_routes/daily-tasks';
import donate from './_routes/donate';
import hacks from './_routes/hacks';
import hire from './_routes/hire';
import init from './_routes/init';
import inventory from './_routes/inventory';
import lollipop from './_routes/lollipop';
import leaderboard from './_routes/leaderboard';
import missions from './_routes/missions';
import modules from './_routes/modules';
import pets from './_routes/pets';
import ping from './_routes/ping';
import profile from './_routes/profile';
import prestige from './_routes/prestige';
import referral from './_routes/referral';
import retention from './_routes/retention';
import seasonEvent from './_routes/season-event';
import skin from './_routes/skin';
import story from './_routes/story';
import telegram from './_routes/telegram';
import tier from './_routes/tier';
import track from './_routes/track';

type Handler = (req: ApiRequest, res: ApiResponse) => Promise<void> | void;

/**
 * Единый диспетчер /api/*.
 *
 * Зачем: Vercel Hobby разрешает максимум 12 Serverless Functions на деплой,
 * а игровых роутов 15. Поэтому все они живут в api/_routes/* (папка с «_»
 * не считается функциями), а наружу выставлен ровно один catch-all —
 * api/[...path].ts. Он же используется dev-сервером Vite.
 *
 * URL внутри функции остаётся исходным (/api/click), поэтому хендлеры
 * и их Origin/rate-limit проверки работают без изменений.
 */
const routes: Record<string, Handler> = {
  base,
  boosters,
  'buy-card': buyCard,
  click,
  contracts,
  daily,
  'daily-goals': dailyGoals,
  'weekly-goals': weeklyGoals,
  'daily-incident': dailyIncident,
  'daily-tasks': dailyTasks,
  donate,
  hacks,
  hire,
  init,
  inventory,
  leaderboard,
  lollipop,
  missions,
  modules,
  pets,
  ping,
  profile,
  prestige,
  referral,
  retention,
  'season-event': seasonEvent,
  skin,
  story,
  telegram,
  tier,
  track,
};

export const ROUTE_NAMES = Object.keys(routes);

function pathFromUrl(rawUrl: string): string {
  return rawUrl
    .split('?')[0]
    .replace(/^\/api\/?/, '')
    .replace(/\/+$/, '');
}

export async function dispatchApiRequest(req: ApiRequest, res: ApiResponse): Promise<void> {
  const rawUrl = String(req.url || '');
  let name = pathFromUrl(rawUrl);

  // Страховка: если платформа отдала параметры catch-all в query, а url переписала
  if (!routes[name]) {
    const q = req.query?.path;
    const alt = Array.isArray(q) ? q.join('/') : typeof q === 'string' ? q : '';
    if (alt && routes[alt]) name = alt;
  }

  const handler = routes[name];
  if (!handler) {
    sendJson(res, 404, { ok: false, error: `Неизвестный маршрут: /api/${name || ''}` });
    return;
  }

  await handler(req, res);
}
