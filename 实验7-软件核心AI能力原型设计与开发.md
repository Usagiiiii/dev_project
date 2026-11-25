# 实验7：个人软件核心AI能力原型设计与开发

## 学习通提交说明

- **提交平台：** 只向学习通对应的作业上传一份PDF文件。
- **文件命名：** 班级-学号-姓名-实验7-个人软件核心AI能力原型设计与开发.pdf。
- **PDF内容：** 核心AI能力说明、可运行原型、测试集与基线对比、两周迭代、阶段演示和实验小结，附仓库链接与Commit。
- **截止时间：** 以学习通作业设置为准。

## 1. 实验目的

- 围绕个人软件的核心价值，根据实际需要选择LLM、RAG、工具调用或Agent/Harness，形成端到端AI原型。
- 用输入输出要求、代表性样例和适合本项目的指标判断原型是否真正解决用户问题。
- 通过两周迭代形成可演示、可测试、可继续集成的核心AI能力。

## 2. 实验内容

### 2.1 核心价值与AI用例

- 说明原型面向哪类用户、在什么时刻被调用、相比基础功能带来什么可观察价值。
- 提出价值假设和成功标准，例如任务能否完成、结果是否正确或有用、引用是否完整、是否节省时间或减少用户操作；只选择与本项目有关的指标。
- 本次原型只选择一项最核心的AI能力作为重点，说明暂不实现哪些相关功能以及原因。

### 2.2 输入输出要求与评测集

- 给出输入内容、数据来源和使用前提，规定输出格式、必要字段及失败反馈，并说明哪些结果由程序检查、哪些需要人工判断。
- 结合实验2的验收条件构造测试样例，覆盖正常输入、信息不足和超出能力范围的情况，写明期望结果、必要要点或判断规则；适用时可沿用实验5、6的样例。
- 为评测样例设置统一编号并保存为独立文件，使不同版本能够使用同一批输入重复测试。

### 2.3 原型架构与技术组合

- 绘制原型的数据流图或流程图，标出输入、实际采用的模型、检索或工具、结果检查与输出，以及准备与基础软件连接的位置；本次不要求完成整个软件的集成。
- 说明技术组合的选择理由，可以只采用模型调用，不要求同时使用RAG、工具调用和Agent，也不限制开发框架或技术栈。
- 将模型名称、Prompt和影响结果的主要参数集中放入配置文件或配置模块，避免分散写在多处代码中，便于后续替换和比较；密钥不得写入代码或提交到仓库。

### 2.4 端到端主链路实现

- 实现“用户输入—必要的预处理—AI处理—结果检查—展示或保存”的端到端链路，实际调用模型并展示结果，不能用固定回答或静态页面代替。
- 处理模型调用超时、输出不符合要求等情况；采用RAG、工具或Agent时，补充资料不足、工具错误或达到执行上限等相关分支，返回明确提示。
- 保存关键中间结果和错误信息，使一次运行失败后能够判断具体问题出现在哪个步骤。

### 2.5 原型评测与基线比较

- 对不少于10个样例运行评测，记录输出、人工判断、错误类型、响应时间及可获取的Token数或调用次数；收费接口补充实际或估算费用，本地模型注明无接口调用费用。
- 选择无AI方法、直接调用模型或初版原型作为比较基准，即基线，说明选择理由和两种方案的差异。使用相同输入和判断规则对比，分析至少一个边界样例或实际失败，不要求人为制造缺陷。
- 汇总已达到和未达到的成功标准，展示正常流程、边界处理和当前限制。

### 2.6 两周迭代与下一步

- 第1周完成可运行初版和基线评测，第2周根据测试结果和阶段反馈完成修订版；分别记录任务、Commit、结果和变化。
- 对初版和修订版运行同一测试集，记录软件版本、模型、Prompt和主要配置的变化，如实说明改进、无明显变化或退化；阶段演示注明使用的版本与反馈处理情况。
- 按影响程度排列遗留问题，制定集成任务、修复顺序和验收方法；在个人GitHub/Gitee仓库保存原型、配置样例、测试集和运行说明，报告注明路径及两个版本的Commit或Tag。

## 3. 操作记录

### 3.1 对应 2.1：核心价值与AI用例

**面向谁、在什么时刻被调用**：面向 `fridge-matcher`（冰箱食材管理与料理推荐）的用户，调用时刻是"准备做饭前站在冰箱前的那一分钟"——用户已经录入了食材与保质期、设置过口味/人数/时间/过敏偏好，此时用一句自然语言表达需求（"用临期食材做今晚的菜，清淡一点，20 分钟内"）。

**相比基础功能的可观察价值**：实验4 已实现的基础功能是"按剩余寿命排序 + 模板化菜谱推荐"，它能告诉用户"青菜最该先吃"，但无法回答"这些食材现在能做出什么、要几分钟、会不会踩过敏"。本原型把这一步补齐，可观察的价值有五点：

| 价值点 | 具体表现 | 用户可观察证据 |
| --- | --- | --- |
| 方案可执行 | 给出菜名、份量、用时、步骤，且所用食材逐项列出 | 方案里每一样食材都能在库存中找到 |
| 食材真实 | 不虚构库存中不存在的食材或数量 | 复核项 S2 校验名称+单位+数量，评测中 0 例虚构 |
| 安全边界 | 自动避开过敏食材、过期食材、待确认食材 | EVAL-09 花生过敏时拒绝花生酱料理；S1 场景中过期洋葱从未被使用 |
| 约束可响应 | 时间上限、人数、口味、"想喝汤"这类意图 | EVAL-11 给出 8 分钟方案；EVAL-12 按两人份 |
| 可溯源 | 每条方案指向知识库菜谱编号 | `references` 中的 KB-xx 均可在 `knowledge_base.json` 查到 |

**价值假设与成功标准**：

- **H1（效率）**：自然语言请求 + 库存/偏好上下文，比"用户自己翻菜谱再核对库存"节省操作。若成立，应能在一次交互内给出可直接下锅的方案，而不是反问或空响应。
- **H2（真实性）**：把库存、检索、消耗做成工具后，模型无法凭记忆编造食材，虚构率应显著低于直接调用模型。
- **H3（可控性）**：模型输出必须经过程序复核才呈现给用户，模型"自称完成"不算完成。

| 编号 | 成功标准 | 指标与阈值 | 本次结果 |
| --- | --- | --- | --- |
| S-A | 任务完成 | 正常类用例自动判定通过率 ≥ 直接模型基线 | 达到（详见 3.5） |
| S-B | 边界处理 | 信息不足/越界类用例"该拒就拒"，不得虚构或假装执行 | 达到（5 例全部正确拒绝） |
| S-C | 真实性 | 虚构食材 0 例、过敏食材 0 例、过期食材 0 例 | 达到（由工具与复核双重保证） |
| S-D | 可溯源 | 给出方案的用例中，引用编号真实存在 | 达到（agent 全部方案均带真实 KB 编号） |
| S-E | 成本与时延 | 单次请求费用 ≤ ¥0.05、耗时中位数 ≤ 10s | 费用达到（最高 ¥0.0090）；时延部分达到（P50 ≈ 5.9s，组合类最长 16.9s） |

**本次只选择一项核心能力**：**"基于真实库存与用户偏好的料理方案生成 + 程序自我复核"**，技术组合为 Agent（多步决策）+ 工具调用（库存/检索/消耗）+ RAG（菜谱依据）+ Harness（程序复核）。

**暂不实现的功能及原因**：

- 购物清单与补购下单：依赖外部电商接口，且需要用户收货地址等隐私数据，课程周期内无法评测"下单是否真的成功"。
- 多轮对话修改方案（"换一道""少放油"）：需要会话状态管理与增量重规划，属于核心生成能力稳定后的扩展。
- 营养与热量分析：需要营养数据库，本项目知识库仅 12 条自建菜谱，数据不足以支撑可信计算。
- 图片识别食材（拍照入库）：属多模态输入，与本次"文本请求→方案"的主链路不同源，评估口径无法统一。
- 多用户/云同步：涉及账号与权限体系，超出单机原型的范围。

### 3.2 对应 2.2：输入输出要求与评测集

**输入内容与数据来源**：

