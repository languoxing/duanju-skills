---
name: novel-characters
description: "从小说或短故事拆出角色表、人物画像、形象与音色提示词（含五面板角色设定稿的完整版面指令），产出 JSON + Markdown + 可交互报告，报告语言可指定。零依赖、不出图。触发：拆小说角色、分析人物、人物画像、角色卡、character sheets from a novel。"
allowed-tools:
  - Read
  - Write
  - Bash
  - Task
  - Glob
metadata:
  version: 2.0.0
  triggers:
    - novel-characters
    - 拆角色
    - 拆书角色
    - 小说角色
    - 人物画像
    - 角色卡
    - 三视图
    - character sheet from novel
  license: Apache-2.0
  requires:
    bins:
      - node          # >= 18，只用标准库，无 npm 依赖
  runtimes:
    - claude-code
    - codex
---

## novel-characters

> **管线位置**：第 ② 环。上游输入 `novel-outline` 的 `outline.json`；本环节产出 `cast.json`、`cast.md`；下游接 `character-refs`、`novel-art`、`novel-script`。
> 全链路顺序与进位规则见仓库根 `README.md`：**上一步 `validate` 全绿才开下一步**。
> **输出契约（强制）**：本环节产物只落 `<项目根>/02-characters/`，文件名 `<剧名>-cast.json` / `<剧名>-cast.md` / `characters-report.html`；中间件（seed / roster / eps / merged / summary / 调试快照）一律进 `<项目根>/.work/`，不对外声明。`<项目根>` = `<交付根>/<剧名>/`，**一个剧一个项目根，不按试验批次另建目录**。完整规则见仓库根 `README.md`。

输入一篇小说/短故事，输出每个角色的：人物画像、形象提示词、音色提示词、角色设定图的版面指令。

**本 skill 不出图，只产提示词。**出图是下游的事——它要选模型、选画风、选画幅，那三件事在这里一个都答不了。

`{baseDir}` = 本文件所在目录。脚本 `{baseDir}/scripts/novel-characters.mjs`，零依赖，`node` 直接跑。

**运行环境**：Claude Code 和 codex 都能跑，没有差别——这条管线全是 node 脚本加模型读写，不碰任何本机可执行文件。

---

### Step 0 — 开工前收需求 + 报告语言 ⛔ 没答完不许动手

```bash
node scripts/qa.mjs ask 02 --source <剧名> --out <项目根>/02-characters/02-qa.json
```

命令把本步 5 个问题**一次整屏列出**。原样贴给用户，**一条一问一答**，每条都要用户自己给答复；默认值只作提示，**不预填、不预勾、不许替用户选**。

| 问题 | 落库字段 | 说明 |
| --- | --- | --- |
| 主角组最多几个人 | `null`（建议 `params.maxLeads`） | 角色档位 |
| 配音怎么做 | `null`（建议 `params.voiceMode`） | 音色提示词一致性 |
| 画风定哪套 | `null`（建议 `params.style`） | 画风锚 |
| 角色名允许改吗 | `null`（建议 `params.allowRename`） | 改名许可 |
| 手上有没有现成的角色设定图 | `null` | 是否走 character-refs |

答完写回 `02-qa.json`，然后：

```bash
node scripts/qa.mjs check <项目根>/02-characters/02-qa.json    # 缺一条就 exit 4
node scripts/qa.mjs apply <项目根>/02-characters/02-qa.json <项目根>/02-characters/<剧名>-cast.json   # 落库 + 盖 qaHash
```

`check` 不过 → 停下来继续问，**不许拿默认值开工**。本步开工命令会自己再跑一次 `qa gate --steps 01,02`，前面任何一步没答完、或产物 `qaHash` 与答复不一致，都 `exit 4`，一行产物都不生成。

上一问没答完，不许出现下一问。

`null` = 现有 schema 没有承接字段，答复只进 `qa.json` 与报告（README §7 已登记）
**报告语言**（另设，不进问答清单）：

用户可以指定语言，比如「用英文」「--lang en」「日本語で」。**没说就是中文（`zh`）。**

这个 `lang` 会一路传下去：第二趟生成角色卡时决定人类可读字段用什么语言，`validate` 和 `render` 也都要带上。

**界面文案分两种情况：**

