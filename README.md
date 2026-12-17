# duanju-skills — AI 短剧流水线技能包

七个 skill 串成一条从小说到分镜出片的流水线。**顺序是硬的**：每一步的产物就是下一步的原料，跳步或倒着走会拿到空数据。


零依赖，只要 `node >= 18`（只用标准库，不装 npm 包，不配 API Key）。

![分镜报告](docs/demo-storyboard-report.png)
![大纲报告](docs/demo-outline-report.png)

上面两张是仓库自带的《渡口》样例跑出来的六份报告中的两张（分镜报告、大纲报告）。**不填一个字、不配 API Key，一条命令复现：**

```bash
node scripts/demo.mjs        # 六阶段 examples 组装成项目 → 排草稿 → 校验 → 六份报告 → 报告闸 → 跨文件对账
```

跑完看 `demo/渡口/*/` 下六个 `*-report.html`（自包含单文件，离线双击即开）。CI 每次 push 也会跑同一套（`.github/workflows/ci.yml`：七个 skill 自测 + 这条全链）。

---

## 一、先读这一段：按顺序走

```
小说原文
  │
  ├─ ① novel-outline     ── outline.json  ──────────────┐  拆大纲、分集、爽点
  │                                                     │
  ├─ ② novel-characters  ── cast.json  ────────────────┤  拆人物、画像、音纹
  │        │                                            │
  │        └─ ②b character-refs ── 角色锚定图 ──────────┤  锁人物长相（可并行）
  │                                                     │
  ├─ ③ novel-art         ── art.json  ─────────────────┤  场景与道具一致性锚点
  │                                                     │
  ├─ ④ novel-script      ── script.json  ──────────────┤  台词、语气、管戏
  │                                                     │
  ├─ ⑤ novel-staging     ── staging.json  ─────────────┤  走位、站位、调度
  │                                                     │
  └─ ⑥ novel-storyboard  ── storyboard.json + 分镜表.md ┘  切镜、运镜、特效、出片提示词
```

**进位规则：上一步 `validate` / `checkup` 没有全绿，不要开下一步。** 每道门都是确定性代码检查，不是建议；门没过说明数据不达标，硬往下走只会在下游炸得更难看。

`character-refs`（②b）是横向支撑，不占主线序号：它在 `cast.json` 之后就能跑，产出的角色锚定图被 ③ 的场景图和 ⑥ 的 `firstFrameRef` 共同引用。人物没锁死之前先别做美术，否则每镜一张脸。

---

## 二、七个 skill 干什么、吃什么、吐什么

| 顺序 | Skill | 上游输入 | 本环节产出 | 门 |
| --- | --- | --- | --- | --- |
| ① | `novel-outline` | 小说原文（txt） | `outline.json`、`outline.md` | 16 |
| ② | `novel-characters` | `outline.json` | `cast.json`、`cast.md` | — |
| ②b | `character-refs` | `cast.json` | `intake.json`、角色锚定图 | — |
| ③ | `novel-art` | `outline.json` + `cast.json` | `art.json`、`art.md` | 10 |
| ④ | `novel-script` | `outline.json` + `cast.json` + `art.json` | `script.json`、`script.md` | 11 |
| ⑤ | `novel-staging` | `outline.json` + `script.json` + `art.json` | `staging.json`、`staging.md` | 8 |
| ⑥ | `novel-storyboard` | 以上全部 | `storyboard.json`、`分镜表.md`、`assets-map.json`、`prompts/SHnn.txt` | 24 |

各环节一句话定位：

- **novel-outline** — 小说转短剧大纲，定集数、分集、爽点间隔、主场景上限。梗概写叙述体，不写台词。
- **novel-characters** — 拆人物设定：分档、人物线、画像、形象提示词、音纹（配音一致性）。
- **character-refs** — 角色参考图落地产线：intake 收口 → 生成 → 确认 → 定版锚定图。
- **novel-art** — 场景与叙事道具的美术设定集。核心是**一致性锚点**（每场景 3–5 个），不是画得好看。
- **novel-script** — 结构化剧本：说话人、台词、语气、时长。**剧本管戏，分镜管拍。**
- **novel-staging** — 场面调度：谁在哪、朝哪、怎么走。给分镜提供空间骨架。
- **novel-storyboard** — 切镜与出片提示词：单一职责切镜、运镜与特效选词、首帧参考、H3 / Seedance 提示词。