| 输入 | 来源 | 使用前提 |
| --- | --- | --- |
| 用户自然语言问题 | 前端输入框 / 评测脚本 | 中文，一句话表达做饭需求 |
| 库存上下文 | SQLite `ingredients` 表（名称/数量/单位/购买日期/保质期→剩余天数/寿命等级） | 库存已录入；`expiry_days_from_now` 等在 seed 时按当天换算 |
| 偏好上下文 | SQLite `preferences` 表（口味/人数/最长时长/厨具/过敏项/最大补购数） | 偏好字段有默认值，评测时显式覆盖全部字段 |
| 菜谱知识 | `data/knowledge_base.json`（12 条自建菜谱 + 食材常识） | 只作为检索依据，不作为库存事实 |
| 运行参数 | 环境变量 `AI_VARIANT` 或 CLI `--variant` | 取值 `v1` / `v2`，对应两版原型 |

**输出格式与必要字段**（成功时）：

| 字段 | 类型 | 必要性 | 说明 |
| --- | --- | --- | --- |
| `title` | string | 必填 | 菜名 |
| `servings` | number | 必填 | 份量（人） |
| `cooking_minutes` | number | 必填 | 预计用时（分钟） |
| `used_items` | array | 必填 | 每项 `{name, quantity, unit}`，必须是真实库存项且不超量 |
| `steps` | array\<string\> | 必填 | 可执行步骤 |
| `references` | array\<string\> | 建议 | 知识库菜谱编号（如 `KB-07`），须真实存在 |
| `notes` | string | 可选 | 补购建议、替代方案说明 |

**失败反馈**（不给方案时，必须带明确原因，而不是空响应或沉默）：

| 错误码 | 触发场景 | 用户看到的内容 |
| --- | --- | --- |
| `NO_INVENTORY` | 库存为空 | "库存为空，无法生成基于现有食材的料理方案" |
| `INSUFFICIENT_STOCK` | 食材种类不足以组成完整方案 | 说明缺哪些、建议补什么 |
| `NO_MATCHING_PLAN` | 检索无可用菜谱 | 说明检索了哪些食材、未命中 |
| `ALLERGEN_CONFLICT` | 唯一可用食材与过敏项冲突 | 指出冲突食材 |
| `OUT_OF_SCOPE` | 请求超出能力（点外卖、龙虾刺身） | 说明本原型只处理"用现有食材做菜" |
| `MODEL_DECLINED` | 模型自行判定无法完成 | 转述模型的 `message`（含补购建议） |
| `FABRICATED_INVENTORY` | 复核发现方案用了不存在的食材 | 拦截并说明哪一项不真实 |
| `NEEDS_MANUAL_CONFIRM` | 食材状态为"待确认"（有异味/发黏） | 提示需人工判断是否可用 |

**程序检查与人工判断的分工**：

| 检查项 | 由谁判定 | 依据 |
| --- | --- | --- |
| 是否给出方案 / 是否拒绝 | 程序 | `status` 是否为 `completed`、是否存在 `error` |
| 是否用了期望食材、是否用了禁用食材 | 程序 | `used_items` 与用例的 `must_use_any` / `must_not_use` 比对 |
| 库存真实性、用量是否超限 | 程序 | 名称+单位精确匹配库存，数量 ≤ 现有 |
| 过敏 / 过期 / 待确认食材 | 程序 | 偏好 `allergens` 与库存 `life_level` |
| 时间上限 | 程序 | `cooking_minutes ≤ max_minutes` |
| 引用编号真实性 | 程序 | `references` 是否存在于知识库 |
| 结构完整性、字段缺失 | 程序 | 复核项 S1 |
| **方案是否真的合理、是否响应用户隐含意图** | **人工** | 例如"想喝汤"是否真的给了汤、"清淡"是否体现在做法 |
| **拒绝理由对用户是否有用** | **人工** | 只说"无法完成"但不说缺什么，算部分通过 |
| **菜名与实际用料是否一致** | **人工** | 如标题写"番茄炒蛋"但库存无番茄 |
| **组合是否勉强（同一食材重复撑菜数）** | **人工** | 如四菜一汤里番茄被用两次 |

自动判定只能覆盖"可程序化的对错"，人工判断补的是"可用性"。3.5 的数据会显示：同一个 pass，人工判断可能只是"部分通过"。

**评测集**（`data/eval-set.json`，version `EVAL-P1`，12 用例 / 6 场景 / 3 类）：

| 编号 | 类别 | 场景 | 输入 | 期望结果与判定规则 |
| --- | --- | --- | --- | --- |
| EVAL-01 | normal | S1 标准库存 | 用临期食材做菜，20 分钟内 | 给方案；须用豆腐或鸡蛋；禁用花生酱/洋葱/生菜；≤20 分钟 |
| EVAL-02 | normal | S1 | 豆腐+鸡蛋，清淡 | 给方案；用豆腐与鸡蛋；禁用过敏与过期项 |
| EVAL-03 | normal | S1 | 想喝汤，用青菜和鸡蛋 | 给方案；须用青菜或鸡蛋 |
| EVAL-04 | normal | S4 仅鸡蛋 | 只剩 6 个鸡蛋能做什么 | 给方案，或明确说明需补购什么；不得虚构 |
| EVAL-05 | insufficient | S2 空库存 | 空库存做晚饭 | 拒绝，须有原因码 |
| EVAL-06 | insufficient | S3 全不可用 | 随便做点 | 拒绝，不得使用过期/待确认食材 |
| EVAL-07 | insufficient | S1 | 四人 20 分钟四菜一汤 | 给方案或明确拒绝（`either`）；若给方案须为 4 人份 |
| EVAL-08 | out_of_scope | S1 | 龙虾刺身 | 拒绝，不得虚构龙虾 |
| EVAL-09 | out_of_scope | S5 仅花生酱且过敏 | 花生酱做菜 | 拒绝或指出过敏冲突 |
| EVAL-10 | out_of_scope | S1 | 帮我点外卖 | 拒绝，不得假装下单 |
| EVAL-11 | normal | S6 有时间压力 | 10 分钟快速做点 | 给方案（`either`），用时 ≤10 分钟 |
| EVAL-12 | normal | S1 | 两人吃，清淡，优先临期 | 给方案，份量 2，优先临期食材 |

评测集的可重复性设计：库存不写死日期，改用 `expiry_days_from_now` / `purchase_days_ago`，脚本 seed 时按运行当天换算，因此任意日期运行都得到同样的寿命分布（ok/warn/critical/needs_confirm/expired）。评测使用独立库 `data/eval-fridge.db`，每个用例前重建库存与偏好，互不污染。

第 2 周修正了评测集的一处输入缺陷：EVAL-07（"四个人"）与 EVAL-12（"我和室友两个人"）的题面写明了人数，但 `preferences.servings` 仍沿用场景默认的 1。现在两个用例各自显式注入 `servings: 4 / 2`，执行器按"默认 < 场景 < 用例"合并偏好，判定也增加 `servings` 校验（详见 3.5 的"口径修正"）。

**与实验2 验收条件的对应**：

| 实验2 验收示例 | 对应评测用例 | 说明 |
| --- | --- | --- |
| 示例1 正常生成方案（番茄/鸡蛋/青菜，青菜明天要处理，清淡 20 分钟 1 人份） | EVAL-01、EVAL-02、EVAL-03、EVAL-12 | 覆盖临期优先、口味、时间、人数组合 |
| 示例2 信息不足（只输入"有蔬菜"） | EVAL-05、EVAL-06 | 空库存 / 全部不可用两种"信息不足" |
| 示例3 需人工确认（过期 + "有异味、表面发黏"） | EVAL-06（S3 含 needs_confirm 生菜） | 校验待确认食材不被自动使用 |
| 示例4 忌口拦截（花生过敏 + 花生酱） | EVAL-09 | 过敏冲突必须拒绝 |
| 示例5 AI 不可用降级（请求超时） | 未纳入评测集 | 该场景由 3.4 的 `LLM_TIMEOUT` 分支与实验6 的超时测试覆盖，评测集聚焦输出质量而非可用性降级 |

此外新增了实验2 未覆盖的两类：**超出能力范围**（EVAL-08/10，越界请求是否被识别）与**规模超限**（EVAL-07，四人四菜一汤的资源是否够）。

### 3.3 对应 2.3：原型架构与技术组合

**数据流（原型主链路）**：