- `zh` / `en` / `ja` —— 内置，不用管
- **其他任何语言** —— 你要现场翻一份。跑

  ```bash
  node {baseDir}/scripts/novel-characters.mjs ui-template <lang>
  ```

  它打印一份英文骨架，把每个值翻译成目标语言，整块放进 `cast.json` 顶层的 `ui` 字段。渲染时会合并进内置表。

  **不给 `ui` 的话 `validate` 会直接报错**——否则报告会是「角色内容是法语、界面标签是英文」的半吊子状态。

支持的语言不受内置表限制，法语韩语西班牙语都能出完整报告。

### Step 1 — 定位输入

用户给文件路径就直接用。直接粘正文的，**先落到一个临时 .txt**——后面校验「引文是否逐字」要拿原文比对，没有原文文件这步就没法做。

输出目录固定为 `<项目根>/02-characters/`（`<项目根>` = `<交付根>/<剧名>/`）：用户显式指定交付根时以指定值为准，层级不变；**不再使用"原书同级目录"**。中间件写 `<项目根>/.work/`。

**有 `outline.json`（novel-outline 的产出）就一起要过来，走 seed**——大纲是角色设定的上游，它的 `characters` 块已经定死了角色清单：

```bash
node {baseDir}/scripts/novel-characters.mjs seed <outline.json> > <workdir>/seed.json
```

搬过来的是大纲已经拍板的事实，留空的是这一层才该做的设计：

| outline 的字段 | seed 之后 |
| --- | --- |
| `id` | 原样保留成角色码——下游 script / storyboard 用它引用角色 |
| `name` | 角色表就照这份，**不再自己判断谁该进** |
| `tier` | 映射成 `importance`：`lead` → `protagonist`、`support` → `supporting`、`functional` → `minor` |
| `arc` | 直接落进 `persona.arc` |
| `role` / `from` | 进 `seedNote`——定位（女主 / 反派）与「由原著的谁合并而来」，扫原文时知道该收哪几条线的戏 |

留空待填：`aliases`（要读原文才知道）、`oneLiner`、`persona` 其余各项、`image`、`voice`。**seed 出来的是骨架不是成品**，直接跑 `validate` 会报一堆字段缺失，那是预期的——后面 Step 2–6 就是来填它的。

两处口径要守住：

- **大纲定的分档不要推翻**。谁重要是改编阶段拍板的事，这一层只负责把定下来的人做深。真觉得分档不对，回去改大纲，别在这里悄悄改一个不一样的
- **主角组内部可以细分**。outline 的 `lead` 是「男女主 + 主反派」一整组，对应 `protagonist` 与 `major` 两档，seed 一律给 `protagonist`；照 `seedNote` 里的定位把主角之外的改成 `major`，这不算推翻分档

**没有 `outline.json` 也照常跑**，本 skill 不依赖它——跳过 seed，从 Step 2 开始自己从原文拆角色表。

### Step 2 — 分块

```bash
node {baseDir}/scripts/novel-characters.mjs chunk <book.txt> <workdir>
```

打印 `{"chunks": N, ...}`。

- **N == 1**：跳过 Step 3，直接在当前会话读原文做第一趟，结果自己写成 `<workdir>/roster-00.json`
- **N > 1**：进 Step 3
- `truncated: true`：明确告诉用户尾部没扫到，别闷着

### Step 3 — 第一趟扫描（仅 N > 1）

**当前环境支持子代理就并发**（Claude Code 的 Task、codex 的 subagent）：每块一个子代理，**所有调用放在同一条消息里**才是真并发。不支持就一块一块串行读，结果一样，只是慢。

每个子代理的任务：
1. 读 `{baseDir}/references/roster-pass.md`，照它执行
2. 读 `<workdir>/chunk-NN.txt`
3. 把 roster JSON 写到 `<workdir>/roster-NN.json`
4. 只回一句「done NN，抽到 X 个角色」

### Step 4 — 归并 + 复核

```bash
node {baseDir}/scripts/novel-characters.mjs merge <workdir> | tee <workdir>/merged.json
```

落到 `merged.json` 不只是留档：Step 6 的 assemble 靠它拿同档角色的戏份顺序。

按名字+别名精确收敛（某块把「陆」列成「陆行远」的别名，两条就并成一个人），notes 累加、quotes 去重，按出现块数降序——出现的块越多戏份越重。

输出是 `{ "characters": [...], "mergeCandidates": [...] }`。**`mergeCandidates` 要逐条复核**：精确匹配只能收敛两块恰好写了相同称呼的情况，剩下的是语义判断，脚本做不了。候选来自名字包含关系（`「陆」⊂「陆行远」`）——是强信号不是判决，同姓的父子、兄弟就不能合。候选之外你自己看出来的同人（「陆先生」和「行远」没有包含关系，不会进候选）也要合。