---

## 三、命令约定

每个 skill 的脚本都在自己的 `scripts/` 下，命令形状统一：`node {baseDir}/scripts/<name>.mjs <子命令>`。`{baseDir}` = 该 skill 的 `SKILL.md` 所在目录。仓库级共享脚本（`report-gate.mjs` / `cross-check.mjs` / `make-reports.mjs`）在根 `scripts/` 下，按 `{baseDir}/../scripts/` 调用——技能包必须整仓使用，单独拷走一个目录会缺这几个脚本。

主线的四件套固定是 **seed → validate → render**（部分加 `checkup`）：

```bash
# ① 大纲
node novel-outline/scripts/novel-outline.mjs chunk    <book.txt> <workdir>   # 长文本才需要
node novel-outline/scripts/novel-outline.mjs validate <outline.json>
node novel-outline/scripts/novel-outline.mjs render   <outline.json>
node novel-outline/scripts/novel-outline.mjs checkup  <outline.json>  # 全绿才进下一步

# ② 角色
node novel-characters/scripts/novel-characters.mjs seed     <outline.json>
node novel-characters/scripts/novel-characters.mjs validate <cast.json>
node novel-characters/scripts/novel-characters.mjs render   <cast.json>

# ③ 美术
node novel-art/scripts/novel-art.mjs seed     <outline.json>
node novel-art/scripts/novel-art.mjs validate <art.json>
node novel-art/scripts/novel-art.mjs render   <art.json>

# ④ 剧本
node novel-script/scripts/novel-script.mjs seed     <outline.json>
node novel-script/scripts/novel-script.mjs validate <script.json>
node novel-script/scripts/novel-script.mjs render   <script.json>

# ⑤ 调度
node novel-staging/scripts/novel-staging.mjs seed     <script.json>
node novel-staging/scripts/novel-staging.mjs validate <staging.json>
node novel-staging/scripts/novel-staging.mjs render   <staging.json>

# ⑥ 分镜（出四件套）
node novel-storyboard/scripts/board-draft.mjs --project <workdir>          # 可选：先出草稿
node novel-storyboard/scripts/novel-storyboard.mjs seed     <script.json> [--eps 1-3]
node novel-storyboard/scripts/novel-storyboard.mjs validate <storyboard.json>
node novel-storyboard/scripts/novel-storyboard.mjs cards    <storyboard.json> --out <dir> --title <剧名>
node novel-storyboard/scripts/novel-storyboard.mjs checkup  <storyboard.json> --script <script.json>
```

每个有门检查的 skill 都支持 `checkup`，**必须带产物路径**（只打印门 ✓/✗，有未过项就非零退出）：`novel-outline checkup <outline.json>`、`novel-art checkup <art.json> [--cast cast.json]`、`novel-script checkup <script.json> [--outline o.json] [--art a.json]`、`novel-staging checkup <staging.json> [--script s.json] [--art a.json]`、`novel-storyboard checkup <storyboard.json> --script <script.json>`。

每个 skill 都有 `selftest.mjs`，怀疑脚本本身坏了先跑它：`node <skill>/scripts/selftest.mjs`。

---

## 四、三条贯穿全程的红线

1. **一致性靠锚点，不靠运气。** 场景锚点、道具状态变体、角色锚定图，都是为了让 AI 多次生成时长得像同一个东西。锚点没写，图就是每次重掷骰子。
2. **每个环节只做自己的事。** 大纲不写台词，剧本不做分镜，美术不排站位。越界的东西 `validate` 会拦，但更省事的是别写。
3. **分镜只写技法名，不写编号。** `slow push in` 合法；`35`、`第 35 条`、`35. slow push in` 一律判错。编号是给人查表用的，模型按名字取词——数字它读不懂。

---

## 五、安装

```bash
# 整包克隆到 agent 的 skills 目录（必须整包，不能只拷某一环的目录）
git clone https://github.com/languoxing/duanju-skills.git
```

每个 skill 是独立目录、各带 `SKILL.md` 与 `selftest.mjs`，但**要整包一起装**：各 skill 的脚本会引用仓库根 `scripts/` 下的共享模块（`{baseDir}/../scripts/`），只把某一环的目录拷进 skills 目录，跑起来会直接报模块找不到。只跑某一环时，不要求上游 skill 存在，但**手上必须有上游的产物文件**（如只跑分镜，也要有 `script.json`）。