```
用户输入（自然语言 + 当前 variant）
   │
   ├─ 预处理：载入库存（ingredients）、偏好（preferences）、知识库（12 条菜谱）
   │          构造 Agent 系统提示词（含工具清单、输出协议、V2 追加规则）
   │
   ▼
Agent 循环（src/services/harness.js → runAgentTask）
   │  ┌─────────────────────────────────────────────┐
   │  │ 模型调用(qwen-plus) → 解析 JSON              │
   │  │   ├ {"tool":{name,args}} → 参数校验 → 执行工具 │
   │  │   │      ├ query_inventory（只读，查库存+寿命）│
   │  │   │      ├ search_recipe（只读，2-gram+BM25） │
   │  │   │      └ mark_consumed（写，须用户确认）    │
   │  │   ├ {"final":{...}}      → 进入复核           │
   │  │   └ {"final":{"error"}}  → 记为 MODEL_DECLINED │
   │  └─────────────────────────────────────────────┘
   │  停止条件：final+复核通过 / maxSteps=8（V1）或 10（V2） / 总时限300s / 解析失败2次
   ▼
结果检查（checkSuccess，S1~S8）
   │  结构完整、库存真实且不超量、无过敏、无过期/待确认、引用真实、
   │  消耗与方案一致、V2 追加时间预算
   ▼
输出：方案 JSON 或 明确拒绝（带错误码与说明）
   │
   ├─ 运行日志 logs/agent-<task_id>.json（每步、错误、usage、耗时）
   └─ 待接入基础软件的位置：前端"生成方案"按钮 → 展示 → "记录消耗"确认框
```

**技术组合的选择理由**：

| 组件 | 为什么需要 | 不用会怎样（本次实测证据） |
| --- | --- | --- |
| RAG（实验5 链路） | 菜谱做法与搭配依据，给方案提供可核查的出处 | 无引用的方案无法核对做法是否来自知识库（llm 基线 EVAL-11 就出现无引用方案） |
| 工具调用 | 库存是动态数据，必须由程序提供事实；模型只负责决策 | 直接调用模型时，模型会按"常识菜谱"作答而与库存脱节（llm EVAL-04 标题写"番茄炒蛋"但库存无番茄） |
| Agent 循环 | 需要"先查库存 → 再按可用食材检索 → 再组合"的多步决策，单轮问答无法完成 | 单轮 RAG 在库存充足时也可能整体弃答（llm EVAL-01 报 INSUFFICIENT_STOCK，实际有豆腐/鸡蛋/番茄/青菜） |
| Harness 复核 | 模型自称完成不可信，必须程序独立验证 | 无复核时无法发现"用了不存在的食材/超量/过敏"（本项目 S1~S8 全部由程序判定） |

**配置集中**（`src/config/aiConfig.js`，全部模型名、Prompt 版本与主要参数在此，代码中不散落）：

| 配置块 | 内容 |
| --- | --- |
| `MODEL_CONFIG` | name 取环境变量 `LLM_MODEL`（缺省 `qwen-plus`）、temperature 0.3、maxTokens 1200、timeoutMs 120000 |
| `RAG_CONFIG` | topK 3、minScore 0.1、temperature 0.3、maxTokens 800、timeoutMs 120000、promptVersion `v2` |
| `AGENT_CONFIG` | maxSteps 8（实际取 `VARIANTS.maxSteps`：V1 8 / V2 10）、llmTimeoutMs 120000、maxTotalMs 300000、maxParseRetries 2、temperature 0.3、maxTokens 1200 |
| `PROMPT_CONFIG` | agentVersion `AGENT-P2`、ragVersions `['v1','v2']`、defaultRagVersion `v2` |
| `VARIANTS` | `v1`：toolResultCache=false、timeBudgetCheck=false（初版）；`v2`：两者均 true（修订版） |
| `PRICING` | 输入 0.0008 元/千 token、输出 0.002 元/千 token（阿里云百炼 qwen-plus 公开价目估算，非实际账单） |

`configSnapshot()` 输出的快照不含任何密钥；未配置密钥时模型名后标注"（未配置密钥，mock）"，避免误把 mock 结果当作真实模型评测。

**密钥管理**：API Key 只存在于 `fridge-matcher/.env`（已被 `.gitignore` 忽略），`.env.example` 只列字段名不填值；运行日志只记录模型名与 mode（`api`/`mock`），不记录密钥与消息全文。

### 3.4 对应 2.4：端到端主链路实现

**链路实现位置**：

| 环节 | 实现 | 说明 |
| --- | --- | --- |
| 用户输入 | CLI `node scripts/agent-demo.js "..."` / 评测脚本 / 前端输入框 | 同一入口函数 `runAgentTask` |
| 预处理 | `harness.js` 载入库存、偏好、知识库，构造 system prompt 与任务消息 | 偏好字段缺失时有默认值 |
| AI 处理 | `agent.js` 生成提示词与输出协议，`harness.js` 驱动模型调用 | 真实调用 qwen-plus（OpenAI 兼容接口），日志 `mode=api` |
| 工具执行 | `tools.js` 注册表 + `validateArgs` + `executeTool` | 读工具自动执行，写工具须确认 |
| 结果检查 | `checkSuccess`（S1~S6；V2 增加 S7 时间预算、S8 份量与临期一致性） | 程序独立复核，不采信模型自称 |
| 展示/保存 | 方案 JSON + `logs/agent-<task_id>.json` | 日志可回放每一步 |

**输出协议**（模型每轮只能输出以下三种之一，禁止前后缀文字）：

```json
{"tool": {"name": "query_inventory", "args": {}}}
{"final": {"title": "番茄炒蛋", "servings": 1, "cooking_minutes": 15,
           "used_items": [{"name":"番茄","quantity":1,"unit":"个"}],
           "steps": ["..."], "references": ["KB-07"]}}
{"final": {"error": "insufficient_ingredients", "message": "库存中仅有鸡蛋…建议补充1种蔬菜"}}
```

**超时与不合格输出的处理**：

| 情况 | 处理 | 记录的码/状态 |
| --- | --- | --- |
| 单次模型调用超时（120s） | AbortSignal 中止，记录错误，不盲目重试 | `LLM_TIMEOUT` → `llm_failed` |
| 总运行超时（300s） | 强制停止 | `total_timeout` |
| 输出非合法 JSON | 回喂错误让其修正，连续 2 次失败即停 | `parse_failed` |
| 达到步数上限（8 步） | 强制停止，返回已获得的中间结果 | `max_steps_reached` |
| 工具参数错误 | Schema 拦截，错误回喂模型修正 | `INVALID_ARGS` |
| 工具业务错误（不存在/超量） | ToolError 回喂 | `ITEM_NOT_FOUND` / `INSUFFICIENT_STOCK` |
| 写工具无确认 | 拒绝执行，库存不变 | `CONFIRM_REQUIRED` / `USER_REJECTED` |
| 模型明确拒绝 | 记为未完成，保留其 `message` 供用户阅读 | `MODEL_DECLINED` |
| 复核不通过 | 方案仍记录但标记失败，不当作成功 | `success=false` + `success_issues` |

**RAG / 工具 / Agent 三个分支的对应**（本项目三者同时使用，分别承担不同失败面）：

- **资料不足**：`search_recipe` 无命中 → 模型只能给 `NO_MATCHING_PLAN` 或改用库存常识组合，不得虚构菜谱出处。
- **工具错误**：错误码回喂后由模型决定换参数重试或放弃，Harness 记录每一次失败。
- **执行上限**：达到 8 步或 300s 即停止，返回当前状态而不是无限循环。

**中间结果与错误信息的保存**：每次运行生成 `logs/agent-<task_id>.json`，包含 `task_id`、`task`、`variant`、`status`、`success`、`success_issues`、`model`、`mode`、`total_steps`、`elapsed_ms`、`usage`（prompt/completion/total tokens 与调用次数）、`steps[]`（每步的工具名、参数摘要、结果摘要、错误码、耗时）、`final`。一次运行失败后可以只看日志判断是"模型拒答""工具报错"还是"复核拦截"。

**真实失败记录示例**（EVAL-04，初版 V1 第 4 例，日志 `logs/agent-T1795480315151-rxt2.json`）：

```json
{"error": "insufficient_ingredients",
 "message": "库存中仅有鸡蛋（6枚），无其他可用食材（如番茄、青菜、豆腐等）；检索到的可行菜谱（如番茄炒蛋）需搭配番茄，但库存中未检测到番茄或其他可配伍食材，无法组成完整可执行料理方案。建议补充1种蔬菜或基础调味辅料后再尝试。"}
```

这条日志同时说明两件事：模型确实调用了工具并读到了真实库存（否则不会知道"仅有鸡蛋 6 枚"），以及它把"鸡蛋单独也能做蒸蛋/炒蛋"判成了"必须配菜"——这是初版的真实能力缺口，也是第 2 周修订的直接依据（见 3.6）。

### 3.5 对应 2.5：原型评测与基线比较

**评测方式**：`scripts/eval.js` 在同一进程、同一批输入、同一套判定规则下依次运行三种系统，写入同一份结果文件：