要合并就写一份 merges.json 再落地：

```json
{ "merges": [{ "keep": "陆行远", "absorb": ["陆", "陆先生"] }] }
```

```bash
node {baseDir}/scripts/novel-characters.mjs merge <workdir> --apply merges.json | tee <workdir>/merged.json
```

`keep`/`absorb` 用名字或任一别名定位都行，找不到会直接报错。输出仍带 `mergeCandidates`，剩下的都确认是不同的人（或清空）再进下一步。没有要合的就直接往下走——但 `merged.json` 必须留着。

### Step 5 — 选角

取前 N 位。默认 30，用户说了就听用户的。剩下的角色在最后汇报里提一句「还识别出 X 位没做画像」。

### Step 6 — 第二趟出卡

每个角色一份，同样能并发就并发。

每份任务拿到：
- `{baseDir}/references/profile-pass.md` 和 `{baseDir}/references/schema.md`（读它们，照着做）
- **报告语言 `lang`**（Step 0 定的）
- 该角色归并后的 `name` / `aliases` / `notes` / `quotes`
- **同批其他角色的名字**（避免长相声线撞车）

按 `profile-pass.md` 完成身份—外观语义自检后再交卡：人物档案、**锚定图**、**三视图**（不需要时写理由）三处不能各说一种身份。大纲决定名单和改编取舍，原文观察补足外形依据；不要只给大纲而跳过 Step 2–4 的原文扫描。

**资产编号**：每个角色有稳定的 `C01` 号（`code` 字段，缺省按戏份顺序自动生成），报告卡头与 Markdown 标题都带这个号。它与场景 `S01`、道具 `P01` 是同一套命名，出图文件按 `C01_陈拾_锚定图.png` 存，对包时按号找。**编号不进图片提示词**，只用于文件名与对包。

角色卡 JSON 写到 `<workdir>/card-<slug>.json`。**断点续跑**：`card-<slug>.json` 已存在的角色不必重跑。

**同时写一段故事摘要**：用 `lang` 指定的语言，3–5 句，交代时空背景、核心情境、这几个人聚在一起的由头。短篇直接从原文写；长篇从各块的 roster note 归纳。不剧透结局，不写成推荐语。写到 `<workdir>/summary.txt`。非内置语言的话，把 Step 0 翻好的 ui 整块存成 `<workdir>/ui.json`。

然后合成 cast.json——**用 assemble，不要手拼**（手拼会丢字段、写错顶层键）：

```bash
node {baseDir}/scripts/novel-characters.mjs assemble <workdir> \
  --source <书名> --lang <lang> \
  --out <输出目录>/<书名>-cast.json
```

坏卡会被逐个点名——哪份 `card-*.json` 坏了就只重跑那个角色，其他不用动。

同档角色的先后是戏份顺序，来自 Step 4 留下的 `<workdir>/merged.json`（assemble 自动读，也可用 `--order` 指别的文件）。报告左栏「按戏份排序」的序号就靠它——看到「同档角色将按文件名序」的警告说明 merged.json 丢了，回 Step 4 重新生成。

### Step 7 — 校验 ⛔ 不能跳

```bash
node {baseDir}/scripts/novel-characters.mjs validate <cast.json> --book <book.txt>
```

**`<book.txt>` 是要拿来做「引文逐字」对账的全文。** 单本书就传 `原文/<书名>.txt`；如果项目是「剧本已写、原文 txt 没落盘」的情况，传项目根下由剧本拼出来的 `校验用全文.md`——**不能空着跑**，空着等于放过所有编造的引文。原文被截断的部分，引文也查不到，报告里要说明截断到哪。

记得带上 `--lang`（Step 0 定的）。检查：结构、`importance` 枚举、**引文逐字**、**锚定图/三视图不含人名**、**锚定图规格**（全身正面、纯底无场景、不夹版面词、男主须有正向体态）、**三视图规格**（16:9、五个面板、正面/90度/背面、无头、锁骨上方、纯白背景）+ **不需要三视图时必须写理由**、**语言分工**（人类字段跟随 `lang`；图片提示词跟随 `lang`；音色提示词永远英文）、以及**非内置语言必须带 `ui`**。

**有违规就按报错逐条修，改完重跑，直到通过。** 这四类错模型真的会犯——这套检查就是被真实输出打出来的。

