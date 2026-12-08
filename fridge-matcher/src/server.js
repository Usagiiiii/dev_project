import { createApp } from './miniHttp.js';
import { getDb, getDbPath } from './db.js';
import { requestLogger, log } from './middleware/logger.js';
import { errorHandler } from './middleware/errorHandler.js';
import { registerIngredientRoutes } from './routes/ingredients.js';
import { registerPreferenceRoutes } from './routes/preferences.js';
import { registerPlanRoutes } from './routes/plans.js';
import { registerRagRoutes } from './routes/rag.js';
import { registerAiTaskRoutes } from './routes/aiTasks.js';
import { recoverStaleTasks, pruneTasks } from './services/aiTaskService.js';
import { seedFromFile } from '../scripts/seed.js';
import { clearAllIngredients } from './services/inventoryService.js';

const PORT = Number(process.env.PORT || 3780);

getDb();
// 启动即回收上次进程残留的 queued/running 任务（实验8 2.3 状态持久化）
recoverStaleTasks();
// 终态任务只保留最近 100 条（实验8 2.3 数据保存与清理）
pruneTasks();

const app = createApp();
app.useRequest(requestLogger);
app.useError(errorHandler);

registerIngredientRoutes(app);
registerPreferenceRoutes(app);
registerPlanRoutes(app);
registerRagRoutes(app);
registerAiTaskRoutes(app);

app.get('/api/health', (_req, res) => {
  // 只回报服务名与文件名，不暴露绝对路径（避免泄露本机目录结构）
  res.json({
    ok: true,
    service: 'fridge-matcher',
    db_file: 'fridge.db',
    log_file: 'logs/app.log',
  });
});

app.post('/api/dev/seed', (_req, res) => {
  const count = seedFromFile();
  res.json({ ok: true, count });
});

app.post('/api/dev/clear', (_req, res) => {
  clearAllIngredients();
  res.json({ ok: true });
});

app.listen(PORT, () => {
  log('info', 'server_started', { port: PORT, db: getDbPath() });
  console.log(`fridge-matcher running at http://127.0.0.1:${PORT}`);
}, process.env.HOST || '127.0.0.1');
