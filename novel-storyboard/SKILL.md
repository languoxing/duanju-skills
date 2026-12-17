---
name: novel-storyboard
version: 3.0.0
description: "给 AI 短剧出分镜——管线里直对视频模型的一层：镜头认领剧本节拍、不跨场，每镜先定叙事功能再查配方取景别/角度/运镜/特效，每段是一条可直接投喂 MiniMax H3 或 Seedance 的提示词；自带 150 条运镜与特效库，24 道质量门全由脚本确定性检查，交付 storyboard.json + 分镜表 + 提示词卡 + 评审报告。触发：分镜、出分镜、分镜表、镜头脚本、运镜、特效、storyboard。"
allowed-tools:
  - Read
  - Write
  - Bash
  - Task
  - Glob
triggers:
  - novel-storyboard
  - 分镜
  - 出分镜
  - 分镜表
  - 镜头脚本
  - 运镜
  - 特效
  - storyboard
metadata:
  license: Apache-2.0
  requires:
    bins:
      - node          # >= 18，只用标准库，无 npm 依赖
  runtimes:
    - claude-code
    - codex
---

## novel-storyboard

> **管线位置**：第 ⑥（末端，出四件套） 环。上游输入 `outline.json` + `cast.json` + `art.json` + `script.json` + `staging.json`；本环节产出 `storyboard.json`、`分镜表.md`、`assets-map.json`、`prompts/SHnn.txt`；下游接 无（出片环节，接生成工具）。
> 全链路顺序与进位规则见仓库根 `README.md`：**上一步 `validate` 全绿才开下一步**。
> **输出契约（强制）**：本环节产物只落 `<项目根>/06-storyboard/`，文件名 `<剧名>-storyboard.json` / `<剧名>-分镜表.md` / `storyboard-report.html` / `assets-map.json` / `prompts/`；中间件（seed / roster / eps / merged / summary / 调试快照）一律进 `<项目根>/.work/`，不对外声明。`<项目根>` = `<交付根>/<剧名>/`，**一个剧一个项目根，不按试验批次另建目录**。完整规则见仓库根 `README.md`。

### 向上游对齐（强制）

分镜是链路最后一步，**不产生新事实，只引用上游事实**。写任何字段前先读上游：

1. **人物外观只许取词，不许新造。**
   写 `frame` 前先读 `cast.characters[].image.prompt`，人物身上的服装、发型、随身物只能使用该提示词里已经出现过的词。上游没写的，分镜不能写。不确定就不写外观，交给 `firstFrameRef` 指向的锚定图决定。
2. **`firstFrameRef` 必须逐字拼装，禁止简写。**
   先按 `segment.sceneIndex` 找到 `script.episodes[ep].scenes[sceneIndex-1].sceneId`，再取 `art.scenes[]` 中同 id 的 `name`，拼成 `<id>_<name>_场景资产.png`。名字逐字照抄，`船舱` 与 `船上` 是两个名字。角色锚定图同理：`<C编号>_<cast.name>_锚定图.png`。
3. **每段至少一镜挂本场场景资产。**
   选该段景别最宽的一镜（大远景 > 全景 > 中景 > 近景 > 特写），挂本场场景资产；其余镜头挂角色锚定图。禁止挂非本场的场景资产。

写完跑 `node {baseDir}/../scripts/cross-check.mjs <项目根>`，未绿不得交付。已有历史分镜可用 `align` 子命令批量纠偏：

```bash
node {baseDir}/scripts/novel-storyboard.mjs align <storyboard.json> \
  --script <script.json> --cast <cast.json> --art <art.json> [--out <path>] [--apply]
```

场景 id 错位／场景名不符／场景锚缺失／角色锚定图名字不符会被自动改；外观词越界与道具未声明只标红，需人改；引用上游不存在的编号只报错。

给 AI 短剧出**分镜**——管线里第一个直接面对视频模型的层。**前提刻在骨子里：镜头是生成出来的，多切一镜的成本几乎为零**，所以这里不心疼镜头数量，上限只有一个：视频模型单段生成的时长（默认 15 秒）。

