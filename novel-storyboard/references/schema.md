---
AIGC:
    Label: "1"
    ContentProducer: 001191440300708461136T1XGW3
    ProduceID: b204c2a730397add7936a0267d0c021f_9d0a52c3f92d11f191f5525400f8a581
    ReservedCode1: wiBVfluTDnu4lzktGG7LmNKB/7eduTIZm09gvzBOkjgAOBTFurYMwc+Q1c0J2QFWdeHK+JD67Nb2AtriuTey6GZrGMU9FXlrpwfJfVwTpEilsQYGBIo1TAdmY91ZUMhNl2qzUaOmTMMloIJ3q5VBoS4oIuPK3Ult/4/2JUzblh7500N8myJQ62S+YO4=
    ContentPropagator: 001191440300708461136T1XGW3
    PropagateID: b204c2a730397add7936a0267d0c021f_9d0a52c3f92d11f191f5525400f8a581
    ReservedCode2: wiBVfluTDnu4lzktGG7LmNKB/7eduTIZm09gvzBOkjgAOBTFurYMwc+Q1c0J2QFWdeHK+JD67Nb2AtriuTey6GZrGMU9FXlrpwfJfVwTpEilsQYGBIo1TAdmY91ZUMhNl2qzUaOmTMMloIJ3q5VBoS4oIuPK3Ult/4/2JUzblh7500N8myJQ62S+YO4=
---

# storyboard.json 结构

三层：**集 → 段（segment）→ 分镜（cut）**。

- **段** = 一次视频生成调用，总时长 ≤ `maxSegmentSeconds`（默认 15 秒），不跨场次——换景必开新段
- **分镜** = 段内的一次剪切，`minCutSeconds`–`maxCutSeconds`（默认 2–5 秒），各自认领剧本节拍、带景别运镜和一张分镜图
- **分镜图** = 每个分镜一张关键帧：第 1 切的是**主分镜图**（钉在 0.00 秒），其余是**子分镜图**（各钉在自己的切点时刻）。**每段一个文件夹**：`<段号>/f<切序>.png` + `prompt.md`（export 生成，内容就是 h3Prompt）

```json
{
  "source": "渡口",
  "aspectRatio": "16:9",
  "promptLang": "zh",
  "params": { "maxSegmentSeconds": 15, "minCutSeconds": 2, "maxCutSeconds": 5, "maxOnScreen": 3, "tolerance": 0.15 },
  "episodes": [ { "ep": 1, "segments": [ ... ] } ]
}
```

`aspectRatio` 是分镜与下游出图共同遵守的正式画幅合同，只接受 `"16:9"` 或 `"9:16"`；可省略，默认 `"16:9"`。报告的主分镜图与子分镜条按它排版，下游生成的每张分镜图也必须使用同一画幅。旧数据里的 `_meta.orientation` 和 `frame` 末尾画幅标签只作兼容，不要在新数据里继续写。

`promptLang` 可省略（**默认 `en`——官方规范口径**）：整条英文，台词在 `<d>[Chinese]` 里保留原文。设成 `zh` 可切整条中文（对齐指令、字段名、镜头标记都有中文版）——偏离官方推荐的备选项。**禁角色名不跟着语言变**：两种模式的 H3 正文都用通用身份。

**Seedance 视频提示词不存在 JSON 里**：它由程序从 `shot`、构图量化字段、`blocking`、`soundscape`、`music` 和剧本台词现拼（结构见 `references/seedance-prompt.md`），报告和 `export --protocol seedance` 都用同一个拼法。