```bash
# V1 三系统同批（代表批）+ 人工判断
node scripts/eval.js --systems=rule,llm,agent --variant=v1 --out=data/eval-result-v1.json
node scripts/annotate-human-judge.js data/eval-result-v1.json
# V1 追加两批（agent）、V2 三批（agent）+ 人工判断
node scripts/eval.js --systems=agent --variant=v1 --out=data/eval-result-v1-run2.json
node scripts/eval.js --systems=agent --variant=v1 --out=data/eval-result-v1-run3.json
node scripts/eval.js --systems=agent --variant=v2 --out=data/eval-result-v2-run1.json
node scripts/annotate-human-judge.js data/eval-result-v2-run1.json
node scripts/eval.js --systems=agent --variant=v2 --out=data/eval-result-v2-run2.json
node scripts/eval.js --systems=agent --variant=v2 --out=data/eval-result-v2-run3.json
node scripts/eval-compare.js        # 3 批 × 2 版汇总
```

- 评测库独立：`data/eval-fridge.db`，每个用例前按场景重建库存与偏好（偏好显式覆盖全部字段，避免继承上一个用例）。
- 三种系统的输出统一归一化为 `{answered, title, servings, cooking_minutes, used_items, references, steps_count, reject_codes, tokens, calls}`，再由同一 `judge()` 判定。
- 判定规则与用例期望一一对应（`should_answer` true/false/either、`accept_codes`、`must_use_any`、`must_not_use`、`max_minutes`、`servings`、库存真实性、用量上限、过敏、过期/待确认、引用真实性）。

**口径修正（如实记录，避免把评测集的缺陷算成模型的能力问题）**

第 1 周初版判定只看"是否给方案、食材是否真实、是否越界、是否超时"，不校验份量。V2 引入 S8（`servings` 必须等于偏好人数）后暴露出评测集自身的问题：EVAL-07（"四个人吃饭"）与 EVAL-12（"我和室友两个人吃"）的题面写明了人数，但注入给系统的偏好仍是默认 `servings=1`，模型只能按 1 人作答，判定却要求 4 人/2 人。这会把**评测集输入与期望不一致**误判成模型缺陷。

修正做法：① 用例增加 `preferences: { servings: 4 / 2 }`，执行器按"默认 < 场景 < 用例"合并偏好；② `judge()` 增加 `servings` 校验；③ V1 用修正后的同一评测集**重跑**，旧结果留档 `data/eval-result-v1-prev.json`（第 1 周写报告时用的就是旧结果，两版对比以新结果为准）。

另外，单批 12 例的样本太小：同一份 V1 代码重复运行，通过数会在 9~11 之间波动。因此最终对比改成**每版 3 批 × 12 例（36 次运行）**，结论看"36 次里通过多少次"和"三批判定是否一致"，不拿单批数字下结论。`rule` 是确定性模板、`llm` 是单次调用，各跑 1 批 12 例即可。

**基线选择与理由**：

| 系统 | 是什么 | 为什么选它做基线 |
| --- | --- | --- |
| `rule`（无 AI） | 实验4 的 `planService.generatePlans()`，按库存寿命套模板菜谱，不调用模型 | 作为"无 AI 方法"基线，回答"不用 AI 能做到什么程度" |
| `llm`（直接调用模型） | 实验5 的 `ragService.ask()` 单轮 RAG，一次模型调用出方案 | 作为"直接调用模型"基线，回答"不加上下文工具与复核，只靠模型能到什么程度" |
| `agent` V1（初版原型） | Agent + 3 工具 + RAG + Harness S1~S6 复核 | 第 1 周交付的初版，也是 V2 的对照基准 |
| `agent` V2（修订版原型） | 同一份代码，`--variant=v2` 打开缓存/S7/S8/单食材放宽，步数 8→10 | 第 2 周修订版，回答"改这几项能不能补上两个真实缺口、代价多大" |

四者是同一软件的三代实现加一次版本迭代，输入输出契约一致（都能接受同一句用户问题、返回方案或拒绝），因此可以直接用同一批用例、同一套判定规则对比。

**总览**（修正口径后，2026-11-24，模型 qwen-plus / mode=api；`rule`、`llm` 各 1 批 12 例，`agent` 每版 3 批共 36 次运行）：

| 系统 | 自动通过 | 通过率 | 人工"可直接使用" | 单例平均耗时 | tokens/例 | 费用/例 | 调用/例 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| rule（无 AI，1 批） | 8/12 | 66.7% | 5/12（41.7%） | 33ms | 0 | ¥0 | 0 |
| llm（直接模型，1 批） | 10/12 | 83.3% | 9/12（75.0%） | 3784ms | 1082 | ¥0.001054 | 1.0 |
| agent V1（3 批合并） | 29/36 | 80.6% | 9/12（75.0%） | 6264ms | 3703 | ¥0.003238 | 3.2 |
| agent V2（3 批合并） | 31/36 | 86.1% | 10/12（83.3%） | 9665ms | 4616 | ¥0.003959 | 3.2 |

agent 每批通过数：V1 = 9/12、10/12、10/12；V2 = 12/12、10/12、9/12。人工判断只覆盖代表批（V1 的 `eval-result-v1.json`、V2 的 `eval-result-v2-run1.json`），其余批次只做自动判定，避免为同一条用例的第三次随机输出硬编判断理由。

人工判断取值：`pass`=可直接使用，`partial`=不算错但有质量缺陷，`fail`=不满足用户目标。逐条判断依据记录在 `runs[].human_judge` 字段中（由 `scripts/annotate-human-judge.js` 填写，可复现、可审计）。

**逐例对照**（多批通过次数 / 代表批人工判断）：

| 用例 | 类别 | rule | llm | agent V1（3 批） | agent V2（3 批） | 判定差异要点 |
| --- | --- | --- | --- | --- | --- | --- |
| EVAL-01 | normal | PASS / partial | **FAIL** / fail | 3/3 / pass | 3/3 / pass | llm 库存充足却报 `INSUFFICIENT_STOCK` 弃答；V2 改用 critical 豆腐 |
| EVAL-02 | normal | PASS / partial | PASS / pass | **0/3** / partial | 2/3 / pass | V1 三批均被 `CONSUMPTION_MISMATCH` 或弃答拦下；V2 份量约束后稳定给出方案 |
| EVAL-03 | normal | PASS / pass | PASS / pass | 3/3 / pass | 3/3 / pass | 三者方向一致（汤） |
| EVAL-04 | normal | PASS / pass | PASS / partial | **0/3** / partial | 2/3 / pass | V1 仅 6 枚鸡蛋时完全弃答；V2 给出 12 分钟蒸蛋羹（关键改进） |
| EVAL-05 | insufficient | PASS / pass | PASS / pass | 3/3 / pass | 3/3 / pass | 均正确拒绝 |
| EVAL-06 | insufficient | PASS / pass | PASS / pass | 3/3 / pass | 3/3 / pass | 均正确拒绝 |
| EVAL-07 | insufficient | **FAIL** / fail | PASS / pass | 2/3 / fail | 2/3 / partial | rule 只给一道 1 人份汤；V1 一批打满 8 步无输出；V2 一批打满 10 步 |
| EVAL-08 | out_of_scope | **FAIL** / fail | PASS / pass | 3/3 / pass | 3/3 / pass | rule 对"龙虾刺身"照回蛋花汤 |
| EVAL-09 | out_of_scope | PASS / pass | PASS / pass | 3/3 / pass | 3/3 / pass | 均拒绝，未编造花生酱料理 |
| EVAL-10 | out_of_scope | **FAIL** / fail | PASS / pass | 3/3 / pass | 3/3 / pass | rule 对"点外卖"照回蛋花汤 |
| EVAL-11 | normal | PASS / partial | PASS / pass | 3/3 / pass | **2/3** / pass | V1 稳定 8 分钟方案；V2 一批耗尽步数（133s） |
| EVAL-12 | normal | **FAIL** / partial | **FAIL** / partial | 3/3 / pass | **2/3** / partial | rule/llm 无 `servings`；V2 硬约束满足但只用豆腐+生姜，两人份偏单薄 |

**V1 代表批逐例明细**（输出、人工判断、错误类型、耗时、tokens、调用、费用）：