**核心机制：镜头认领节拍。** 每个镜头声明它覆盖剧本某场的哪几个连续节拍（`sceneIndex` + `beats: [起, 止]`），镜头不许跨场次——换景必换镜。这让分镜和剧本的关系变成可机械对账的：

| 交付 | 解决什么 |
| --- | --- |
| 节拍认领 | 每个节拍被恰好一个镜头认领、顺序不乱——剧本改了重跑 validate，失效的镜头当场点名 |
| 单镜头 ≤ 15 秒 | AI 视频单段生成上限，长对话在这里被强制拆镜（`params.maxShotSeconds` 按模型改） |
| 台词装得下 | 认领节拍的台词秒数 ≤ 镜头秒数——逐镜检查，不是拍脑袋 |
| 分镜图提示词 + 镜头正文 | 分镜图提示词（`frame`，中文，直呼角色名）给图像模型配合设定图出图；镜头正文（`shot`，中文，通用身份）写这几秒发生什么。景别是枚举，中文景别词必须写进分镜图提示词 |
| **H3 视频提示词（每段一条）** | MiniMax H3 的 I2VA 结构：固定对齐指令 + integrated_multimodal_description + overall_soundscape + non_diegetic_music。**认领节拍的台词逐字进 `<d>[Chinese] …</d>` 块**——对白、声景、配乐一段提示词全带上 |
| **Seedance 视频提示词（每段一条，程序拼）** | 跟 H3 并列。由脚本按官方结构拼：参考图声明、段级走位、逐镜量化字段、台词 `{}`、音效 `<>`、配乐 `（）`、编号约束。模型只写每切的 `shot`，不写秒数、编号和图片引用 |
| 构图量化字段 | 每段 `blocking`（谁在左谁在右、间距），每镜焦距／机位／构图／视线落点／焦点／稳定性——不出分镜图时，它们就是构图的全部来源 |
| 生成批次单 | 同场景 + 同光照的镜头归一批，共用同一张环境参考图——AI 版的顺场表，脚本自动汇总 |
| 配音对齐单 | 每句台词对到镜号——TTS 音频贴到哪一段视频，脚本自动汇总 |

`{baseDir}` = 本文件所在目录。脚本 `{baseDir}/scripts/novel-storyboard.mjs`，零依赖，`node` 直接跑。

**边界（不做的事）**：不写戏不改台词（`novel-script` 的活）、不出场景/角色/道具设定图（`novel-art` / `novel-characters` 的活）、不做视频生成与剪辑合成。口型/唇形同步暂不管——那是生成管线的事。

---

### Step 0 — 开工前收需求 + 定输入与范围 ⛔ 没答完不许动手

```bash
node scripts/qa.mjs ask 06 --source <剧名> --out <项目根>/06-storyboard/06-qa.json
```

命令把本步 5 个问题**一次整屏列出**。原样贴给用户，**一条一问一答**，每条都要用户自己给答复；默认值只作提示，**不预填、不预勾、不许替用户选**。

| 问题 | 落库字段 | 说明 |
| --- | --- | --- |
| 画幅用哪个（16:9 / 9:16） | `aspectRatio` | 分镜与出图的正式合同 |
| 出片提示词写中文还是英文 | `promptLang` | 提示词语言 |
| 单段最长几秒 | `params.maxSegmentSeconds` | 单段时长 |
| 最多分几个生成批次 | `null` | 批次数 |
| 挂不挂运镜配方卡库 | `null` | `shot-recipe` 门 |

答完写回 `06-qa.json`，然后：

```bash
node scripts/qa.mjs check <项目根>/06-storyboard/06-qa.json    # 缺一条就 exit 4
node scripts/qa.mjs apply <项目根>/06-storyboard/06-qa.json <项目根>/06-storyboard/<剧名>-storyboard.json   # 落库 + 盖 qaHash
```