运行环境：`node >= 18`；`runtimes` 声明 `claude-code`、`codex`，其他支持 Agent Skill 标准的客户端（Cursor / Windsurf 等）同理。

---

## 六、出问题了先看这里

| 现象 | 先查什么 |
| --- | --- |
| 门失败但看不出哪里错 | 门输出会带具体条目和当前值，按值改数据，别改门 |
| 脚本非零退出 | 非零就是失败，别因为摘要"看起来还行"当通过 |
| 下游拿到空数据 | 上游产物路径没传对，或上游 `validate` 没过就往下走了 |
| 分镜词被拒 | 运镜/特效写了编号或不在词库里，改成规范技法名 |
| 人物每镜不一样 | `character-refs` 的锚定图没定版，或 `firstFrameRef` 没指向它 |
| 装完不生效 | agent 客户端不热加载 skill，完全重启；确认目录内有 `SKILL.md` |
| 技能列表渲染崩溃 | `SKILL.md` 的 `description` 被写成对象，必须是一行纯字符串 |

---

## 七、自带样例

每个 skill 都有 `examples/` 下的成品样例（`渡口` 系列），改参数重跑就能对照输出长什么样。`novel-storyboard/examples/渡口-storyboard.json` 是**第 1 集人工精修后的终态**（10 段 34 切、35 拍全覆盖、24 道门全过），只作**结构参考**：`seed` + `board-draft` 出来的草稿是骨架，切数与秒数都和它不一样，得按门输出逐条改；照抄示例的数字当成"草稿默认产出"会以为脚本跑错了。


---

## 八、六步问答闸（`scripts/qa.mjs`）

每步开工前把该步的问题**整屏列给用户逐条答**，答不齐不许开工。这条不是文档叮嘱，是**退出码**：`exit 4`，且一行产物都不生成。

| 命令 | 作用 |
| --- | --- |
| `node scripts/qa.mjs ask <步> --source <剧名> --out <项目根>/<NN-stage>/<步>-qa.json` | 整屏列出该步全部问题，写 `answer` 全 `null` 的模板（已存在则拒绝覆盖） |
| `node scripts/qa.mjs check <qa.json>` | 每条必须有答复，缺一条 `exit 4` 并点名；通过后写 `answersHash` |
| `node scripts/qa.mjs apply <qa.json> <本步产物.json>` | 按 `target` 把答复写进产物 + 盖 `qaHash` |
| `node scripts/qa.mjs gate <项目根> [--steps 01,02]` / `gate --from <某步产物>` | 校验答复齐备 + 产物 `qaHash` 与答复哈希一致 |
| `node scripts/qa.mjs summary <qa.json>` | 打印可贴进报告的「本步确认」表格 |

**接线**：六步的开工命令自己会过闸——`novel-outline checkup`、`novel-characters/novel-art/novel-script/novel-staging` 的 `seed`、`novel-storyboard board-draft`、`scripts/make-reports`。顺序是硬链：第 1 步答完才允许第 2 步，一直到第 6 步；第 6 步没收齐，报告一份都不生成。

**闸比对的不只是「文件在不在」**：产物里的 `qaHash` 必须与 `qa.json` 的答复哈希一致，改了答复却没重做产物 → `exit 4`（防「答了 60 集、产物写 6 集」这类静默放过）。

**问题清单**在 `qa/questions/01..06.json`，改清单不用动代码；新增问题若没有承接字段，`target` 填 `null`（答复只进 `qa.json` 与报告）。**回放答复**在 `qa/fixtures/渡口/01..06-qa.json`，`scripts/demo.mjs` 与 CI 都靠它复现「问过且答完」的一条完整链路。

每个 skill 的 `SKILL.md` Step 0 都写明了本步怎么问、答案落到哪、谁读它。

## 附录：全链输出契约

全链输出契约是 novel-outline → novel-characters → character-refs → novel-art → novel-script → novel-staging → novel-storyboard 七个 skill 的**唯一**输出路径与命名依据。
> 任何 skill 的 SKILL.md 若与本文件冲突，以本文件为准。