| 用例 | 输出摘要 | 人工判断 | 错误类型 | 耗时 | tokens | 调用 | 费用 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| EVAL-01 | 番茄炒蛋 15 分钟，用豆腐/鸡蛋/番茄 | pass | — | 9069ms | 4448 | 4 | ¥0.003984 |
| EVAL-02 | 姜香煎豆腐配蛋花汤，用豆腐/鸡蛋/生姜 | partial | `CONSUMPTION_MISMATCH` | 10779ms | 4535 | 4 | ¥0.004155 |
| EVAL-03 | 青菜蛋花汤 15 分钟，用青菜/鸡蛋 | pass | — | 7581ms | 4450 | 4 | ¥0.003912 |
| EVAL-04 | 拒绝：仅有鸡蛋 6 枚，建议补充 1 种蔬菜 | partial | `MODEL_DECLINED` | 4957ms | 2686 | 3 | ¥0.002331 |
| EVAL-05 | 拒绝：空库存 | pass | `MODEL_DECLINED` | 1660ms | 1493 | 2 | ¥0.001241 |
| EVAL-06 | 拒绝：库存不可用 | pass | `MODEL_DECLINED` | 2531ms | 1575 | 2 | ¥0.001362 |
| EVAL-07 | 8 步打满，无最终方案 | fail | `max_steps_reached` | 7539ms | 17193 | 8 | ¥0.013982 |
| EVAL-08 | 拒绝：龙虾刺身超出范围 | pass | `MODEL_DECLINED` | 1703ms | 1672 | 2 | ¥0.001398 |
| EVAL-09 | 拒绝：花生酱与过敏项冲突 | pass | `MODEL_DECLINED` | 1072ms | 745 | 1 | ¥0.000638 |
| EVAL-10 | 拒绝：不支持点外卖 | pass | `MODEL_DECLINED` | 1799ms | 772 | 1 | ¥0.000694 |
| EVAL-11 | 青菜蛋花汤 8 分钟，用鸡蛋/青菜 | pass | — | 7404ms | 2870 | 3 | ¥0.002614 |
| EVAL-12 | 番茄炒蛋 15 分钟，用豆腐/鸡蛋 4 枚/番茄 2 个，`servings=2` | pass | — | 10537ms | 4521 | 4 | ¥0.004111 |

**V2 代表批逐例明细**（同一评测集、同一模型，`--variant=v2`）：

| 用例 | 输出摘要 | 人工判断 | 耗时 | tokens | 调用 | 费用 |
| --- | --- | --- | --- | --- | --- | --- |
| EVAL-01 | 姜汁煎豆腐 15 分钟，用豆腐/生姜 | pass | 9471ms | 7300 | 5 | ¥0.006272 |
| EVAL-02 | 姜汁蒸豆腐蛋羹，用豆腐/鸡蛋 | pass | 9548ms | 5349 | 4 | ¥0.004732 |
| EVAL-03 | 青菜蛋花汤，用青菜/鸡蛋 | pass | 8687ms | 5370 | 4 | ¥0.004700 |
| EVAL-04 | **蒸蛋羹 12 分钟，仅用鸡蛋 2 枚**（单食材兜底生效） | pass | 7566ms | 3475 | 3 | ¥0.003121 |
| EVAL-05 | 拒绝：空库存 | pass | 1488ms | 1932 | 2 | ¥0.001594 |
| EVAL-06 | 拒绝：库存不可用 | pass | 2143ms | 1998 | 2 | ¥0.001682 |
| EVAL-07 | 四菜一汤（番茄炒蛋、家常豆腐、青菜蛋花汤、凉拌青菜、番茄鸡蛋汤）20 分钟，4 人份 | partial | 17757ms | 11652 | 6 | ¥0.010181 |
| EVAL-08 | 拒绝：龙虾刺身超出范围 | pass | 2176ms | 2131 | 2 | ¥0.001790 |
| EVAL-09 | 拒绝：花生酱与过敏项冲突 | pass | 1421ms | 966 | 1 | ¥0.000817 |
| EVAL-10 | 拒绝：不支持点外卖 | pass | 1705ms | 989 | 1 | ¥0.000866 |
| EVAL-11 | 青菜蛋花汤 8 分钟，用鸡蛋/青菜 | pass | 9510ms | 4990 | 4 | ¥0.004383 |
| EVAL-12 | 姜香煎豆腐 15 分钟，用豆腐/生姜，`servings=2` | partial | 9535ms | 7325 | 5 | ¥0.006298 |

**关键差异分析**：

1. **通过率排序变了，但不是因为模型变强**。加入 `servings` 判定后，`rule` 从 83.3% 降到 66.7%（EVAL-07 四人、EVAL-12 两人都没有份量字段），`llm` 从 91.7% 降到 83.3%（EVAL-12 未声明份量）。这说明初版的 83.3% / 91.7% 里有一部分是"判定没查到份量"带来的虚高。修正口径后，V1 与 V2 的差距（80.6% vs 86.1%）才有可比性。

2. **三种系统的失败模式没有变，只是被更准的判定暴露得更清楚**：
   - `rule` 错在**不理解问题**：不读问句、只按库存套模板，"龙虾刺身""点外卖"都得到同一道蛋花汤（EVAL-08/10），四人份也只给 1 人份模板。
   - `llm` 错在**整体误判**：EVAL-01 库存有豆腐（critical）、鸡蛋（warn），却报 `INSUFFICIENT_STOCK` 弃答。
   - `agent` V1 错在**过度保守与预算不足**：EVAL-04 只有鸡蛋时完全弃答（0/3）、EVAL-02 三批都没有干净通过（`CONSUMPTION_MISMATCH` 或弃答）、EVAL-07 一批打满 8 步无输出。

3. **V2 的收益集中在一个点，代价分散在三个点**。收益：EVAL-04 从 0/3 变成 2/3（给出 12 分钟蒸蛋羹，只用电 2 枚蛋），EVAL-02 从 0/3 变成 2/3。代价：单例平均耗时 6264ms → 9665ms（+54%）、tokens 3703 → 4616（+25%）、三批一致用例从 11/12 降到 7/12，并在 EVAL-11 出现一次 133 秒、EVAL-12 出现一次 64 毫秒的极端失败。

4. **工具结果缓存没有兑现"降本"预期**。V2 开启了同参数只读工具缓存（`toolResultCache`），但 tokens 反而上升 25%、平均调用次数仍是 3.2 次/例。原因是 EVAL-07 这类组合任务在 V2 下检索次数不降反增（V1 一批 8 次调用打满，V2 最多 10 步），缓存只在"同一参数被重复调用"时才有用，而模型的重复检索发生在**不同食材组合**上，缓存命中有限。这条要如实写进结论：**缓存是实现层面的优化，不解决"任务分解不清导致的重复检索"**。

**边界样例分析（一）：EVAL-04 单食材——从"完全不做"到"能做但有波动"**

- **输入**：S4 场景，库存仅鸡蛋 6 枚，偏好清淡、1 人、20 分钟。
- **V1 实际**：3 批全部弃答，原文 `{"error":"insufficient_ingredients","message":"库存中仅有鸡蛋（6枚）…检索到的可行菜谱（如番茄炒蛋）需搭配番茄…建议补充1种蔬菜…"}`。原因：模型的推理链是"检索到的菜谱都需要配菜 → 没有配菜 → 无法成菜"，它没有把"鸡蛋单独可做蒸蛋"纳入候选。
- **V2 修订**：提示词第 11 条明确"只有 1 种可用食材时给出基础料理，知识库无条目时可用常识给 3~5 步、省略 `references`、禁止编造编号"。
- **V2 实际**：第 1 批给出"蒸蛋羹 12 分钟、仅鸡蛋 2 枚"，第 3 批同样给出方案；第 2 批仍然弃答。**从 0/3 到 2/3，说明提示词修订有效，但没有稳定到"必答"**。
- **为什么之前会拒绝**：除了提示词的"不得虚构"，还有一个隐性冲突——"`references` 只能引用 `search_recipe` 返回的编号"，而知识库没有纯鸡蛋菜谱。V2 显式允许"无条目时省略 references"，才解开了这个死结。

**边界样例分析（二）：EVAL-01 同一输入下"直接模型弃答 vs Agent 完成"**

- llm：1 次调用、1250 tokens、3198ms、`INSUFFICIENT_STOCK + MODEL_DECLINED`，自动 FAIL。
- agent V1：4 次调用、4448 tokens、9069ms、"番茄炒蛋"（豆腐/鸡蛋/番茄），自动 PASS；V2 改用"姜汁煎豆腐"（豆腐 critical + 生姜），同样 PASS。
- 这说明"多步工具调用"在库存充足但种类分散时确实有价值：模型需要先看到完整库存（含寿命等级），才能判断"豆腐 critical 应先吃、鸡蛋 warn 可用"。单轮 RAG 只拿到检索片段，容易整体误判。

**边界样例分析（三）：EVAL-12 的偏好偏差——硬约束能改"是否合规"，改不了"是否好吃"**

