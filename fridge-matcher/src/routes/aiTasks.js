import {
  createTask,
  getTask,
  listTasks,
  cancelTask,
  retryTask,
  acceptTask,
  updateTaskResult,
  dismissTask,
} from '../services/aiTaskService.js';
import { checkRateLimit } from '../services/rateLimit.js';
import { AppError } from '../middleware/errorHandler.js';

/**
 * AI 任务接口（实验8 2.1）
 * 统一前缀 /api/ai/tasks；创建返回 202（后台执行），其余同步返回当前任务快照。
 * 实验10：创建接口加频控（默认 20 次/分钟/IP），variant 交给服务层白名单校验，
 * 不再在路由层硬编码 'v2'（否则会绕过 aiConfig 的默认版本）。
 */
export function registerAiTaskRoutes(app) {
  // 创建任务：{ question, request_id?, mock?, variant? }
  app.post('/api/ai/tasks', async (req, res) => {
    const body = (await req.json()) || {};
    const rl = checkRateLimit(`ai_task:${req.ip || 'unknown'}`, {
      limit: Number(process.env.AI_RATE_LIMIT_MAX || 20),
      windowMs: 60_000,
    });
    if (!rl.allowed) {
      throw new AppError(429, 'RATE_LIMITED', `提交过于频繁，请 ${Math.ceil(rl.retryAfterMs / 1000)} 秒后再试`);
    }
    const task = createTask({
      question: body.question,
      requestId: body.request_id,
      mock: body.mock || null,
      variant: body.variant,
    });
    res.status(202).json({ ok: true, data: task });
  });

  // 列表（页面刷新后恢复；默认 10 条）
  app.get('/api/ai/tasks', (req, res) => {
    const limit = Number(req.query?.limit);
    res.json({ ok: true, data: listTasks({ limit: Number.isFinite(limit) ? limit : 10 }) });
  });

  app.get('/api/ai/tasks/:id', (req, res) => {
    res.json({ ok: true, data: getTask(req.params.id) });
  });

  app.post('/api/ai/tasks/:id/cancel', (req, res) => {
    res.json({ ok: true, data: cancelTask(req.params.id) });
  });

  app.post('/api/ai/tasks/:id/retry', async (req, res) => {
    const body = (await req.json()) || {};
    res.status(202).json({ ok: true, data: retryTask(req.params.id, body) });
  });

  app.post('/api/ai/tasks/:id/accept', async (req, res) => {
    const body = (await req.json()) || {};
    const consume = body.consume === undefined ? true : !!body.consume;
    res.json({ ok: true, data: acceptTask(req.params.id, { consume }) });
  });

  app.patch('/api/ai/tasks/:id', async (req, res) => {
    const body = (await req.json()) || {};
    res.json({ ok: true, data: updateTaskResult(req.params.id, body) });
  });

  app.post('/api/ai/tasks/:id/dismiss', (req, res) => {
    res.json({ ok: true, data: dismissTask(req.params.id) });
  });
}