## 1. 项目根

```
<项目根> = <交付根>/<剧名>/
```

- `<剧名>` 取 `project.json` 的 `drama` 字段；没有就取 outline.json 的 `title`；都没有才用原书名。
- **一个剧一个项目根**，不按试验批次另建目录。要试不同参数，换 `--out`，不建新项目根。
- 禁止出现 `proj/`、`proj2/`、`proj_174637/` 这类无名或时间戳命名。

## 2. 目录骨架

```
<项目根>/
├── project.json                  # 项目元信息：drama / aspect / eps / lang / 语速参数
├── 01-outline/
│   ├── <剧名>-outline.json
│   ├── <剧名>-outline.md
│   └── outline-report.html
├── 02-characters/
│   ├── <剧名>-cast.json
│   ├── <剧名>-cast.md
│   └── characters-report.html
├── 02b-refs/
│   └── <角色名>/
│       ├── asset.json
│       └── <角色名>-<look>-v1.png …
├── 03-art/
│   ├── <剧名>-art.json
│   ├── <剧名>-art.md
│   ├── art-report.html
│   └── images/<slug>-sheet.png
├── 04-script/
│   ├── <剧名>-script.json
│   ├── <剧名>-script.md
│   └── script-report.html
├── 05-staging/
│   ├── staging.json
│   └── staging-report.html
├── 06-storyboard/
│   ├── <剧名>-storyboard.json
│   ├── <剧名>-分镜表.md
│   ├── storyboard-report.html
│   ├── assets-map.json
│   └── prompts/SH01.txt …
└── .work/                        # 中间件，不对外、不声明、可整目录清掉
    └── seed.json / roster-NN.json / eps-NN.json / merged.json /
        summary-NN.txt / 调试快照 / 脚本备份
```

## 3. 命名规则

| 类别 | 规则 | 示例 |
|---|---|---|
| 主产物 | `<剧名>-<环节>.<ext>` | `<剧名><集号>-script.json` |
| 报告 | `<环节>-report.html` | `script-report.html` |
| 中间件 | 原语义名，**一律进 `.work/`** | `.work/merged.json` |
| 多版本 | `-v2`、`-v3` 后缀，**留在 `.work/`** | `.work/<集号>-sb-v11.json` |
| 段落产物 | `staging.json` / `assets-map.json` / `prompts/SH01.txt` 保持原名 | 无剧名前缀 |

**禁止**：`board.json`、`merged.json` 裸放在项目根；`<集号>-sb-v5.json` 这类调试快照放项目根。

## 4. 交付口径

- 全链跑完必须产出 6 份报告预览：outline / characters / art / script / staging / storyboard，
  路径见 §2，汇报时逐个给出路径，不得只给 JSON 或一段摘要。
- `node scripts/report-gate.mjs <项目根>` 必须全绿，未绿视为未跑完。
- `node scripts/cross-check.mjs <项目根>` 必须全绿，未绿视为未跑完：报告齐不等于内容对，跨文件的角色编号、场景名、外观词、道具声明要在这一步对齐。`make-reports` 出完 6 份报告后会依次跑这两道闸门。
- `.work/` 任何情况都不交付。

## 5. 读路径规则（脚本必须双向兼容）

脚本定位上游产物时，**先按新目录名找，找不到再按旧目录名兜底**：

| 环节 | 新目录 | 旧目录（兼容） | 文件后缀 |
|---|---|---|---|
| outline | `01-outline` | `outline` | `-outline.json` |
| characters | `02-characters` | `characters` | `-cast.json` |
| refs | `02b-refs` | `refs` | `asset.json` |
| art | `03-art` | `art` | `-art.json` |
| script | `04-script` | `script` | `-script.json` |
| staging | `05-staging` | `staging` | `staging.json` |
| storyboard | `06-storyboard` | `storyboard` | `-storyboard.json` |

兜底到最后才允许扫描项目根一层平铺文件（旧项目结构兼容）。

## 6. 写路径规则

- 脚本默认写出位置按第 2 节表格，**不接受"没指定就写原书同级目录"**。
- 用户显式给 `--out` 时以 `--out` 为准，但仍须落在项目根内。
- 写出前 `mkdirSync(recursive)` 建目录，不因目录不存在而失败。
*（内容由AI生成，仅供参考）*
