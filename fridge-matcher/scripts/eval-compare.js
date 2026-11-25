// 实验7：V1 / V2 同一评测集的多批次对照汇总
// 用法：node scripts/eval-compare.js
// 默认读取：
//   V1：data/eval-result-v1.json（三系统首批，取其中 agent）+ data/eval-result-v1-run2.json + run3.json
//   V2：data/eval-result-v2-run1.json + run2.json + run3.json
// 输出：逐例通过次数、每批通过率、总体通过率、平均耗时/tokens/费用（markdown 表格可直接贴进报告）
//
// 设计说明：12 例 × 单批样本太小，真实模型有随机性（同一代码不同批次可能差 2 例），
// 因此不拿单批数字下结论，而是看「3 批 36 次运行」的通过次数与批间波动。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  v1: ['data/eval-result-v1.json', 'data/eval-result-v1-run2.json', 'data/eval-result-v1-run3.json'],
  v2: ['data/eval-result-v2-run1.json', 'data/eval-result-v2-run2.json', 'data/eval-result-v2-run3.json'],
};

function load(file) {
  const p = path.resolve(ROOT, file);
  if (!fs.existsSync(p)) return null;
  const data = JSON.parse(fs.readFileSync(p, 'utf8'));
  const rows = (data.runs || []).filter((r) => r.system === 'agent');
  return { file, data, rows };
}

const batches = { v1: [], v2: [] };
for (const [variant, files] of Object.entries(FILES)) {
  for (const f of files) {
    const b = load(f);
    if (b) batches[variant].push(b);
  }
}

const caseIds = [...new Set(Object.values(batches).flatMap((bs) => bs.flatMap((b) => b.rows.map((r) => r.case_id))))].sort();

console.log(`# 批次文件\n`);
for (const [variant, bs] of Object.entries(batches)) {
  console.log(`${variant}: ${bs.length} 批 → ${bs.map((b) => b.file).join('、') || '无'}`);
}
console.log('');

// 逐例通过次数
console.log(`| 用例 | V1 通过次数 | V2 通过次数 | V1 失败原因（各批） | V2 失败原因（各批） |`);
console.log(`| --- | --- | --- | --- | --- |`);
for (const id of caseIds) {
  const cell = (variant) => {
    const rows = batches[variant].map((b) => b.rows.find((r) => r.case_id === id)).filter(Boolean);
    const pass = rows.filter((r) => r.pass).length;
    return { text: `${pass}/${rows.length}`, fails: rows.filter((r) => !r.pass).map((r) => (r.issues || []).map((i) => i.code).join('/') || r.status) };
  };
  const a = cell('v1');
  const b = cell('v2');
  console.log(`| ${id} | ${a.text} | ${b.text} | ${a.fails.join('；') || '-'} | ${b.fails.join('；') || '-'} |`);
}

// 每批通过率 + 总体
console.log('');
for (const [variant, bs] of Object.entries(batches)) {
  if (!bs.length) continue;
  const perBatch = bs.map((b) => `${b.rows.filter((r) => r.pass).length}/${b.rows.length}`);
  const totalPass = bs.reduce((s, b) => s + b.rows.filter((r) => r.pass).length, 0);
  const totalRuns = bs.reduce((s, b) => s + b.rows.length, 0);
  const avgElapsed = Math.round(bs.reduce((s, b) => s + b.rows.reduce((x, r) => x + (r.elapsed_ms || 0), 0) / b.rows.length, 0) / bs.length);
  const avgTokens = Math.round(bs.reduce((s, b) => s + b.rows.reduce((x, r) => x + (r.tokens || 0), 0) / b.rows.length, 0) / bs.length);
  const avgCost = Number((bs.reduce((s, b) => s + b.rows.reduce((x, r) => x + (r.cost_cny || 0), 0) / b.rows.length, 0) / bs.length).toFixed(6));
  const avgCalls = Number((bs.reduce((s, b) => s + b.rows.reduce((x, r) => x + (r.calls || 0), 0) / b.rows.length, 0) / bs.length).toFixed(1));
  console.log(`${variant}: 每批 ${perBatch.join(' / ')}；合并 ${totalPass}/${totalRuns}（${(totalPass / totalRuns * 100).toFixed(1)}%）；单例均值 耗时 ${avgElapsed}ms、tokens ${avgTokens}、费用 ¥${avgCost}、调用 ${avgCalls} 次`);
}

// 稳定性：3 批结果一致的用例数
console.log('');
for (const [variant, bs] of Object.entries(batches)) {
  if (!bs.length) continue;
  let stable = 0;
  let unstable = [];
  for (const id of caseIds) {
    const rows = bs.map((b) => b.rows.find((r) => r.case_id === id)).filter(Boolean);
    const pass = rows.filter((r) => r.pass).length;
    if (pass === 0 || pass === rows.length) stable += 1;
    else unstable.push(`${id}(${pass}/${rows.length})`);
  }
  console.log(`${variant}: 三批判定一致 ${stable}/${caseIds.length}${unstable.length ? `；波动用例 ${unstable.join('、')}` : ''}`);
}