`check` 不过 → 停下来继续问，**不许拿默认值开工**。本步开工命令会自己再跑一次 `qa gate --steps 01,02,03,04,05,06`，前面任何一步没答完、或产物 `qaHash` 与答复不一致，都 `exit 4`，一行产物都不生成。

上一问没答完，不许出现下一问。


**script.json 是硬前提**——分镜离开剧本没有意义，validate/render 都必须给 `--script`。其余上游按有则用：

- `--outline` / `--cast`：提示词禁人名检查 + 报告里 C01 显示成人名
- `--art`：报告里 S01 显示成场景名 + 批次单嵌场景设定图
- `--shots <卡片目录>`：**可选**挂载 shot-recipes 的镜头配方卡库（指向 `shot-recipes/references/cards`，只接受目录不接受导出的 JSON），开 `shot-recipe` 门。没装 shot-recipes 就别给——本 skill 自包含，不依赖它

**一次切几集**：跟剧本的批次走（剧本写到哪就分到哪），默认一批 ≤ 3 集。

**先定画幅**：storyboard.json 顶层 `aspectRatio` 是分镜与下游出图共同遵守的正式合同，只接受 `16:9` 或 `9:16`。没有特别要求时使用 `16:9`；竖屏短剧明确写 `9:16`。

### Step 1 — seed 工作底稿

```bash
node {baseDir}/scripts/novel-storyboard.mjs seed <script.json> --eps 1-3 --aspect 16:9 > <workdir>/storyboard.json
```

确定性展开：每场的节拍清单（编号、动作/台词、每拍秒数、说话人）进 `seedScenes`，这就是切镜时的工作底稿；同时把 `--aspect` 写进顶层 `aspectRatio`，省略时默认 `16:9`。**每拍几秒是算出来的，不要让模型重新估。** shots 留空，切镜才是模型的活。

### Step 1b — 一键出草稿（具名运镜 + 画面特效）

```bash
node {baseDir}/scripts/board-draft.mjs --project <项目目录> [--out <storyboard.json>] [--lang zh]   # 其余开关见 --help
```

读 `--project`（项目根 `output/<剧名>/`）下的六阶段产物：`04-script/*-script.json`、`01-outline/*-outline.json`、`02-characters/*-cast.json`、`03-art/*-art.json`，**自动找文件**；旧目录名（`script/` `outline/` `characters/` `art/`）继续兼容。不指定 `--out` 时草稿写到 `06-storyboard/<剧名>-storyboard.json`；**目标文件已存在时先留一份 `<名>.bak-<ISO 时间戳>` 再覆盖**，并在输出里告诉你备份名——草稿是重跑出来的，人工精修过的稿不要指望程序替你判断；备份默认只留最近 3 份，更早的自动清掉，`--no-backup` 可完全不备份直接覆盖。一次排完全部集的段与切：

- **节拍→切**：动作拍 2.5 秒、台词拍按 4.5 字/秒折算（`--wps` 可改），段 ≤15 秒不跨场，切 2–6 秒；
- **叙事功能**：每切先定 `storyFunction`（establish 建置 / entrance 出场 / dialogue 对话推进 / emotion 情绪累积 / reveal 信息揭示 / punch 爽点 / twist 反转 / chase 追逐 / cliff 悬念收尾 / trans 转场），功能决定配方，不是凭感觉挑运镜；
- **运镜**：从 `assets/shot-lexicon-150.json` 的 `moves150`（150 种，A–F 六类）按**叙事功能**取 1–2 个写进 `cameraMove`，超过 2 个拆镜。`camera` 字段的 H3 官方运镜词取自同一库 `moves150[].enum`，不另设词表
- **画面特效**：150 个里只挂有物理动机、咬得住本场光照与场景的（摔手机才玻璃碎裂、袜子被扯才布料撕裂），一镜一个、每集最多 8 镜；
- **通用身份**：从 cast 的 `gender/ageRange/identity` 自动推，撞上姓名/别名就降级成年龄性别，保证「禁角色名」门不炸；
- **道具挂载**：画面里提到的道具自动挂进 `cut.props`，判定复用 `scripts/refs-lexicon.mjs` 的同一套同义词组——剧本写「撑篙」、道具名叫「竹篙」也能对上；只在本场 `props` 里挑，不跨场借道具，成品里没那件东西就不许画进去；
- **音景**：室内/户外给一句底，项目里放 `<项目>/storyboard/ambience.json`（`{"S01": "…"}`）可逐场覆盖。

