# AI冰箱食材寿命匹配器（实验4）

非 AI 业务闭环：录入库存 → 寿命排序 → 规则方案生成 → 补缺清单 → 确认消耗。

## 技术栈

- Node.js（内置 `node:sqlite`、`node:http`，零第三方依赖）
- SQLite 本地文件：`data/fridge.db`
- 静态前端：`public/`

## 启动

```powershell
cd fridge-matcher
npm start
```

浏览器打开 http://localhost:3780

## 样例数据

```powershell
npm run seed
# 或页面点击「加载样例数据」
```

清空/重建：

```powershell
npm run reset-db
npm run seed
```

## 测试

```powershell
npm test
```

## 实验5：LLM、Context 与 RAG（V1 原版 + V2 修改版，已接入真实 API）

- LLM 接口（mock 占位 + 真实 API fetch 调用，千问 qwen-plus）：`src/services/modelClient.js`（配置见 `.env.example`，Key 存 `.env` 不提交）
- Prompt V1 原版 / V2 修改版与上下文工程：`src/services/promptTemplates.js`（默认 V2，可传 version 切换）
- 知识库与切分：`data/knowledge_base.json` + `src/services/knowledgeBase.js`
- 关键词检索（2-gram + BM25）：`src/services/retrieval.js`
- RAG 最小链路与输出校验：`src/services/ragService.js` / `ragGuard.js`

```powershell
npm start                                           # 页面 http://localhost:3780（"料理方案"面板含 AI 问答 RAG 框）
npm run rag -- "冰箱里有青菜和鸡蛋，能做什么菜？"   # 命令行 RAG 演示
npm run rag-compare                                 # 对比测试（默认 V2；--v1 跑原版）
npm run test:rag                                    # RAG 单元测试
```

详细说明见《实验5-LLM-Context-RAG-实现说明.md》。

## 实验6：工具调用、Agent 与 Harness（已接入真实 API）

- 工具注册表与参数校验：`src/services/tools.js`（`query_inventory` / `search_recipe` / `mark_consumed`，写操作须确认）
- Agent 提示词与输出解析：`src/services/agent.js`
- 运行时循环与结果复核：`src/services/harness.js`（`runAgentTask` / `checkSuccess` S1~S7）
- 运行日志：`logs/agent-<task_id>.json`

```powershell
npm run agent -- "用冰箱里的临期食材做今晚的菜，并记录消耗"   # CLI 闭环演示
npm run tool-demo                                            # 工具直测
npm run test:agent                                           # Agent/Harness 测试
```

## 实验7：核心 AI 能力原型与评测（V1 初版 + V2 修订版开关）

- 集中配置（模型名、Prompt 版本、参数、V1/V2 开关、费用口径）：`src/config/aiConfig.js`
- 统一评测集（12 例 / 6 场景，相对日期可复现）：`data/eval-set.json`
- 评测执行器（同一批输入对比 rule / llm / agent）：`scripts/eval.js`
- 人工判断列填充：`scripts/annotate-human-judge.js`
- 多批次汇总（V1/V2 逐例通过次数、均值、稳定性）：`scripts/eval-compare.js`
- 评测结果：`data/eval-result-v1.json`（三系统代表批，含 `runs[].human_judge`）+ `-run2/-run3.json`；`data/eval-result-v2-run1/-run2/-run3.json`（`run1` 含人工判断）

```powershell
# V1 三系统同批 + 追加两批（agent）
npm run eval -- --systems=rule,llm,agent --variant=v1 --out=data/eval-result-v1.json
node scripts/annotate-human-judge.js data/eval-result-v1.json
npm run eval -- --systems=agent --variant=v1 --out=data/eval-result-v1-run2.json
npm run eval -- --systems=agent --variant=v1 --out=data/eval-result-v1-run3.json

# V2 三批 + 人工判断
npm run eval -- --systems=agent --variant=v2 --out=data/eval-result-v2-run1.json
node scripts/annotate-human-judge.js data/eval-result-v2-run1.json
npm run eval -- --systems=agent --variant=v2 --out=data/eval-result-v2-run2.json
npm run eval -- --systems=agent --variant=v2 --out=data/eval-result-v2-run3.json

# 汇总 V1/V2（3 批 × 12 例）
node scripts/eval-compare.js
```

评测使用独立库 `data/eval-fridge.db`（每个用例前重建库存与偏好），不影响主库 `data/fridge.db`。真实模型有随机性，单批 12 例的通过数会在 9~12 之间波动，结论以 3 批合并的 36 次运行为准。V2 相对 V1 的 5 项改动：工具结果缓存、S7 时间预算、单食材放宽（提示词第 11 条）、S8 份量与临期一致、步数预算 8→10（`VARIANTS` 中可逐项开关）。

## 目录职责

| 路径 | 职责 |
| --- | --- |
| `public/` | 页面与前端交互 |
| `src/routes/` | HTTP 接口 |
| `src/services/` | 库存、偏好、寿命规则、方案生成 |
| `src/db.js` | SQLite 初始化 |
| `data/sample-seed.json` | 可复现样例 |
| `logs/app.log` | 请求与业务日志 |