## segment（段）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 段号 `E01-01`：集号 + 两位序号，**按顺序连号**。它就是素材文件名（`E01-01.mp4` / `E01-01-f1.png`） |
| `sceneIndex` | int | 这一段在剧本该集的第几场（1 起）。段内全部分镜同场 |
| `cuts` | cut[] | 段内分镜，按时间顺序。段总秒数 = 分镜秒数之和，**不单独存**——少一处会漂的冗余 |
| `h3Prompt` | string | **一段一条 H3 视频提示词**，正文语言跟 `promptLang`（默认中文），结构见 `references/h3-prompt.md` |
| `blocking` | string | **人物关系与构图逻辑**：开场那一瞬谁在画面左、谁在右、面朝哪、相距多远（厘米或步数）。一段一份，各镜从它出发。纯参考图出片时这是唯一说清「人在哪」的地方。**必填**（`composition` 门） |
| `soundscape` | string | **Seedance 用的音景**（中文）：环境声、动作声、非语言人声，不复述台词。程序套上 `<>`，字段里别自己写 |
| `music` | string | **Seedance 用的配乐**（中文），写配器与速度。没有就省略这个字段。程序套上 `（）` |
| `note` | string | 备注，可选 |

> **场景锚定**：一段对应剧本一场（`sceneIndex` 1 起）。该段必须至少有一个分镜的 `firstFrameRef` 指向本场场景资产，且该资产 id 必须等于 `script.episodes[ep].scenes[sceneIndex-1].sceneId`。允许某些镜头是场外视角（如船舱戏的河心远景），但不得因此改用别场的场景资产。

## cut（分镜）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `beats` | [int, int] | 认领该场第几拍到第几拍（含两端）。**每个节拍必须被恰好一个分镜认领**，按顺序、连续 |
| `beatSlot` | enum | **段内拍位**：`open` 起拍 / `carry` 承拍 / `turn` 转拍 / `close` 收拍。写的是这一镜**起点**落在哪一拍，由「段总时长等比四分 + 前面分镜秒数累计」推出来，`beat-slot` 门逐字对账，手填对不上就报 |
| `seconds` | number | 分镜时长，2–5 秒——短剧的注意力节奏是硬门。认领节拍的台词秒数必须装得下 |
| `size` | enum | 景别：`extreme-wide` 大远景 / `wide` 全景 / `medium` 中景 / `close` 特写 / `extreme-close` 大特写 |
| `camera` | enum | 运镜，**直接用 H3 官方词表**（原样字符串）：`Static Shot` `Push In` `Pull Out` `Zoom In/Out` `Pan Left/Right` `Truck Left/Right` `Tilt Up/Down` `Pedestal Up/Down` `Arc Shot` `Tracking Shot` `Shake Slightly/Strongly` `POV` `Roll Clockwise/Counterclockwise` |
| `characters` | string[] | 画内人物（C 编号），必须 ⊆ 剧本该场人物；空镜给空数组。> `maxOnScreen` 时必须带 `note` |
| `props` | string[] | 画内道具（P 编号），必须 ⊆ 剧本该场道具。可省略 |
| `frame` | string | **分镜图提示词**（中文）：这一格的主体、位置状态、动作瞬间、光线与氛围。景别中文词必须在里面；**直呼角色名**（它指的是挂上去的设定图） |
| `shot` | string | **镜头正文**（中文）：这几秒发生什么——运镜或切换方式 → 主体动作与表情 → 位置或空间变化，写法见 `shot-writing.md`。**用通用身份，不写角色名**；不写秒数、镜头编号、图片引用、台词和 `{}` `<>` `（）`——这些由程序加。Seedance 提示词的「画面：」行就是它 |
| `lens` | string | 焦距 + 景深：`50mm 标准，中浅景深` / `85mm 长焦，极浅景深`。这六个构图字段**每镜必填**（`composition` 门） |
| `cameraPosition` | string | 机位：对着谁 + 什么角度，`李四 + 平视正面` / `双人 + 俯视 30°` |
| `composition` | string | 构图法：`三分法` / `中心构图` / `对角线` / `对称` |
| `eyeline` | string | 视线落点：`对方面部` / `手中衬衫` / `闭眼` |
| `focus` | string | 焦点锁定什么：`锁定李四上半身` |
| `stability` | enum | `stable` 稳定 / `slight-shake` 微晃 / `handheld` 手持 |
| `sfx` | string | 这一镜自己的音效，段级音景之外，可选 |
| `lighting` | string | 这一镜特有的光影，场景级之外，可选 |
| `recipe` | string | 镜头配方卡 id，可选。挂了 `--shots <卡片目录>` 才查（`shot-recipe` 门）。**cut 级不是 segment 级**——一段可以跨多种配方；**多格配方靠连续同 id 的分镜表达**，不是数组 |
| `note` | string | 备注，可选 |