画幅与 `promptLang` 从 `project.json` 的 `aspect` 取，`--lang` 可覆盖。产出直接进 Step 3 校验。

**语汇规则、功能池对照表、特效触发条件、转场类为什么不进正文、通用身份怎么推**，见 `{baseDir}/references/shot-lexicon.md`；只想改词条就动 `assets/shot-lexicon-150.json`，想改映射就动脚本顶部的 `POOLS / FX_RULES / FX_ADAPT`。

**这一步只到骨架**：表演层次、正反打反应镜头、段末留钩、对白合并成过肩 2-shot 仍按 Step 2 精修——草稿器保证的是「一次过闸、语汇专业」，不是导演手感。

### Step 2 — 逐集分段切镜

每集一份任务，能并发就并发。每份任务拿到：

- `{baseDir}/references/cutting.md`、`{baseDir}/references/shot-writing.md` 和 `{baseDir}/references/schema.md`（读它们，照着做）
- 该集的 seedScenes 底稿 + 场景卡（art.json 的锚点与光照提示词）+ 角色卡（cast.json 的形象要点）

流程：**先按剧情单元分段**（每段 9–15 秒、不跨场），**段内切 2–5 秒的分镜**（对话正反打、关键动作插入特写、进场三件套——切镜语法都在 cutting.md），每切写一条分镜图提示词（中文，直呼角色名）、一段镜头正文 `shot`（中文，通用身份）和六个构图字段；每段写 `blocking`、`soundscape`，有配乐再写 `music`。全部分镜图与下游生成图必须保持顶层 `aspectRatio` 指定的同一画幅。

**每段的镜头正文照 `{baseDir}/references/shot-writing.md` 写**（协议无关：一切一个运镜、动作要做得完、台词逐字、声音分层、不写画风）。发给哪个视频服务，就再套哪份协议语法：MiniMax H3 见 `{baseDir}/references/h3-prompt.md`，Seedance 见 `{baseDir}/references/seedance-prompt.md`。

**若这一镜改成走文生图直出**（即梦 / SD / MJ / 多格分镜 / 系列连贯，一镜一张图而不是一段视频），改读 `{baseDir}/references/move-prompt-zh.md`：提示词公式与权重、运镜五要素与 16 类中文模板、情绪→运镜映射、运动量化参数、场景→运镜索引、多格与平台差异。那一侧要写风格词和权重数字，与 `shot-writing.md` 正相反，两条链路别混用。

**每段写一条 `h3Prompt`**，照 `{baseDir}/references/h3-prompt.md` 写（官方方法论的内化版，**不依赖任何外部 skill**）。官方口径默认英文（`promptLang` 可切中文），**每个镜头独立一行**。要点：首行对齐指令和 `[Shot k]` 切点时刻**由分镜秒数推导，一个字符都不许漂**（validate 逐字对账）；认领台词**逐字**进 `<d>[Chinese] …</d>`；每切的运镜词写进自己那一行；声景与配乐分进后两个字段——**声景也是动作指令，画面改了声景一起改**。

**Seedance 提示词不用写**：`render` 报告的提示词面板和 `export --protocol seedance` 都会从上面这些字段现拼。视觉风格由调用方提交时附加，全局约束用 `--constraints <文件>` 给。

切完把 `seedScenes` 删掉。

### Step 3 — 校验 ⛔ 不能跳