### Step 8 — 输出

```bash
cd <输出目录>
node {baseDir}/scripts/novel-characters.mjs render <cast.json> --md   > <书名>-cast.md
node {baseDir}/scripts/novel-characters.mjs render <cast.json> --html > characters-report.html
```

语言取 `cast.json` 里的 `lang`，要临时覆盖就加 `--lang <code>`。

`render` 默认去 cast.json 同级的 `images/<slug>-sheet.png` 找图；图在别处就用 `--images <目录>`
指过去（任意路径）。**本 skill 不产生这些文件**——下游出完图，重跑一次 render 就能把图嵌进报告。

characters-report.html 的样式约定见 `{baseDir}/references/report-style.md`——要改样式先读它，别把它改回通用卡片墙。

复制口径（每张图一条完整文本，互不夹带）：锚定图、三视图各自一个复制按钮，文本＝**正向提示词 → 风格后缀 → 反向提示词**（反向永远在最后一行）；「复制锚定图整段」只给锚定图，不夹带三视图；反向提示词不再单独占一段。

最终落地：

```
<输出目录>/
├── <书名>-cast.json
├── <书名>-cast.md
├── characters-report.html         ← 双击就能开（本环节主交付）
└── images/                        ← 本 skill 不写这个目录
    └── <slug>-sheet.png           ← 下游出完图放这儿，render 会捡起来
```

### Step 9 — 汇报

一句话说清：角色数、报告路径。校验一次没过的话，说明修了什么。原文被截断要明确说清楚。

**不要说「已出图」或「已生成设定图」**——这一步不存在了，交付的是提示词。

⛔ **报告没落盘 = 本环节没跑完**。跑完 `render --html` 后必须执行：

```bash
node {baseDir}/../scripts/report-gate.mjs <项目根> --only 02
```

gate 未绿，不得汇报「已完成」，先修报告再继续。全链末端跑一次不带 `--only` 的 gate，6/6 绿才算交付。

---

## 风格预设（画面一致性）

本 skill 只写「这个人是谁」，**不写画风**——`profile-pass` 里禁止塞渲染风格，否则同一个人换场景就换画风。
画风由 `{baseDir}/references/styles.json` 提供，出图/出片时**整批追加**到提示词末尾。

| id | 名称 | 适用 |
|---|---|---|
| `guoman3d-warmteal` | 国漫3D·姜黄暖调 | 默认基准，皮克斯级 PBR、高调柔光、纯白影棚、姜黄暖调 |
| `guoman3d-coldink` | 国漫3D·玄青冷调 | 更硬的悬疑段落，暖色只做点缀 |
| `guoman3d-cinnabar` | 国漫3D·朱砂重彩 | 民俗仪式、庙会、单元案 |
| `guochao2d-paper` | 2D国潮·纸本质感 | 低成本、强统一 |
| `cinematic-lowkey` | 写实电影·低照度 | 接近实拍的国风悬疑 |
| `clay-stopmotion` | 黏土定格·微缩地宫 | 差异化、怪诞向 |

```bash
node {baseDir}/scripts/novel-characters.mjs styles                        # 列全部预设
node {baseDir}/scripts/novel-characters.mjs render <cast.json> --md --style guoman3d-warmteal
```

规则：

- **一部剧只选一个 id，全批共用**；中途换风格＝整批重出，不许逐张混用
- 角色锚定图用预设里的 `referenceZh` 段；分镜首帧、视频用 `shotZh` 段；**三视图不追加 `referenceZh`**，改用预设里的 `sheetZh` 替换模板占位符 `{{SHEET_TEX}}`——3D 风格出 3D 渲染质感，实拍风格出实拍质感，不会出现「非CG」撞「3D渲染」
- 预设里的 `negativeZh` 自动并进反向段末尾（与角色自己的反向词去重合并），复制出来就是完整一段，不用手工拼
- 风格段只追加在提示词末尾，**不改写前半段的对象描述**；换风格时对象描述一字不动
- `--style` 只影响报告里附的「风格卡」，不改 cast.json 本身

## 音纹图与配音（声音一致性）

音色提示词（`voice.prompt`，英文）给 TTS；**音纹图提示词**（`voice.figurePrompt`，中文，可省）是「声音档案可视化图」，用来在配音工具里锁住同一个声音。

