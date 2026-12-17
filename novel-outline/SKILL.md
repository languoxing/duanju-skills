---
name: novel-outline
version: 2.0.0
description: "把小说改编成短剧大纲五件套（改编说明、人物表、爽点表、分集梗概、资产清单），产出 outline.json + Markdown + 单页评审报告，16 道质量门全由脚本确定性检查；另支持贴一份现成大纲只跑门的体检模式。零依赖。触发：改编大纲、短剧大纲、拆大纲、小说转短剧、adaptation outline。"
allowed-tools:
  - Read
  - Write
  - Bash
  - Task
  - Glob
triggers:
  - novel-outline
  - 改编大纲
  - 短剧大纲
  - 拆大纲
  - 小说转短剧
  - 大纲体检
  - adaptation outline
metadata:
  license: Apache-2.0
  requires:
    bins:
      - node          # >= 18，只用标准库，无 npm 依赖
  runtimes:
    - claude-code
    - codex
---

## novel-outline

> **管线位置**：第 ① 环。上游输入 小说原文（txt）；本环节产出 `outline.json`、`outline.md`；下游接 `novel-characters`、`novel-art`、`novel-script`、`novel-staging`、`novel-storyboard`。
> 全链路顺序与进位规则见仓库根 `README.md`：**上一步 `validate` 全绿才开下一步**。
> **输出契约（强制）**：本环节产物只落 `<项目根>/01-outline/`，文件名 `<剧名>-outline.json` / `<剧名>-outline.md` / `outline-report.html`；中间件（seed / roster / eps / merged / summary / 调试快照）一律进 `<项目根>/.work/`，不对外声明。`<项目根>` = `<交付根>/<剧名>/`，**一个剧一个项目根，不按试验批次另建目录**。完整规则见仓库根 `README.md`。

输入一本小说 + 目标参数，输出短剧改编大纲五件套。**四件模型写、一件脚本算**（资产清单从分集数据自动汇总）。

`{baseDir}` = 本文件所在目录。脚本 `{baseDir}/scripts/novel-outline.mjs`，零依赖，`node` 直接跑。

**边界（不做的事）**：不写剧本台词、不做分镜、不出图像/TTS 提示词。梗概是叙述体，出现引号对白就是越界——`validate` 会拦。想从小说拆角色设定（画像/形象提示词/设定图），那是 `novel-characters` 的活。

---

### Step 0 — 收参数 ⛔ 没答完不许开工

```bash
node scripts/qa.mjs ask 01 --source <剧名> --out <项目根>/01-outline/01-qa.json
```

命令把本步 7 个问题**一次整屏列出**。原样贴给用户，**一条一问一答**，每条都要用户自己给答复；默认值只作提示，**不预填、不预勾、不许替用户选**。

| 问题 | 落库字段 | 说明 |
| --- | --- | --- |
| 总共几集 | `params.episodes` | 分集数、场景上限 `4+⌈集数/10⌉` |
| 单集多少分钟 | `params.minutesPerEpisode`（派生 `thresholds.maxEpisodeSeconds`） | 时长门、剧本 `duration` 门 |
| 题材 | `params.genre` | 爽点类型 |
| 改编幅度（忠实／抽核／借壳） | `params.adaptMode` | 新增场景与合并人物的许可 |
| 必须保留／必须改掉的人或戏 | `params.preferences` | 报告（本轮还没门读，答「无」也要答） |
| 平台阈值要不要覆盖 | — | `scene-cap`、角色档位 |
| 从哪儿起手（原文／只诊断／复用 cast） | — | 走哪条分支 |

答完写回 `01-qa.json`，然后：

```bash
node scripts/qa.mjs check <项目根>/01-outline/01-qa.json    # 缺一条就 exit 4
node scripts/qa.mjs apply <项目根>/01-outline/01-qa.json <项目根>/01-outline/渡口-outline.json   # 落库 + 盖 qaHash
```

`check` 不过 → 停下来继续问，**不许拿默认值开工**。本步开工命令会自己再跑一次 `qa gate --steps 01`，前面任何一步没答完、或产物 `qaHash` 与答复不一致，都 `exit 4`，一行产物都不生成。

上一问没答完，不许出现下一问。

例外两条也要显式答进 Q7：用户手上已有 `cast.json` → 复用人物不重拆；用户贴的是已有大纲 → 只诊断、不重写。

平台阈值不同可以带上 `params.thresholds` 覆盖（默认：主角组 ≤ 5、重要配角 ≤ 10、功能性角色 ≤ 10、爽点间隔 ≤ 3 集）。**主场景上限不用配，随集数自动算**：4 + ⌈集数/10⌉，夹在 5–15（60 集 → 10）。这是 AI 短剧的数——场景是生成的没有搭景钱，放宽换观赏性；显式给 `maxPrimaryScenes` 才覆盖。**短篇（20–30 集）建议收紧角色档的阈值**，默认值是按 60 集以上给的。