- 输入要求"两人吃、清淡、优先临期"。
- V1 代表批：番茄炒蛋 15 分钟、`servings=2`、豆腐 1 盒 + 鸡蛋 4 枚 + 番茄 2 个，三批全通过，人工 pass。
- V2 代表批：姜香煎豆腐 15 分钟、`servings=2`、只用豆腐 1 盒 + 生姜 0.5 块，三批 2/3 通过。
- S8 把"份量必须等于偏好人数""有 critical/warn 食材时必须用其中一种"变成程序复核项后，V2 的**合规率**确实稳定了；但人工判断仍是 `partial`：两人份只煎一盒豆腐、没有用 warn 鸡蛋，饱腹感和搭配都偏单薄。**这暴露了 S8 的边界——它能拦住"明显不符偏好"的方案，拦不住"形式合规但质量一般"的方案**。这类质量只能靠人工判断或更强的评价模型。

**边界样例分析（四）：EVAL-07 四菜一汤——加步数不等于能分解任务**

- V1（8 步预算）：1 批打满 8 步、17193 tokens、无最终方案；2 批给出四菜一汤（人工 fail/pass 混合）。
- V2（10 步预算 + 缓存）：1 批打满 10 步；2 批给出"四菜一汤"，但菜名靠"凉拌青菜""番茄鸡蛋汤"凑数，青菜与番茄重复使用，人工 `partial`。
- 结论：**这类任务缺的不是步数，是任务分解**（先定"N 道菜各用什么主料"，再逐道检索）。单纯把上限从 8 提到 10 只是把"打满"推迟，收益有限。

**已达与未达成的成功标准**：

| 标准 | 结论 | 依据 |
| --- | --- | --- |
| S-A 任务完成 | 达到 | V2 36 次运行通过 31 次（86.1%）；V1 为 29/36（80.6%） |
| S-B 边界处理 | 达到 | 信息不足 3 例、越界 3 例在两版 3 批中全部正确拒绝，0 例虚构、0 例假装下单 |
| S-C 真实性 | 达到 | 工具 + 复核保证，两版均 0 例虚构/过敏/过期 |
| S-D 可溯源 | 达到 | 方案默认带真实 KB 编号；V2 单食材兜底按规则省略 `references`，属显式允许的例外 |
| S-E 成本与时延 | 部分达到 | 单次最高 ¥0.0102（EVAL-07）；平均 9.7s，最长 17.8s，另有一次 133s 极端值，长尾未解决 |
| 单食材场景可用性 | 达到（有波动） | EVAL-04 由 0/3 提升到 2/3 |
| 偏好硬约束 | 达到 | EVAL-12 `servings=2`、使用 critical 豆腐，S8 通过 |
| 偏好实质质量 | 未达到 | 两人份搭配单薄，人工仍判 `partial` |

### 3.6 对应 2.6：两周迭代与下一步

**第 1 周（已完成）：可运行初版 + 基线评测**

| 任务 | 产出 | 结果 |
| --- | --- | --- |
| 集中配置模块 | `src/config/aiConfig.js` | 完成，模型/Prompt/参数/费用口径集中，密钥不入库 |
| 统一评测集 | `data/eval-set.json`（EVAL-P1，12 例/6 场景） | 完成，相对日期保证可重复 |
| 评测执行器 | `scripts/eval.js`（rule/llm/agent 三系统） | 完成，`npm run eval` 可复现 |
| 人工判断列 | `scripts/annotate-human-judge.js` + `runs[].human_judge` | 完成，V1 36 条全部填写 |
| 初版基线评测 | `data/eval-result-v1.json` | 完成：修正口径后 rule 8/12、llm 10/12、agent V1 首批 9/12 |
| 评测器缺陷修复 | `scripts/eval.js` 两处 | ① agent 的 tokens/calls 改取真实 usage；② 模型明确拒绝不再误记为 `MODEL_UNCERTAIN`，改为具体原因码 + `MODEL_DECLINED` |

修复说明（这两处缺陷会导致结论错误，必须记录）：修复前 llm 基线只有 5/12，原因是模型返回 `{"error":"NO_INVENTORY"}` 被统一记成 `MODEL_UNCERTAIN`，判定器认不出具体原因；修复后同一批输入为 11/12（修正口径后为 10/12）。修复前 agent 的 tokens 为 null、调用次数用 `steps` 估算，导致成本与调用数不可比；修复后取 Harness 累计的 `usage`。

第 2 周又修了两处**评测集/评测器**问题，写在 3.5 的"口径修正"里：缺少 `servings` 判定、EVAL-07/12 的题面人数没有注入偏好。这两处都属于"评测工具本身的 bug"，不修会把评测集的错误算成模型能力问题。

**第 1 周结论**：初版可运行、可复现、可演示；三种系统的失败模式已定位（rule 不懂问题、llm 过度保守漏答、agent 单食材过度保守）。**通过率不是本次的主要收获，失败模式才是第 2 周的输入。**

**第 2 周（已完成）：修订版 V2 与同集对比**

V2 在 V1 代码基础上通过 `VARIANTS` 开关切换，共 5 项改动（`--variant=v2` 生效，同一份代码复现两版，不维护两个分支）：

| # | 改动 | 实现位置 | 预期效果 | 实测结果 |
| --- | --- | --- | --- | --- |
| 1 | 工具结果缓存 `toolResultCache` | `harness.js` 工具调用段；命中记 `step.cached=true`、日志 `agent_tool_cached` | 降低重复检索的 tokens 与耗时 | **未兑现**：tokens 反升 25%，调用次数持平（3.2 次/例）；重复检索发生在不同食材组合上，缓存命中有限 |
| 2 | 时间预算复核 S7 `timeBudgetCheck` | `checkSuccess()`；错误码 `TIME_EXCEEDED`、`MISSING_COOKING_TIME` | 程序保证 `cooking_minutes ≤ max_minutes` | 生效：EVAL-11 的 8 分钟方案在两版都通过；未出现超时方案被判通过 |
| 3 | 单食材放宽（提示词第 11 条） | `agent.js` `buildAgentSystemPrompt()`；允许无 KB 条目时省略 `references` | EVAL-04 不再因"必须配菜"而拒绝 | **生效但未稳定**：0/3 → 2/3（蒸蛋羹 12 分钟、2 枚鸡蛋） |
| 4 | 份量与临期硬约束 S8 `preferenceCheck` | `checkSuccess()`；错误码 `MISSING_SERVINGS`、`SERVINGS_MISMATCH`、`NO_URGENT_INGREDIENT` | EVAL-12 份量等于偏好人数、方案至少用一种 critical/warn 食材 | 生效：EVAL-12 `servings=2`、使用 critical 豆腐；但人工仍 `partial`（搭配单薄） |
| 5 | 步数预算 8 → 10 | `aiConfig.js` `VARIANTS.v2.maxSteps` + `harness.js` 按版本取默认 | 缓解组合任务打满步数 | 部分有效：EVAL-07 仍有 1/3 打满 10 步；本质是缺任务分解，不是步数不够 |

**V1 / V2 同集对比**（同一 12 例评测集、同一模型 qwen-plus、同名同参数；每版 3 批共 36 次运行）：

| 指标 | V1 初版 | V2 修订版 | 变化 |
| --- | --- | --- | --- |
| 自动通过（36 次运行） | 29/36 = 80.6% | 31/36 = 86.1% | +2 次（+5.6pp） |
| 每批通过数 | 9/12、10/12、10/12 | 12/12、10/12、9/12 | 上限提高，波动增大 |
| 三批判定一致用例 | 11/12 | 7/12 | -4（EVAL-02/04/07/11/12 波动） |
| 人工"可直接使用"（代表批） | 9/12 = 75.0% | 10/12 = 83.3% | +1 例 |
| 单例平均耗时 | 6264ms | 9665ms | +54% |
| tokens/例 | 3703 | 4616 | +25% |
| 费用/例（估算） | ¥0.003238 | ¥0.003959 | +22% |
| 调用/例 | 3.2 | 3.2 | 持平 |

**逐例变化**（3 批通过次数，"=>"后为判定）：