`recipe` 是**可选挂载**：不给 `--shots` 就整门跳过。给了就查三条——id 在卡库里、卡片的每条 `must_phrases` 出现在该切的 `frame` 里（两边小写化后 `includes`）、卡片 `cuts` 下限 ≥ 2 时连续同 id 的分镜数不得低于该下限。卡片的**建议景别与运镜不设门**，只在报告里提示偏离：配方是语汇不是法条。

## h3Prompt 的结构（三道门盯着，两处逐字对账）

写法见 `references/h3-prompt.md`（官方方法论的内化版，本 skill 自包含不依赖外部 skill）。骨架：

```text
How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot 2) aligns with the 3.00-second mark of the target video; ….

integrated_multimodal_description:
[Shot 1] …（首格锚定 → 动作 → 运镜 → 对白；不写画风句）
[Shot 2] At 00:03.000, the camera cuts to …（每个镜头独立一行，切点时刻开头）

overall_soundscape: …（环境声与动作声，1–4 句）

non_diegetic_music: …（1–3 句，没有就 N/A）
```

确定性检查的五条：

1. **首行对齐指令整行由分镜结构按 `promptLang` 推导**（`h3AlignmentLine`）：多分镜的段把每张分镜图钉在自己的切点秒数上；单分镜的段用固定句式。validate **逐字对账**——分镜秒数一改，旧指令立刻对不上
2. 三个字段名齐全且按序；描述正文有 `[Shot 1]`
3. **每个 `[Shot k]`（k ≥ 2）必须带切点时刻 `At 00:0X.XXX,`，且等于前面分镜秒数的累计**——节奏写在纸上就必须和提示词一致
4. 认领节拍的每句台词**逐字**进 `<d>[Chinese] …</d>`；说话人身份音色语气用英文写在 `<d>` 外；画外音用 `says in an off-screen voiceover` 并注明唇形闭合
5. `<d>` 块之外的正文语言与 `promptLang` 一致（中文写成英文、英文混进中文都拦）；两种模式都禁角色名（官方规范，不跟着语言变）；每个分镜的运镜词（中文用词表中文词如「推」「固定」，英文用官方词）必须出现在**自己的 [Shot k] 段落**里

## 时长约束链

台词秒数（按剧本语速折算）≤ 分镜 `seconds` ≤ 5 秒；段 Σ分镜 ≤ 15 秒；集 Σ段 落在剧本 `targetSeconds` ±15%。全部由 validate 逐级对账。

## 叙事功能驱动字段（v3 新增，cut 级）

分镜不是「运镜特效清单」，是叙事功能驱动的镜头卡；运镜和特效只是卡上两个受控字段。
以下六个字段挂在 cut 上，与既有字段并存，缺一即被对应质量门拦下。

| 字段 | 类型 | 口径 |
| --- | --- | --- |
| `storyFunction` | enum | 该镜存在的理由，决定从哪套配方取词。取值 `establish` 建置 / `entrance` 人物出场 / `dialogue` 对话推进 / `emotion` 情绪累积 / `reveal` 信息揭示 / `punch` 打脸爽点 / `twist` 反转 / `chase` 追逐动作 / `cliff` 悬念收尾 / `trans` 转场 |
| `cameraMove` | string[] | 从 `assets/shot-lexicon-150.json` 的 `moves150` 取，1–2 个；超过 2 个必须拆镜。允写简写与变体（`vignette` 之外如 `aerial shot`、`low angle`），解析顺序为规范名 → 别名 → 斜杠分段 → 前缀 → 词元包含 |
| `vfx` | string[] | 从 `fx150` 取，0–2 层；氛围层最多 1 层、爆点层最多 1 层。风格级（`kind:style`）与调色级（`kind:grade`）不进单镜 |
| `endHook` | string | 本镜结尾停在哪，让下一镜接得上；不写「结束」「切」这类空话 |
| `soundHook` | string | 声音钩子：这一镜给耳朵的抓点（器物声、环境骤停、呼吸等） |
| `firstFrameRef` | string | 首帧参考，必须是三段式 `<ID>_<上游名字>_<锚定图\|场景资产>.png`：`<ID>` 为 `cast` 的 C 编号或 `art` 的场景 id；`<上游名字>` 必须与 `cast.characters[].name` 或 `art.scenes[].name` **逐字相同，禁止简写、禁止改写、禁止自造**；`<锚定图\|场景资产>` 为字面量。角色示例：`C01_<角色名>_锚定图.png`；场景示例：`S01_<场景名>_场景资产.png`。禁写「参考图」「见上」之类的空引用 |

