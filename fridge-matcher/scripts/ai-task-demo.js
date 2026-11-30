/**
 * 实验8 演示脚本：从命令行走一遍「提交 AI 任务 → 轮询状态 → 展示结果 → 采纳」的真实流程。
 * 目的：在没有浏览器时也能演示集成后的完整链路，并作为报告截图的取证工具。
 *
 * 用法：
 *   node scripts/ai-task-demo.js "用冰箱里的临期食材做今晚的菜，清淡一点"
 *   node scripts/ai-task-demo.js "任务" --variant=v1          # 对比实验7 V1 版本
 *   node scripts/ai-task-demo.js "任务" --mock=ok            # 离线 mock（课堂演示不依赖网络）
 *   node scripts/ai-task-demo.js "任务" --cancel-after=1500  # 1.5 秒后取消，观察迟到结果留档
 *   node scripts/ai-task-demo.js "任务" --accept             # 生成成功后立即采纳并扣库存
 *   --server=http://localhost:3790 指定服务地址（默认 3780）
 */
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const question = args.find((a) => !a.startsWith('--')) || '用冰箱里的临期食材做今晚的菜，清淡一点';
const opt = (name, fallback = null) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split('=').slice(1).join('=') : fallback;
};
const flag = (name) => args.includes(`--${name}`);

const SERVER = opt('server', `http://localhost:${process.env.PORT || 3780}`).replace(/\/$/, '');
const MOCK = opt('mock', null);
const VARIANT = opt('variant', 'v2');
const CANCEL_AFTER = Number(opt('cancel-after', 0));

const rid = `demo-${Date.now()}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, pathname, body) {
  const res = await fetch(`${SERVER}${pathname}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    const err = new Error(data?.error?.message || `HTTP ${res.status}`);
    err.code = data?.error?.code;
    err.status = res.status;
    throw err;
  }
  return data.data;
}

function printTask(task, { elapsedSinceStart } = {}) {
  const metaLine = `状态=${task.status} · 版本=${task.variant} · 耗时=${task.result?.elapsed_ms ?? '…'}ms · tokens=${task.usage?.total_tokens ?? 0} · 模型=${task.model || '…'}`;
  console.log(`\n[任务] ${task.id}  ${metaLine}`);
  if (elapsedSinceStart !== undefined) console.log(`[等待] ${(elapsedSinceStart / 1000).toFixed(1)}s`);
  if (task.status === 'succeeded' && task.result) {
    const r = task.result;
    console.log(`[方案] ${r.title}（${r.servings ?? '?'} 人份，约 ${r.cooking_minutes ?? '?'} 分钟）`);
    console.log(`[依据] ${r.reason || '—'}`);
    console.log(`[消耗] ${(r.used_items || []).map((u) => `${u.name} ${u.quantity}${u.unit}`).join('、')}`);
    console.log(`[步骤] ${(r.steps || []).map((s, i) => `${i + 1}. ${s}`).join(' ')}`);
    if (r.references?.length) console.log(`[引用] ${r.references.join('、')}`);
    console.log(`[日志] ${r.log_path || '—'}（步骤 ${r.total_steps} 次）`);
  }
  if (task.status === 'failed') {
    console.log(`[失败] ${task.error.code}：${task.error.message}`);
    console.log(`[建议] 可重试=${task.error.retryable}，降级动作=${task.error.fallback}`);
    if (task.issues?.length) console.log(`[复核] ${task.issues.map((i) => `[${i.code}] ${i.message}`).join('；')}`);
  }
  if (task.status === 'cancelled' || task.status === 'dismissed') {
    console.log(`[状态] ${task.status === 'cancelled' ? '已取消' : '已放弃'}${task.late_result ? '（存在迟到结果留档）' : ''}`);
  }
}

async function main() {
  console.log(`服务：${SERVER}`);
  console.log(`任务：${question}`);
  console.log(`选项：variant=${VARIANT} mock=${MOCK || '无（走真实模型）'}`);
  const health = await fetch(`${SERVER}/api/health`).then((r) => r.json());
  console.log(`健康检查：${health.ok ? 'ok' : 'fail'} · 库=${health.db}`);

  const created = await call('POST', '/api/ai/tasks', {
    question,
    request_id: rid,
    variant: VARIANT,
    mock: MOCK || undefined,
  });
  console.log(`已提交：${created.id}（${created.status}）`);

  const started = Date.now();
  let cancelled = false;
  for (let i = 0; i < 600; i += 1) {
    if (CANCEL_AFTER > 0 && !cancelled && Date.now() - started >= CANCEL_AFTER) {
      cancelled = true;
      const res = await call('POST', `/api/ai/tasks/${created.id}/cancel`, {});
      console.log(`\n[取消] ${res.note}`);
    }
    const task = await call('GET', `/api/ai/tasks/${created.id}`);
    const elapsed = Date.now() - started;
    process.stdout.write(`\r  ${task.status}  ${(elapsed / 1000).toFixed(1)}s   `);
    if (task.status !== 'queued' && task.status !== 'running') {
      printTask(task, { elapsedSinceStart: elapsed });
      if (flag('accept') && task.status === 'succeeded') {
        const accepted = await call('POST', `/api/ai/tasks/${created.id}/accept`, { consume: true });
        console.log(`\n[采纳] 已生成计划 #${accepted.plan.id}，库存扣减完成`);
        console.log(`[库存] ${accepted.inventory.map((i) => `${i.name} ${i.quantity}${i.unit}`).join('、')}`);
      }
      return;
    }
    await sleep(500);
  }
  console.log('\n超时未结束，请检查服务与模型配置');
}

main().catch((err) => {
  console.error(`\n执行失败：${err.code || ''} ${err.message}`);
  if (err.code === 'ECONNREFUSED' || err.message.includes('fetch failed')) {
    console.error('请先启动服务：npm start（或 node src/server.js）');
  }
  process.exitCode = 1;
});