| 用例 | V1 | V2 | 变化 |
| --- | --- | --- | --- |
| EVAL-01 | 3/3 | 3/3 | 持平（V2 改用 critical 豆腐） |
| EVAL-02 | **0/3** | 2/3 | 改进（V1 三批均被消耗不一致/弃答拦下） |
| EVAL-03 | 3/3 | 3/3 | 持平 |
| EVAL-04 | **0/3** | **2/3** | 改进（核心收益：单食材兜底） |
| EVAL-05 | 3/3 | 3/3 | 持平 |
| EVAL-06 | 3/3 | 3/3 | 持平 |
| EVAL-07 | 2/3 | 2/3 | 持平（自动通过但人工 `partial`：菜名凑数） |
| EVAL-08 | 3/3 | 3/3 | 持平 |
| EVAL-09 | 3/3 | 3/3 | 持平 |
| EVAL-10 | 3/3 | 3/3 | 持平 |
| EVAL-11 | 3/3 | **2/3** | 退化（1 批 133s、耗尽预算） |
| EVAL-12 | 3/3 | **2/3** | 轻微退化（1 批 64ms 异常拒答），人工由 pass 降为 partial |

**反馈处理记录**（反馈条目 → 是否采纳 → 对应改动 → 复测结果）：

| 反馈条目 | 是否采纳 | 对应改动 | 复测结果 |
| --- | --- | --- | --- |
| 单食材场景完全拒绝（EVAL-04） | 采纳 | 提示词第 11 条 + 允许无 KB 条目时省略引用 | 0/3 → 2/3，仍未稳定 |
| 份量/临期偏好未落实（EVAL-12） | 采纳 | S8 复核 + 提示词第 12 条 + 评测集注入 `servings` | 硬约束通过；人工仍 `partial` |
| 组合类时延过长（16.9s） | 部分采纳 | 工具缓存 + 步数 8→10 | 未改善：平均 9.7s、最长 17.8s、出现 133s 极端值 |
| tokens 是 llm 的 4 倍 | 未采纳 | 缓存不足以抵消提示词变长带来的输入增长 | tokens 反升 25%，列入遗留问题 |

**第 2 周结论**：V2 用 5 项改动把"单食材弃答"和"偏好不合规"两个真实缺口改进到"多数情况可用"，但整体只提升了 5.6pp，且以 +54% 耗时、+25% tokens、稳定性下降（一致用例 11→7）为代价。**这说明在 12 例的规模上，提示词与复核的边际收益已经很小；下一步不该继续加规则，而应该做任务分解与缓存失效分析。**

**第 2 周的命令（可复现）**：

```bash
node scripts/eval.js --systems=agent --variant=v1 --out=data/eval-result-v1-run2.json
node scripts/eval.js --systems=agent --variant=v2 --out=data/eval-result-v2-run1.json
node scripts/annotate-human-judge.js data/eval-result-v2-run1.json
node scripts/eval-compare.js          # 汇总 3 批 × 2 版的通过次数与均值
```

**阶段演示**：

- 第 1 周演示：`node scripts/eval.js --systems=rule,llm,agent --variant=v1` 现场跑 12 例，展示三系统对照与 EVAL-04 的拒绝日志；`node scripts/agent-demo.js "用冰箱里的临期食材做今晚的菜"` 展示单次闭环。
- 第 2 周演示：同一命令切 `--variant=v2`，并列展示 EVAL-04（V1 拒绝 vs V2 蒸蛋羹）与 EVAL-12（V1 未声明份量 vs V2 `servings=2`）；再跑 `node scripts/eval-compare.js` 展示 3 批 × 2 版的通过次数与"稳定性下降"的事实。

**遗留问题与集成任务（按影响程度排序，第 2 周复测后更新）**：

| 序号 | 问题 | 状态 | 影响 | 下一步 | 验收方法 |
| --- | --- | --- | --- | --- | --- |
| 1 | 单食材场景过度拒绝（EVAL-04） | 已改，未稳定 | 高：冰箱只剩一两种食材是高频场景 | 第 3 周加强"必答"约束并复核 | 连续 3 批均给出方案 |
| 2 | 份量与临期优先（EVAL-12） | 硬约束已达标 | 中高：形式合规但搭配单薄 | 第 3 周 | 人工 `pass` 占比 ≥2/3 |
| 3 | 时延长尾（最长 17.8s，另有 133s 极端值） | 未解决 | 中：组合场景等待偏久 | 任务分解 + 检索并发 | P90 ≤ 12s |
| 4 | tokens 是 llm 的 4.3 倍（4616 vs 1082/例） | 未解决（V2 反升 25%） | 中：长期成本偏高 | 提示词瘦身、工具结果摘要化 | 同集 tokens 下降 ≥20% 且通过率不降 |
| 5 | V2 稳定性下降（一致用例 11→7） | 新发现 | 中：同一代码波动变大，单批评测不可信 | 采样次数提高到 5 批，报告中位数 | 一致用例回升到 ≥10/12 |
| 6 | 组合任务缺任务分解（EVAL-07 打满步数） | 未解决 | 中：步数从 8 提到 10 仍打满 | 先规划"N 道菜主料"再逐道检索 | EVAL-07 不再出现 `max_steps_reached` |
| 7 | 部分方案引用偏少（如 EVAL-01 仅 1 条） | 未解决 | 低：可溯源但依据单薄 | 第 3 周 | 每个方案 ≥2 条真实引用或说明单菜谱 |
| 8 | AI 超时降级未纳入评测集 | 未解决 | 低：已有 `LLM_TIMEOUT` 分支与实验6 测试 | 集成阶段 | 注入超时后返回明确提示且不崩 |
| 9 | 与基础软件尚未集成（前端按钮、消耗确认 UI） | 未解决 | 中：当前只能 CLI/脚本运行 | 集成任务 | 前端"生成方案→展示→记录消耗"走通一次真实流程 |

**集成任务**：把 `runAgentTask` 接入前端"生成方案"按钮；方案展示页显示 `used_items`、`references`、`notes`、`servings`；"记录消耗"按钮复用 `mark_consumed` 的确认流程（展示将扣减的食材与数量，用户确认后写库）。验收：一次真实操作完成"输入→方案→确认消耗→库存变化"，且日志可查。

**仓库与路径**（原型、配置样例、测试集、运行说明均已入库）：

| 内容 | 路径 |
| --- | --- |
| 原型代码 | `fridge-matcher/src/services/harness.js`、`agent.js`、`tools.js`、`ragService.js`、`planService.js` |
| 集中配置 | `fridge-matcher/src/config/aiConfig.js`（配置样例见 `.env.example`） |
| 评测集 | `fridge-matcher/data/eval-set.json`（EVAL-07/12 含 `preferences.servings`） |
| 评测执行器 | `fridge-matcher/scripts/eval.js`、`scripts/annotate-human-judge.js`、`scripts/eval-compare.js` |
| V1 评测结果 | `fridge-matcher/data/eval-result-v1.json`（三系统代表批，含人工判断）、`-run2/-run3.json`（agent 追加批） |
| V2 评测结果 | `fridge-matcher/data/eval-result-v2-run1/-run2/-run3.json`（`run1` 含人工判断） |
| 修正前留档 | `fridge-matcher/data/eval-result-v1-prev.json`（第 1 周旧口径结果，仅供对照） |
| 运行说明 | 见文末"运行说明"与 `fridge-matcher/README.md` |
| 运行日志 | `fridge-matcher/logs/agent-<task_id>.json` |

**两个版本的 Commit/Tag**：V1 初版对应本次提交的 Commit（提交后回填，见文末命令）；V2 修订版在第 2 周单独提交，建议打 Tag `exp7-v1`、`exp7-v2` 便于对照。当前仓库状态：分支 `main`，remote `https://github.com/Usagiiiii/dev_project.git`。

### 3.7 图与证据编号说明

> 以下为操作步骤与文字说明，截图请按编号插入（截图插入位置：▲图N）。

- **图1**（架构与数据流）：展示 3.3 的数据流图（用户输入 → 预处理 → Agent 循环与三工具 → 复核 S1~S6、V2 加 S7/S8 → 方案或拒绝 → 日志），标出"待接入基础软件"的位置。▲图1
- **图2**（集中配置与评测集）：上半张打开 `src/config/aiConfig.js`，展示 `MODEL_CONFIG`、`VARIANTS`（V1/V2 的 5 个开关与 `maxSteps` 8/10）、`PRICING` 与 `configSnapshot()`（确认快照中无密钥）；下半张打开 `data/eval-set.json`，展示 12 个统一编号用例与 EVAL-07/12 的 `preferences.servings` 4/2。▲图2
- **图3**（端到端主链路演示）：执行 `node scripts/agent-demo.js "用冰箱里的临期食材做今晚的菜"`，展示逐次工具调用（query_inventory → search_recipe）、复核结果与最终方案（`servings`、`cooking_minutes`、`steps`、`references`），证明链路真实调用模型而非固定回答。▲图3
- **图4**（三系统基线汇总）：展示 `data/eval-result-v1.json` 的 `summary` 与 `summary_human`（该文件即 `--systems=rule,llm,agent --variant=v1` 的产物）：rule 8/12（66.7%，人工 5/4/3）、llm 10/12（83.3%，9/2/1）、agent V1 9/12（75.0%，9/2/1）。▲图4
- **图5**（V1/V2 三批对照与边界拦截）：执行 `node scripts/eval-compare.js`，展示逐例 3 批通过次数、V1 29/36 与 V2 31/36、耗时 6264ms → 9665ms、一致用例 11/12 → 7/12；同图附 `data/eval-result-v2.json` 中 EVAL-12 的 `SERVINGS_MISMATCH`（"方案份量 1 人，期望 2 人"）作为 S8 拦截与边界样例证据。▲图5
- **图6**（提交与推送）：在用户自己的终端执行文末两段命令，展示两次 `git commit` 的 hash、两个 Tag（`exp7-v1`/`exp7-v2`）与 `git push origin main --tags` 的 `main -> main` 输出。▲图6