- 音纹图规格固定：`制作人物声音档案音色音纹图` → 人物声音描述（年龄性别 / 音色 / 音区 / 语速 / 口音 / 底色）→ 画面要求（抽象声波音纹、简约科技风、纯色背景、只频谱波形、1:1、不要人像）→ 作用（AI 配音参考素材）
- **生成方式**：上传该角色**锚定图**当参考 + 这一段提示词，Seedream 5.0 Flash，比例 **1:1**；一次只贴一段，禁止多条一起生成；出图后本地保存，全剧复用这一张
- **配音方式**：上传这张音纹图 + 台词；台词末尾追加 `【情绪：xxx】`（喜怒哀乐/克制的词都行），一条台词一个情绪
- 不写 `voice.figurePrompt` 时，脚本按 `timbre/pitch/pace/accent/emotion` 自动拼一段，报告里照样能复制

### 声线档案库（13 套，新项目直接取用）

`references/voice-archetypes.json` 存了 13 套成品声线（10 个角色位 + 3 版旁白）。**按「年龄 + 性别 + 戏路功能」选一条，把 id 写进 `voice.archetype`，音纹图提示词就整段照抄该档案**，不要再自己拼，避免同一剧里声音口径漂移。

| id | 档案名 | 适用剧本 | 底色 |
|---|---|---|---|
| `male-mid-omni` | 中年全能男主 | 权谋 / 家庭 / 逆袭 | 中性深灰蓝 |
| `female-omni` | 全能女主 | 虐恋 / 逆袭 / 家庭 | 中性灰紫 |
| `young-male` | 年轻男主 | 甜宠 / 校园 / 爽剧 | 中性青灰 |
| `young-female-support` | 年轻女配 | 甜宠虐剧配角（闺蜜/情敌） | 中性粉灰 |
| `elder-male` | 父辈老爷子男声 | 父亲、掌权长辈 | 中性棕灰 |
| `elder-female` | 母亲长辈女声 | 妈妈、老太太 | 中性暖灰 |
| `villain-male` | 反派中年男声 | 腹黑对手、霸道反派 | 暗紫黑 |
| `butler` | 管家 / 助理男声 | 配角侍从 | 冷银灰 |
| `villain-female` | 恶毒女反派 | 后妈、女对手 | 暗玫灰 |
| `teen` | 少年角色 | 儿子、少年男主 | 浅青 |
| `narr-neutral` | 旁白 V1 通用 | 绝大多数短剧 | 中性冷灰 |
| `narr-female` | 旁白 V2 女声 | 虐恋、甜宠氛围 | 灰粉 |
| `narr-fast` | 旁白 V3 强节奏 | 逆袭、复仇爽剧 | 深炭灰 |

- 优先级：手写 `voice.figurePrompt`（角色声音有特殊设计时）> `voice.archetype` > 按音色字段自动拼
- 查库：`node scripts/novel-characters.mjs voices`；写错 id 会在 `validate` 报错并列出全部可选 id
- 档案只是「声音气质 + 画面色调」，人物声音描述仍以 `voice.prompt` 为准喂 TTS；两者别打架（档案选中年男主，`voice.prompt` 就不要再写成少年音）
- 旁白三套不属于角色 cast，配音时按剧型单独选一条，同样「音纹图 + 台词【情绪：xxx】」

## 边界

- 单次上限 24 块（净覆盖约 93 万字符），超了会明确报 `truncated`，不静默截断
- 人类可读字段跟随 `--lang`（默认中文）；**图片提示词也跟随 `--lang`**（默认中文，国产图像模型读中文更准），**音色提示词永远英文**（voice design 引擎吃英文参数串）
- **本 skill 不出图。**`image.prompt` 是锚定图、`image.sheet` 是三视图，都是给下游的提示词；版面最容易崩的几处（一张图两个长相、为了塞细节把人物压扁）靠提示词里写死的几句压住，见 `references/sheet.md`
- 想要能实时编辑、边跑边看的交互界面，那是另一个东西，不在这个 skill 里

## 自测

```bash
node {baseDir}/scripts/selftest.mjs
```

388 项断言，不调模型、不花额度，覆盖分块 / 归并 / 合成 / 多语言 / 校验 / 渲染的全部确定性逻辑。改完脚本先跑这个。

## 自带样例

`{baseDir}/examples/渡口.txt` 是一篇短故事，4 个角色，其中货郎全程只有绰号、船夫只被叫过「老伯」——专门用来验别名归并。对应产出 `渡口-cast.json` / `渡口-cast.md` 可以当质量基准，也是校验的自检夹具。