**人物表从原文拆**——大纲是角色设定的上游，`characters` 块定下的分档、人物线与来源，下游 `novel-characters` 直接拿去当角色清单，不用再判断一遍谁重要。

例外是用户手上已经有 `cast.json`（此前单独跑过 `novel-characters`）：那就拿来当人物原料，角色、别名、关系都是现成的，不用重拆原文。分档按 `importance` 反向映射：protagonist/major → `lead`，supporting → `support`，minor → `functional`。

### Step 1 — 定位输入

材料优先级，写死：

1. 用户点名的**精读章节**
2. **章节目录 + 简介**
3. 全文**分卷摘要**（Step 2）

**禁止凭书名脑补内容**——一切判断基于给到的文本。落地手段：`adaptation.keep` 的关键取舍要附 `evidence`（原文逐字片段）。

直接粘正文的先落成 .txt，存在 `<项目根>/.work/` 下。**输出目录固定为 `<项目根>/01-outline/`**（`<项目根>` = `<交付根>/<剧名>/`）：用户显式指定交付根时以指定值为准，层级不变；**不再使用"原书同级目录"**。

### Step 2 — 分卷摘要（长文本才需要）

**这一步是脚手架，不是交付物**——分卷摘要是给没读过原文的模型压缩用的。两种情况直接跳到 Step 3：

- 短篇，单卷装得下
- **当前会话已经通读过原文**——不用再压缩一遍，也不用事后补档

长篇且没读过原文：

```bash
node {baseDir}/scripts/novel-outline.mjs chunk <book.txt> <workdir>
```

按章节标题分卷（默认每卷 15 章，`--per-volume` 可调），识别不出章节就按字数切。打印 `{"volumes": N, ...}`；`truncated: true` 就明确告诉用户尾部没扫到，别闷着。

每卷一个子代理（支持并发就**同一条消息里全部发出**）：读 `{baseDir}/references/volume-pass.md`，读 `<workdir>/vol-NN.txt`，把卷摘要写到 `<workdir>/summary-NN.json`，只回一句「done NN」。

### Step 3 — 快版骨架 → 用户拍板 ⛔

读 `{baseDir}/references/outline-pass.md` 和 `{baseDir}/references/schema.md`，照着做。产出骨架四块（adaptation / characters / scenes / beats），写成 `<workdir>/outline.json`。

```bash
node {baseDir}/scripts/novel-outline.mjs validate <workdir>/outline.json --stage beats
```

过了 beats 档，**把三件事摆给用户拍板：砍了哪条线、合了哪些人、大爆点落在第几集**。不点头不进 Step 4——快版错了只损失一轮骨架，分集写完才发现方向错，全废。

### Step 4 — 细版骨架

吸收用户意见改骨架，再过一次 `validate --stage beats`。用户没意见就直接进 Step 5。

### Step 5 — 分集梗概（分批）

**每批 ≤ 10 集**，能并发就并发。每个子代理拿到：拍板后的骨架四块、自己负责的集数区间、区间内的爽点，读 `{baseDir}/references/episode-pass.md` 照着写，产出写到 `<workdir>/eps-NN.json`。

合并时按 ep 排序拼进 outline.json 的 `episodes`。

### Step 6 — 校验 ⛔ 不能跳

```bash
node {baseDir}/scripts/novel-outline.mjs validate <输出目录>/<书名>-outline.json
```

16 道质量门全部是代码，不是给你读的清单：单集 ≤90 秒（90×4.5＝405 字，装不下就加集数）、集数 = ceil(总台词字数÷405)（大纲给了 params.totalChars 才查）、主角组 1–5 人、重要配角 ≤ 10、功能性角色 ≤ 10、主场景不超上限（随集数动态，60 集 → 10）、叙事道具 ≤ 8 件、一次性场景有规避方案、爽点间隔 ≤ 3 集无真空、第 1 集有钩子、大爆点不压最后一集、每集三栏齐全、三人同框有拆解、生成难点进预警、引用完整无失业角色无空转场景无零集道具、叙述体无对白。

**有违规逐条修，改完重跑，直到通过。**

骨架定稿时顺手把强化包的 `stages` / `rules` / `costs` 填上（见下文“强化包”），分集时保证每条规矩至少破一次、每项代价至少兑现一次；交付前再跑 `node {baseDir}/scripts/novel-outline.mjs arc <outline.json>`——基础 16 门和强化包两边都过，才算写完。

### Step 7 — 输出与汇报

```bash
cd <输出目录>
node {baseDir}/scripts/novel-outline.mjs render <书名>-outline.json --md   > <书名>-outline.md
node {baseDir}/scripts/novel-outline.mjs render <书名>-outline.json --html > outline-report.html
```

报告界面默认中文；用户要英文界面就加 `--lang en`（或在 outline.json 顶层写 `lang` 字段，`--lang` 优先）。只翻译界面文案，数据内容（爽点类型、梗概、质量门文案）原样出。