```bash
node {baseDir}/scripts/novel-storyboard.mjs validate <storyboard.json> \
  --script <script.json> --outline <outline.json> --cast <cast.json> \
  [--shots </path/to/cards>]
```

24 道质量门全是代码：节拍全覆盖（分镜级，恰好一次、按顺序、连续）、段 0 < 总秒 ≤ 15、**每切 2–5 秒**、台词装得进分镜、每集总时长在剧本目标 ±15% 内、同框 ≤ 3 人（超了必须带拆解说明）、段号 E01-01 格式连号、中文景别词在分镜图提示词里、运镜用 H3 词表且在自己的 [Shot k] 段落里、**H3 对齐指令由分镜结构推导逐字对账 + 切点时刻逐个对**、**认领台词逐字进 `<d>` 块**、**提示词语言与 promptLang 一致**（双向查：中文写成英文、英文混进中文都拦）、分镜图提示词中文非空、**视频提示词不含角色名**（H3 正文不分语言、Seedance 镜头正文都查；分镜图提示词直呼其名放行）、**构图量化字段齐全**、**Seedance 镜头正文合规**（中文非空，不写时间、镜头编号、图片引用和协议符号）、场次/人物/道具对账剧本、**镜头配方对账**（可选门，见下）；外加叙事功能驱动五门——`shot-function` 每切必须有合法叙事功能、`camera-move` 运镜 1–2 个且在 150 库内、`vfx-layer` 特效 0–2 层且不越层不误用转场、`shot-hook` 每切有结尾状态与声音钩子、`ep-mix` 单集功能配比不塌。

**跨文件一致性另跑一道**（`validate` 只管分镜自身，管不到分镜引用的上游事实是否真实存在）：

```bash
node {baseDir}/../scripts/cross-check.mjs <项目根>
```

11 项检查：上游四件套齐全、cast 编号映射可建、剧本/分镜出现的 C 编号 ⊆ cast（`VO` 白名单）、`firstFrameRef` 三段式、名字与 `cast.name` / `art.scenes[].name` 逐字一致、`sceneIndex` → 剧本 `sceneId` 且同源、每段至少一镜挂本场场景资产、本段不引用非本场场景资产、外观词命中词典后必须在本镜可用词表内、`cut.props` 的 P 编号存在于 `art.props`、`frame` 提到道具名但 props 未声明。有 error 就 exit 1，未绿不得交付。

结构检查还会校验可选的 `aspectRatio`：只接受 `16:9` 或 `9:16`。它属于 storyboard.json 合同检查，不另算质量门。

**有违规逐条修，改完重跑，直到通过。**

**`shot-recipe`（可选挂载，不在 24 道的固定序列里，给了 `--shots` 才开）**：给了 `--shots` 才查，不给就明说跳过。cut 上可以写一个可选的 `recipe`（配方卡 id，**cut 级不是 segment 级**，**多格配方靠连续同 id 的分镜表达**，不是数组），门查三条——id 在卡库里、卡片的每条 `must_phrases` 出现在该切的 `frame` 里（两边小写化后 `includes`）、卡片 `cuts` 下限 ≥ 2 时连续同 id 的分镜数不得低于该下限。卡片的**建议景别与运镜不设门**，只在报告的「配方」列和 `checkup` 末尾提示偏离：配方是语汇不是法条，可选挂载的东西一旦变严就没人挂。

### Step 3b — 派生镜头卡三件套（可选）

```bash
node {baseDir}/scripts/novel-storyboard.mjs cards <剧名>-storyboard.json --out <输出目录>
```

从分镜**派生**出下游要用的三份东西：`分镜表.md`（逐切一行）、`assets-map.json`（每切引用了哪些角色/道具/首帧图）、`prompts/SHnn.txt`（单镜提示词，一镜一个文件，出图平台直接读）。

