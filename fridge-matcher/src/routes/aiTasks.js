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

/**
 * AI 任务接口（实验8 2.1）
 * 统一前缀 /api/ai/tasks；创建返回 202（后台执行），其余同步返回当前任务快照。
 */
export function registerAiTaskRoutes(app) {
  // 创建任务：{ question, request_id?, mock?, variant? }
  app.post('/api/ai/tasks', async (req, res) => {
    const body = (await req.json()) || {};
    const task = createTask({
      question: body.question,
      requestId: body.request_id,
      mock: body.mock || null,
      variant: body.variant || 'v2',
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