report 里自带：KPI 带、关键决策（拍板三件事，大爆点列表和角色位统计自动算）、爽点时间轴（空档标在轴上，超阈值变红）、每集调度矩阵、场景概览卡、资产量折算、质量门（✓/✗ 烘进页面，未过弹病灶横幅）、导出 JSON 按钮（下载的就是 outline.json 原样）。

汇报一句话说清：几集、几个角色几个场景、爽点分布、报告路径；被截断或有没过的门要明说。

最终落地：

```
<输出目录>/
├── <书名>-outline.json
├── <书名>-outline.md
└── outline-report.html            ← 双击就能开
```

⛔ **报告没落盘 = 本环节没跑完**。跑完 `render --html` 后必须执行：

```bash
node {baseDir}/../scripts/report-gate.mjs <项目根> --only 01
```

gate 未绿，不得汇报「已完成」，先修报告再继续。全链末端跑一次不带 `--only` 的 gate，6/6 绿才算交付。

---

## 强化包（可选，悬疑 / 恐怖 / 长线题材推荐）

16 道门保的是结构不塌，保不了“每集都在破规矩”的压强。补三块数据，用 `arc` 命令查（字段缺失就整块跳过，不影响基础 16 门）：

- `stages`：弧线分段 `{name, from, to}`，从第 1 集连续覆盖到最后一集，不许重叠、不许留空
- `rules`：世界硬规矩，至少 3 条 `{id, name, statement, brokenIn:[集]}`；每条至少被破一次
- `costs`：能力代价，至少 2 项 `{id, name, payoff, paidIn:[集]}`；每项至少兑现一次
- `episodes[].arc`：可选段名，填了就必须落在该段区间内

填了这三块，`render` 会在 md 与 html 报告里多出第 09 节「九段弧线 · 硬规矩 · 能力代价」（质量门顺延为第 10 节）；不带这些字段的老大纲，报告版面与原来完全一致。

九段弧线按比例缩放（不是死表，按集数取整后连续覆盖）：

| 段 | 占比 | 干什么 |
| --- | --- | --- |
| ①钩子期 | 10–12% | 立人设、立规矩、给第一个异常 |
| ②铺垫 | 10–12% | 交代目标与入口，第一次破小规矩 |
| ③加压 | 12–15% | 单元案连续发生，反派浮出 |
| ④冲突升级 | 15–18% | 正面对上，主角第一次付代价 |
| ⑤喘息口 | 6–8% | 喜剧或情感缓冲，只埋一个轻钩 |
| ⑥小翻盘+坑 | 12–15% | 赢一次，但赢来更大的坑 |
| ⑦大危机 | 12–15% | 退路封死、同伴受损、至暗时刻 |
| ⑧终极反转 | 12–15% | 真相反转、决战、反派清算 |
| ⑨结局闭环 | 4–8% | 兑现承诺，留续作钩 |

24 集示例：1–3 / 4–6 / 7–9 / 10–12 / 13–14 / 15–17 / 18–20 / 21–23 / 24。

规矩不是设定集，是恐怖的度量衡：观众先学会规矩，再看着它一条条被破；每条破立都要有代价，否则规矩只是台词。

---

## 体检模式

用户贴一份**已有大纲**只想要诊断：转成 outline.json（缺的字段问用户或标注缺失），然后：

```bash
node {baseDir}/scripts/novel-outline.mjs checkup <outline.json>   # 终端 ✓/✗
node {baseDir}/scripts/novel-outline.mjs render <outline.json> --html > outline-report.html
```

质量门面板就是诊断书。未过的门不阻止渲染——要的就是把病灶摆出来看。

## 联动更新

用户改了上游就跑一次 `validate`，报错会点名下游哪里断了：合并人物后哪些集还引用着被删的 ID、砍场景后哪些集空转、爽点挪动后哪里出现真空区。**不要靠记忆提示联动，靠校验器。**

## 边界

- 单次上限 60 卷（每卷 15 章约 900 章）。超了明确报 `truncated`，不静默截断
- 阈值是参数不是圣旨：平台不同就用 `params.thresholds` 覆盖，别改代码
- 报告界面内置中英（`--lang`，默认中文、或跟 outline.json 的 `lang` 字段）：界面文案与质量门标签翻译，数据内容（爽点类型、梗概、人名）与门的失败详情保持原文
- 五件套的第五件（资产清单）永远是算出来的，模型手写必漏

## 自测

```bash
node {baseDir}/scripts/selftest.mjs
```

260 项断言，不调模型、不花额度。16 道质量门每一道都有击穿用例——证明它真的会拦。改完脚本先跑这个。

## 自带样例

`{baseDir}/examples/渡口-outline.json`：把短故事《渡口》（novel-characters 的自带样例）改编成 6 集 × 2 分钟的微型大纲，四角色三场景四爽点，全部质量门通过。当质量基准，也是自测夹具。