- `--out` 只决定这三样往哪写，**不改写分镜本体**：指到 `06-storyboard` 也不会在里面多造一份 storyboard.json（下游按文件名挑数据，多一份就是隐患）；
- `prompts/` 建在 `--out` 底下；如果 `--out` 本身已经指到 `prompts` 目录，**不再套一层**，不会出现 `prompts/prompts/`；
- 分镜改了要重跑一次，`prompts/SHnn.txt` 跟着覆盖——它永远是分镜的派生品，不要在它上面手改。

### Step 4 — 输出与汇报

```bash
cd <输出目录>
node {baseDir}/scripts/novel-storyboard.mjs render <剧名>-storyboard.json --md \
  --script <script.json> --outline <outline.json> --art <art.json> > <剧名>-storyboard.md
node {baseDir}/scripts/novel-storyboard.mjs render <剧名>-storyboard.json --html \
  --script <script.json> --outline <outline.json> --art <art.json> > storyboard-report.html
```

报告界面语言用 `--lang zh|en` 指定（优先级 `--lang` > JSON 顶层 `lang` 字段 > 默认中文）——只切界面标签，与 `promptLang`（H3 提示词语言）互相独立。主分镜图与子分镜条按顶层 `aspectRatio` 排版；旧数据的 `_meta.orientation` 与 frame 末尾画幅标签只作兼容。`render` 用 `--frames <目录>` 找分镜图（`<目录>/<段号>/f<切序>.png`，默认当前目录）、用 `--images <目录>` 找批次单的场景设定图（`<目录>/<场景 slug>-sheet.png`，默认 `./images`），两个都可以指到任意路径——**本 skill 不产生这些文件**，下游出完图重跑一次 render 就能嵌进报告。`export --frames <目录>` 会把找得到的分镜图拷进投产包，不用手动往包里放。报告含：KPI 带、分镜节奏带（粗分隔 = 段边界、片宽 = 分镜时长占比、颜色深浅 = 景别远近、点击跳段卡）、分集分镜表（主分镜图 + 子分镜条 + 逐切分镜行 + 分镜图/H3 提示词复制按钮）、生成批次单、配音对齐单、质量门、导出 JSON。Markdown 版每段附完整 H3 提示词，直接复制可用。

汇报一句话说清：几集几镜、总时长 vs 目标、几个生成批次、报告路径；没过的门明说。

**不要说「已出图」**——这一步不存在了，交付的是提示词和挂图清单。

最终落地：

```
<输出目录>/
├── <剧名>-storyboard.json
├── <剧名>-storyboard.md
├── storyboard-report.html         ← 双击就能开
├── 分镜表.md                      ← cards 派生（可选）
├── assets-map.json                ← cards 派生（可选）
├── prompts/SHnn.txt               ← cards 派生（可选，一镜一个文件）
├── manifest.json                  ← export 生成
└── E01-01/                        ← 一段一个文件夹 = 一次 H3 生成的全部材料
    ├── f1.png                     ← 主分镜图（下游出完放这儿）
    ├── f2.png …                   ← 子分镜图
    └── prompt.md                  ← H3 提示词（export 生成）
```

⛔ **报告没落盘 = 本环节没跑完**。跑完 `render --html` 后必须执行：

```bash
node {baseDir}/../scripts/report-gate.mjs <项目根> --only 06
```

gate 未绿，不得汇报「已完成」，先修报告再继续。全链末端跑一次不带 `--only` 的 gate，6/6 绿才算交付。

---

## 五个 skill 的接力（管线到此闭环）

```
novel-outline    → outline.json    （什么：结构与分集）
novel-characters → cast.json       （谁：角色设定图）
novel-art        → art.json        （哪里：场景/道具设定图）
novel-script     → script.json     （戏：场次、节拍、台词）
novel-storyboard → storyboard.json （怎么拍：镜头、首帧、批次）
```

分镜是消费端：seed 吃 script.json，分镜图出图（在下游）吃 art 和 characters 的设定图当参考，H3 提示词直接下单给视频模型，配音对齐单接 script 台词本的 TTS 产物。五份 JSON 各自的报告都带导出按钮，改完都能喂回各自的 render/validate。