### 运镜与特效的使用边界

- `moves150` 与 `fx150` 各 150 条，按 A–F 六类组织。带 `layer:trans` 的转场类特效默认只服务 `storyFunction:trans` 的转场镜；三种例外放行——镜名含 `flash` 的瞬时爆点（打脸/反转）、`cliff` 悬念收尾用 `fade`/`dissolve` 类渐隐、以及用户显式写全名的场景。
- 运镜与特效**只写技法名，不写编号**：`slow push in` 合法，`35`、`第 35 条`、`35. slow push in` 一律判错。
- 若把运镜名写进 `vfx`（如 `breathing focus` 实为 `moves150` 的焦点呼吸），校验会点名提示改挂到 `cameraMove`。
- 旧的 100 条 H3 词表（`assets/shot-lexicon.json`）继续承担 `camera` 字段的出片词枚举，两套互不替代：150 库负责「怎么想」，100 词表负责「怎么写进 H3 官方指令」。

### 段内拍位：3.75 / 7.5 / 11.25 / 15

「段」是一次生成调用，内部按四拍推进：**起拍 / 承拍 / 转拍 / 收拍**，15 秒段的分界在 3.75、7.5、11.25 秒。段长不固定时按段总时长等比四分（`× 0.25 / 0.5 / 0.75`），短段同比缩放——15 秒段正好落回这三个锚点。

- 拍位只存**起点拍**（`cut.beatSlot`），不存秒表：起点秒数、段总秒数、终点拍都是同一份数据算出来的，存第二份必然漂
- 起点压在锚点上算进入下一拍（3.75 秒 → 承拍）；终点压线算停在上一拍（15.00 秒段末 → 收拍）
- **爆点只落收拍，或转拍的末段**：起拍承拍挂爆点＝开场就炸，后面三段没戏。生成端 `board-draft` 遇到不允许落位的爆点会**直接跳过去换下一条特效规则**，不白占特效额度；校验端由 `beat-slot` 门拦
- 推导只有一处实现：`scripts/beat.mjs`（`beatSlotAt` / `beatLayout` / `burstAllowed`）。生成、校验、报告都调它，改规则即全链生效

### 新增六道质量门（共 24 道）

| 门 id | 拦什么 |
| --- | --- |
| `shot-function` | 缺 `storyFunction`，或写了不在枚举里的功能词（如「爽点」应写 `punch`） |
| `camera-move` | 运镜 0 个或超过 2 个，或不在 150 运镜库内 |
| `vfx-layer` | 特效超过 2 层、同层超配、不在库内、把运镜当特效、转场特效用错场景 |
| `shot-hook` | 缺 `endHook` 或 `soundHook`，下一镜接不上、耳朵没抓点 |
| `ep-mix` | 单集镜头功能过于单一（建置/对话/情绪/爽点/悬念至少各出现一次），配比失衡 |
| `beat-slot` | 缺 `beatSlot`、值不在枚举里、与秒数推导对不上，或爆点落在起拍/承拍 |

配比参考：建置 10%、对话推进 30%、情绪累积 20%、爽点与反转各 12.5%、悬念收尾 15%；运镜固定微动 50%、推拉摇移 35%、复合特种 15%；特效无特效 40%、单层氛围 35%、爆点 25%。
*（内容由AI生成，仅供参考）*