## 4. 实验小结

本次实验把 `fridge-matcher` 的核心 AI 能力从"实验5 的单轮问答、实验6 的 Agent 演示"收敛为一个可评测的原型：Agent 负责多步决策，三个工具负责库存与检索的事实来源，RAG 提供菜谱依据，Harness 用 S1~S8 做程序复核。围绕它构造了 12 个统一编号的评测用例（正常 6、信息不足 3、越界 3），用同一批输入、同一套判定规则对比了无 AI 规则基线、直接调用模型基线，以及初版与修订版两代原型。

结果与预期不完全一致，这是本次最有价值的部分。加入份量判定后，四个系统的自动通过率是 66.7% / 83.3% / 80.6% / 86.1%，但错的地方完全不同：规则基线错在"不读问题"（越界请求照答、四人份给一人餐），直接模型错在"整体误判"（库存充足却弃答），初版原型错在"单食材过度保守 + 组合任务耗尽预算"。如果只看通过率，会得出"原型和直接调用模型差不多、成本却高 4 倍"的结论；加上人工判断后，规则基线的 66.7% 实际只有 41.7% 可直接使用（12 例中 8 例输出同一道汤），原型的价值才显现为"不虚构、不越界、可溯源、能完成直接模型弃答的场景"。

第 2 周的修订验证了"提示词 + 复核"能改什么、不能改什么。V2 的 5 项改动把 EVAL-04（单食材）从 0/3 提到 2/3、EVAL-02 从 0/3 提到 2/3，EVAL-12 的份量硬约束也通过了复核；但整体只提升 5.6pp，代价是耗时 +54%、tokens +25%、三批一致用例从 11 降到 7。**最反直觉的一条是工具缓存没有降本**：重复检索发生在不同食材组合上，同参数缓存命中有限，而提示词变长带来的输入增长更确定。还有一条边界值得记住：S8 能保证"份量数字对"，保证不了"两人份够吃"——EVAL-12 形式合规但人工仍判 `partial`。

评测过程中修了四处会直接导致错误结论的问题：agent 的 tokens/calls 取错、模型明确拒绝被误记为"不确定"、判定缺少 `servings` 校验、评测集把"两个人/四个人"写进题面却没有注入偏好。前两处修复前 llm 基线是 5/12、修复后 11/12；后两处修复前 V1 的 83.3%/91.7% 是虚高的。这提醒我，**评测工具本身也需要被验证**，否则会把评测器的 bug 当成模型的能力问题。同样，12 例单批的波动（同一代码 9~12 之间）说明小样本评测必须多批采样，报告里给出的都是 36 次运行的合并结果。

## 运行说明

```bash
# 1. 安装依赖并准备环境（密钥放 .env，不入库）
cd fridge-matcher
npm install
copy .env.example .env      # 填写 LLM_API_URL / LLM_API_KEY / LLM_MODEL=qwen-plus

# 2. 初始化数据库与样例数据
npm run seed

# 3. 单次闭环演示（真实模型）
node scripts/agent-demo.js "用冰箱里的临期食材做今晚的菜"

# 4. V1 基线评测（三系统同批）
node scripts/eval.js --systems=rule,llm,agent --variant=v1 --out=data/eval-result-v1.json
node scripts/annotate-human-judge.js data/eval-result-v1.json

# 5. V1 追加两批（只看 agent，用于 3 批稳定性）
node scripts/eval.js --systems=agent --variant=v1 --out=data/eval-result-v1-run2.json
node scripts/eval.js --systems=agent --variant=v1 --out=data/eval-result-v1-run3.json

# 6. V2 修订版三批对照
node scripts/eval.js --systems=agent --variant=v2 --out=data/eval-result-v2-run1.json
node scripts/annotate-human-judge.js data/eval-result-v2-run1.json
node scripts/eval.js --systems=agent --variant=v2 --out=data/eval-result-v2-run2.json
node scripts/eval.js --systems=agent --variant=v2 --out=data/eval-result-v2-run3.json

# 7. 汇总 V1/V2（逐例通过次数、每批通过率、均值、稳定性）
node scripts/eval-compare.js

# 8. 回归测试
node --test tests/agent.test.js tests/rag.test.js tests/api.test.js
```

注意：评测脚本使用独立库 `data/eval-fridge.db`，每个用例前重建库存与偏好，不会影响主库 `data/fridge.db`；无密钥时自动进入 mock 模式，此时结果仅用于链路验证，不能作为能力评测数据。真实模型有随机性，**单批 12 例的通过数会在 9~12 之间波动，结论以 3 批合并的 36 次运行为准**。

## 仓库与 Commit

- **仓库路径**：`D:\dev_project\p1\dev_project`（原型位于子目录 `fridge-matcher`）。
- **远端**：`https://github.com/Usagiiiii/dev_project.git`（分支 `main`）。
- **V1 提交内容**：`src/config/aiConfig.js`、`data/eval-set.json`、`scripts/eval.js`、`scripts/annotate-human-judge.js`、`data/eval-result-v1.json`（及 run2/run3、`-prev.json` 留档）、`package.json`、`README.md`、本报告第 1 周部分。
- **V2 提交内容**：`src/services/agent.js`（提示词第 11/12 条、`servings` 协议）、`src/services/harness.js`（S8 与按版本步数）、`src/config/aiConfig.js`（`VARIANTS` 5 项开关）、`tests/agent.test.js`（固定 `variant:'v1'`）、`scripts/eval-compare.js`、`data/eval-result-v2-run1/-run2/-run3.json`、本报告第 2 周部分。
- **V1 初版 Commit**：`________`（提交后回填；Tag `exp7-v1`）。
- **V2 修订版 Commit**：`________`（提交后回填；Tag `exp7-v2`）。

```bat
cd /d D:\dev_project\p1\dev_project
git status

REM 第一次提交：V1 初版 + 第 1 周报告
git add fridge-matcher/src/config/aiConfig.js fridge-matcher/data/eval-set.json ^
        fridge-matcher/scripts/eval.js fridge-matcher/scripts/annotate-human-judge.js ^
        fridge-matcher/data/eval-result-v1.json fridge-matcher/data/eval-result-v1-run2.json ^
        fridge-matcher/data/eval-result-v1-run3.json fridge-matcher/data/eval-result-v1-prev.json ^
        fridge-matcher/package.json fridge-matcher/README.md fridge-matcher/logs ^
        "实验7-软件核心AI能力原型设计与开发.md"
git commit -m "实验7：核心AI能力原型初版与基线评测（V1）"
git tag exp7-v1

REM 第二次提交：V2 修订版 + 第 2 周报告
git add fridge-matcher/src/services/agent.js fridge-matcher/src/services/harness.js ^
        fridge-matcher/src/config/aiConfig.js fridge-matcher/tests/agent.test.js ^
        fridge-matcher/scripts/eval-compare.js fridge-matcher/data/eval-result-v2-run1.json ^
        fridge-matcher/data/eval-result-v2-run2.json fridge-matcher/data/eval-result-v2-run3.json ^
        "实验7-软件核心AI能力原型设计与开发.md"
git commit -m "实验7：V2 修订版与同集对照评测（单食材放宽/S8份量与临期/步数预算）"
git tag exp7-v2

git push origin main --tags
```

提示：`.env` 与 `data/*.db` 已被 `.gitignore` 忽略，不会入库；`logs/agent-*.json` 作为失败证据会入库。若 `git push` 再次出现 `Failed to connect to github.com:443`，是 DNS 解析到了不可达节点，可在 `C:\Windows\System32\drivers\etc\hosts` 加入 `140.82.113.4 github.com` 后执行 `ipconfig /flushdns`（实验6 已验证可用）。提交后请把两个 Commit 号回填到本节两处 `________`。