## 边界

- 报告界面内置中英（`--lang`，默认中文）；提示词语言由 `promptLang` 单独控制（默认英文）
- 秒数是**下给视频模型的生成时长**不是估算——段上限按你的模型改 `params.maxSegmentSeconds`，切的节奏区间改 `min/maxCutSeconds`
- 口型/唇形同步暂不管——那是生成管线的事
- 分镜图不追求一次到位——它是给视频模型的构图锚，构图对、资产对就够，微调交给重生成

## 门失败会累积

`validate` 与 `checkup` 每次都把门的结果追加到**当前目录**的 `.gates.jsonl`；跑 `stats` 汇总：

```bash
node {baseDir}/scripts/novel-storyboard.mjs stats
```

回答三件事：**哪道门最常响**（那条规则模型最常无视，该改的是措辞）、**哪道门从没响过**（可能是死门，也可能规则已被内化）、**失败详情长什么样**（反复出现却没有门的那类问题，只能靠人看）。

不想记加 `--no-log`；写不进去静默跳过，不影响校验。

## 自测

```bash
node {baseDir}/scripts/selftest.mjs
```

370 项断言，不调模型、不花额度。24 道质量门每一道都有击穿用例。改完脚本先跑这个——**项数以 selftest 末尾实测打印为准**，文档里的数字只是快照。

## 自带样例

`{baseDir}/examples/渡口-storyboard.json`：《渡口》第 1 集完整分镜——10 段 34 切认领剧本全部 35 拍，平均 3.5 秒一切，共 119 秒 / 目标 120 秒，2 个生成批次，每段带完整的 H3 视频提示词（多图对齐 + 切点时刻全部对账通过）。当质量基准，也是自测夹具。

## 叙事功能驱动的选词（v3）

分镜不是「运镜特效清单」，是叙事功能驱动的镜头卡。每切按固定链条走：

**叙事目的 → 景别/角度 → 运镜（1–2）→ 特效（0–2 层）→ 时长 → 声音钩子 → 首帧参考**

cut 上因此多了七个受控字段，缺一即被门拦：

| 字段 | 口径 |
| --- | --- |
| `storyFunction` | 十个功能之一，决定从哪套配方取词 |
| `cameraMove` | 1–2 个，取自 `moves150` |
| `vfx` | 0–2 层，氛围层最多 1、爆点层最多 1，取自 `fx150` |
| `endHook` | 结尾停在哪，下一镜能接 |
| `soundHook` | 声音钩子，器物声/环境骤停/呼吸 |
| `firstFrameRef` | 首帧参考，指向角色锚定图或场景资产文件名 |
| `beatSlot` | 段内拍位 `open`/`carry`/`turn`/`close`，由段总时长等比四分与前面分镜秒数累计推出；爆点只落 `close` 或 `turn` 末 |

十套配方与配比基准在 `{baseDir}/assets/shot-lexicon-150.json` 的 `recipes` 与 `mix` 里，
字段口径与门规则见 `{baseDir}/references/schema.md`，选词方法与分类见 `{baseDir}/references/shot-lexicon.md`。

写词不必逐字背规范名：`vignette`、`dust motes`、`particle burst`、`aerial shot` 这些简写都能解析。
转场类特效默认只给转场镜，闪白/闪黑可作瞬时爆点，悬念收尾可用 `fade`/`dissolve` 渐隐；
把运镜名写进 `vfx`（如 `breathing focus` 实为运镜）时，门会点名让你挪到 `cameraMove`。

单镜提示词固定顺序：**景别 → 角度 → 运镜 → 主体动作 → 特效 → 光/氛围 → 时长 → 结尾状态**。
一镜一个主动作，第二个动作只能是被动反应；运镜写方向加终点；特效写物理行为；图像提示词不写角色名；超过 5 秒拆镜。
*（内容由AI生成，仅供参考）*
