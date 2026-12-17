---
AIGC:
    Label: "1"
    ContentProducer: 001191440300708461136T1XGW3
    ProduceID: b204c2a730397add7936a0267d0c021f_9e75eee8f92d11f191f5525400f8a581
    ReservedCode1: yM615qorQ9HsjB0TirURwBkTjlpSA7fIdaLUic4EShJEBsjh7TVe9eleYj/aBvoyKivrqlrz3oNPpFJicceIqlVUpHHtxqlRPYYOMXcC5QYP01Wg/7ULGUW0Zm3kcLC/j5i1jpMzKTiG1DhpkGP2CK3Av3aMBBRu1VHs+Opp1vBo7OkSnKQzCDineTQ=
    ContentPropagator: 001191440300708461136T1XGW3
    PropagateID: b204c2a730397add7936a0267d0c021f_9e75eee8f92d11f191f5525400f8a581
    ReservedCode2: yM615qorQ9HsjB0TirURwBkTjlpSA7fIdaLUic4EShJEBsjh7TVe9eleYj/aBvoyKivrqlrz3oNPpFJicceIqlVUpHHtxqlRPYYOMXcC5QYP01Wg/7ULGUW0Zm3kcLC/j5i1jpMzKTiG1DhpkGP2CK3Av3aMBBRu1VHs+Opp1vBo7OkSnKQzCDineTQ=
---

# 镜语词库 · 具名运镜与画面特效

分镜的**运镜与特效两层语汇**，两套各 150 条，落在 `{baseDir}/assets/shot-lexicon-150.json`，由 `{baseDir}/scripts/board-draft.mjs` 调用。

- `moves150[]`：150 种运镜。字段 `n`（词库原序号，**只在数据里用，分镜里绝不出现**）、`name`（技法名）、`desc`（作用与典型用法）、`enum`（对应 H3 官方运镜词，分镜 `camera` 字段写它）、`sizes`（适配景别）、`cat`（basic / motion / pov / transition）。
- `fx150[]`：150 个画面特效。字段 `n`、`name`、`frag`（可执行描述）。

## 一、分镜里怎么调用（不带编号）

写成「**技法名：作用说明**」，前面不带 `【4.】`，后面不接词库里的举例句。

```text
固定特写物证镜头：清晰突出关键道具、证物的核心细节，埋下剧情伏笔；泥地上摊开的旧合同右上角条款清晰可读
```

三条规矩：

1. **一镜一个主运镜**。推完再摇、边跟边环绕，模型只会挑一个做，还未必是你要的那个。
2. **作用句进提示词，「适合××剧」的举例句不进**。那半句是导演备忘（举例还是别的剧的场景），模型会当成剧情指令去画。
3. **技法名里的景别数与 `size` 不冲突**。`固定特写物证镜头` 配 `close`，配 `medium` 就自相矛盾——词库的 `sizes` 字段就是干这个的。

## 二、功能池：先判这一镜干什么

`board-draft.mjs` 里的 `POOLS` 把 16 种镜头功能各自对应到一串候选技法，**段内不重复、全系列按用量最少轮换**：

| 功能 tag | 判据 | 候选池（技法序号） |
| --- | --- | --- |
| `establish` | 段首宽景 | 1 固定全景定场 · 11 环境空镜 · 38 上升 · 39 下降 · 57 摇臂横扫 · 20 静止长镜 |
| `dialog` | 双人对白 | 2 中景对话 · 8 过肩双人 · 13 对称双人 · 47 光学变焦推近 · 51 焦点转移 |
| `dialog_confront` | 台词含施压/威胁词 | 46 半环绕 · 9 荷兰角 · 8 过肩 · 13 对称 |
| `emotion` | 单人台词 | 3 近景情绪 · 21 慢推 · 47 变焦推近 · 24 斜角前推 · 51 焦点转移 |
| `emotion_hard` | 台词含吼/逼/签字/扣 | 22 急速推 · 45 360°环绕 · 48 急变焦 · 6 低角度仰拍 |
| `emotion_burst` | 台词含原来/认出/脸色 | 50 希区柯克变焦 · 5 大特写微表情 · 22 急速推 · 20 长镜 |
| `prop` | 有道具且近特写 | 4 特写物证 · 23 定点推 · 16 手部特写 · 15 脚部特写 · 60 微距跟拍 |
| `micro` | 大特写 | 5 微表情 · 22 急速推 · 48 急变焦 · 29 快速平摇 |
| `chase` | 冲/扑/追/摔/扯/抢 | 43 手持跟拍 · 29 快速平摇 · 37 贴地横移 · 53 剧烈晃镜 · 52 甩镜 |
| `entrance` | 走进/推开/逼近/跟 | 36 纵深后移 · 35 纵深前移 · 42 背面后跟 · 56 过肩跟移 · 41 正面前跟 |
| `group` | 同框 ≥3 人 | 17 群像中景 · 28 水平慢摇 · 57 摇臂横扫 · 33 水平横移 |
| `lonely` | 独/沉默/望着/空荡 | 26 慢速后拉 · 7 高角度俯拍 · 14 单人背影 · 19 逆光剪影 |
| `empty` | 无人物 | 11 环境空镜 · 12 细节空镜 · 28 慢摇 · 38 上升 · 39 下降 |
| `confined` | 门缝/窗缝/窥/隔门 | 10 框式构图 · 63 偷窥视角 · 75 猫眼视角 · 51 焦点转移 |
| `reveal` | 揭晓/反转 | 27 快速后拉揭晓 · 50 滑动变焦 · 48 急变焦 · 5 大特写 |
| `suspense` | 悬疑逼近 | 58 步进顿推 · 42 背影后跟 · 63 偷窥 · 9 荷兰角 |

**换题材改池子就行**：这四个常量（`POOLS` / `FX_RULES` / `FX_ADAPT` / `MOVE_SIZES`）都在 `board-draft.mjs` 顶部，词条只认 `shot-lexicon-150.json` 里的 en 名。

## 三、画面特效：只挂有物理动机的镜

一条提示词只放一个主特效，最多再加一个氛围（如「火星飞溅 + 轻微烟雾」）。这份草稿器只挂一个。触发条件表（`FX_RULES`）：

| 特效 | 触发（本镜动作/道具里出现） | 景别 | 光照 / 场景 |
| --- | --- | --- | --- |
| 51 玻璃慢速碎裂 | 手机飞出/摔/磕、屏幕裂 | 近特写/中景 | — |
| 62 高速慢动作 | 摔/栽进/扑倒/踉跄/扑腾 | 中近全 | — |
| 56 水面炸开（泥水版） | 泥水/水坑/踩/溅 | 中近 | 土路 |
| 57 纸页飞散 | 合同/协议/纸页/信/条款 | 近特写 | 老屋/堂屋/小卖部 |
| 58 布料撕裂 | 袜/围裙/袖/衣 + 扯/撕/拽 | 近中 | — |
| 64 定格瞬间 | 愣/僵/定住/怔 | 大特写/近中 | — |
| 29 浓雾涌入 | 场景本身潮（大棚） | 中近全 | 大棚 |
| 28 沙尘推进 | 扬尘/尘土/浮土/风沙 | 中全 | 土路 |
| 12 逆光轮廓光 | 场景光照本身是晨/黄昏 | 中近全 | 晨、黄昏；土路/果园 |
| 11 体积光穿云 | 白天有顶光/侧光 | 中全/大远景 | 日、晨；土路/大棚/果园 |
| 61 延时云动 | 天空/云/天色/日落 | 全/大远景 | 晨、黄昏；土路/果园 |
| 65 快速运动模糊 | 甩/冲过/掠过/疾走 | 中全 | — |
| 27 落叶旋涡 | 落叶/叶子/风卷 | 中全 | 果园/土路 |
| 2 星尘漂浮（浮尘版） | 夕光/逆光/光斑 | 中近全 | 黄昏；土路 |
| 14 镜头光晕 | 夕光/阳光/日头/反光 | 中近全 | 日、晨、黄昏 |

两道保险：**每集每种特效最多 2 次、每集最多 8 镜**——防同一句特效文案铺满整部剧。

**改写表 `FX_ADAPT`** 把词库原句的泛指换成这一镜的实物（「丝绸」→「袜子」、「水面」→「泥水」、「沙尘墙」→「土路上的浮土」、「人物发丝」→「主体边缘」）。特效必须挂在主体或撞击点上，不然模型会做成全屏滤镜。

## 四、转场类 20 种为什么不进分镜正文

`cat: transition` 的 81–100（水平甩镜转场、前景挡黑、穿物推进、匹配剪辑、升/降镜转场……）**只在剪辑台跨段做**：每段是一次独立的生成调用，段内写「衔接下一场景」模型会自作主张切镜。分镜阶段能做的是把段边界的切点留好——同一动作方向、同一速度、同一形状，剪辑时才好接。

## 五、通用身份是自动推出来的

`board-draft.mjs` 的 `genericOf()`：

1. cast 里有 `persona.generic` 就直接用；
2. 没有就由 `gender + ageRange + identity 末句` 拼：「一名约三十岁男性，回村做农产品直播的返乡青年」；
3. **末句若撞上任何人物的姓名或别名**（如「账号凯哥收果」），整句弃用，只留年龄性别——通用身份里出现角色名会被「禁角色名」门拦下；
4. 动物按 `identity/gender` 里的鸡/鸭/狗/猫…换成「一只成年约两岁的公鸡」。

替换顺序是**先占位再映射**（`§C01§` → 通用身份），避免通用身份里的词被二次匹配成叠字。

## 六、这一层只到骨架

`board-draft` 给的是**能一次过 24 道门的草稿**，不是终稿。三处必须人工/LLM 接手：

- **表演层次**：台词镜的默认身体反应只有 7 句轮换，正反打、反应镜头、段末留钩仍要按 `shot-writing.md` 精修；
- **对白覆盖**：台词一句一切，单人特写占比会偏高（本项目 293/382），想压下来要合并连续的双方短句成过肩 2-shot，这一步动 `beats` 认领，草稿器不做；
- **音景**：默认按室内/户外给一句底，项目里写 `<项目>/storyboard/ambience.json`（`{"S01": "…"}`）可逐场覆盖，比通用底准得多。

改完稿子照旧 `validate → render → export`，三层结构、秒数链、台词逐字都不受影响。

## 150 双库：叙事功能驱动的运镜与特效（v3）

原 100 条 H3 词表继续负责 `camera` 字段的官方枚举；新增的 `assets/shot-lexicon-150.json`
承载「怎么想」这一层：`moves150` 150 条运镜、`fx150` 150 个特效、`recipes` 10 套配方、`mix` 配比基准。
来源为《150种运镜方式》《150个画面特效》两个合集，按 A–F 六类归档。

### 四拍定位：3.75 / 7.5 / 11.25 / 15

15 秒是**一个生成单元**，四拍是同一镜内的四段节拍，不是四次硬切。每拍写清四件套：**动作＋运镜＋特效＋拍末状态**。

| 拍 | 时间轴 | 允许做什么 | 不允许 |
| --- | --- | --- | --- |
| 起拍 | 0–3.75s | 建立空间、给主体落位、挂氛围层 | 爆点、转场、主运镜换向 |
| 承拍 | 3.75–7.5s | 主运镜起步（只一个方向）、情绪推进 | 第二个大运镜、爆点 |
| 转拍 | 7.5–11.25s | 只做焦点或速度变化，可挂爆点收尾 | 换第二个主运镜方向 |
| 收拍 | 11.25–15s | 落点、爆点、留钩、给拍末状态 | 再起一个新动作 |

**运镜三条铁律**：主运镜只给一个方向；承拍起、收拍停，不在四拍里反复改方向；转拍只做焦点或速度变化，单镜运镜动作 1–2 个。
**特效三条铁律**：同一时间不超过 2 层；爆点只放收拍或转拍末；转场类禁入起拍与承拍。

运镜定位档（`moves150[].slot` / `slotKey` / `beat`）：

| 定位档 | key | 条数 | 取用规则 |
| --- | --- | --- | --- |
| 主运镜 | `main` | 55 | 承拍（3.75s）起、收拍（11.25s）停；只给一个方向，写清起点景别→落点景别 |
| 机位属性 | `rig` | 43 | 写进「景别·机位」字段，不占运镜额度，不进位移 |
| 组合 | `combo` | 30 | 起拍或承拍内一次做完，不跨拍拉长；单镜只叠一次 |
| 转场 | `transition` | 8 | 只用于镜与镜之间，不进分镜正文 |
| 焦点辅助 | `focus` | 7 | 只放转拍（7.5–11.25s）；机位不动，只变焦点/速度 |
| 节奏 | `pace` | 6 | 配合承拍加速、转拍减速；整镜只变速一次 |
| 结构 | `structure` | 1 | 镜头结构类型，不参与时长与位移 |

特效层级（`fx150[].tier` / `tierKey` / `beat`）：

| 层级 | key | 条数 | 编号 | 拍位规则 |
| --- | --- | --- | --- | --- |
| 氛围 | `atmos` | 64 | 1–68 内除光学、爆点、风格者 | 起拍建立、承拍保持、转拍可换；收拍让位给爆点 |
| 风格 | `style` | 28 | 72–76、106–130（不含 108、116） | 整镜统一覆写，不与局部特效混用 |
| 转场 | `trans` | 26 | 81–105、49 | 只放收拍末或镜与镜之间；起拍、承拍禁用 |
| 光学 | `optical` | 19 | 51–60、62、67–70、77–80 | 全镜贯穿，不占 2 层额度，可叠在氛围层上 |
| 爆点 | `burst` | 13 | 4、18、21、23、30、34、40、41、42、61、116、136、149 | 只放收拍（11.25–15s）或转拍末；同一时间仅 1 层 |

字段分工：`layer` 是渲染层（atmos / burst / optical / trans），`tier` 是四拍层级；`burstCapable` 表示这一条**可作爆点**，转场类里带爆点能力的仍保留 `true`。校验门 `vfx-layer` 判爆点层数用 `burstCapable`，口径已与 `tier=爆点` 的 13 条对齐（18 粒子坍塌、21 能量弧两条已补齐标记）。

### 选词顺序

先定 `storyFunction`，再由功能查配方，配方给出景别/角度/运镜池/特效池，最后在池内挑 1–2 个运镜、0–2 层特效。
不是先想运镜再找理由。

### 运镜 150 条分类

| 类 | 名称 | 范围 | 典型用途 |
| --- | --- | --- | --- |
| A | 基础 | 前 35 条 | 推拉摇移跟，讲故事的主力 |
| B | 组合与复合 | 其后 30 条 | 一镜内两段动作接续 |
| C | 物理挂载与特种设备 | 其后 20 条 | 手持、斯坦尼康、FPV、坠落机位 |
| D | 焦段焦点与景深 | 其后 25 条 | 焦点转移、呼吸对焦、长焦压缩 |
| E | 角度景别与构图 | 其后 20 条 | 荷兰角、过肩、越轴重构 |
| F | 节奏转场与叙事引导 | 末 15 条 | 甩镜、遮挡、匹配剪 |

### 特效 150 条分类与层级

| 类 | 名称 | 范围 | layer 默认 |
| --- | --- | --- | --- |
| A | 粒子与能量 | 前 25 个 | atmos / burst |
| B | 流体烟雾爆炸 | 其后 25 个 | atmos |
| C | 光效光学镜头质感 | 其后 30 个 | optical（部分 grade） |
| D | 转场特效 | 其后 25 个 | trans，仅转场镜 |
| E | 变形材质风格化 | 其后 25 个 | style，不进单镜 |
| F | 环境氛围天气 | 末 20 个 | atmos |

### 十套配方

| code | 功能 | 景别 / 角度 | 运镜池（示例） | 特效池（示例） | 时长 |
| --- | --- | --- | --- | --- | --- |
| establish |  |  / 平视或俯拍 | static shot / locked-off camera, aerial shot, epic drone reveal, slow rise | morning mist, Tyndall effect / god rays, fog / mist | [4, 6] |
| entrance |  |  / 低角度 | static shot / locked-off camera, low angle + push, slow push in | rim light, sunset rim light, dust motes in light | [3, 5] |
| dialogue |  |  / 过肩/平视 | static shot / locked-off camera, subtle orbit, over-the-shoulder | dust motes in light, cold white vapor | [3, 4] |
| emotion |  |  / 平视或略低 | static shot / locked-off camera, slow push in, push in to close-up | vignette / subtle vignette, 5–8% vignette, soft light / diffusion | [3, 5] |
| reveal |  |  / 平视 | static shot / locked-off camera, reveal through obstacle, pull back to wide shot | volumetric smoke light, atmospheric water mist reveal, smoke settling | [3, 5] |
| punch |  |  / 平视 | static shot / locked-off camera, fast push in, whip pan transition | flash white transition, spherical energy burst, light particles splashing | [2, 4] |
| twist |  |  / 荷兰角 | static shot / locked-off camera, snap focus / whip focus, Dutch angle | flash black transition, glitch art, cracks spreading | [2, 3] |
| chase |  |  / 低角度跟拍 | static shot / locked-off camera, handheld follow, low angle follow, near ground | motion blur, flying sparks / embers, sandstorm | [2, 4] |
| cliff |  |  / 低角度或背后 | static shot / locked-off camera, slow pull out, following shot from behind | residue / aftermath, vignette / subtle vignette, morning mist | [3, 5] |
| trans |  |  / 任意 | static shot / locked-off camera, whip pan transition, occlusion wipe | ink diffusion, smoke wipe transition, smoke reveal transition | [1, 2] |

### 写法容错

不必逐字背规范全名。解析顺序为：规范全名 → 口语别名 → 斜杠分段 → 前缀 → 词元包含。
所以 `vignette` 能对上 `vignette / subtle vignette`，`dust motes` 能对上 `dust motes in light`，
`particle burst` 能对上 `spherical energy burst`，`aerial shot` 直接命中。

### 四条硬规矩

1. 一镜一个主动作，第二个动作只能是被动反应（茶汤晃、衣角动）。
2. 运镜写方向加终点（`slow push in to medium close-up`），不写「推近一点」。
3. 特效写物理行为（`dust motes in light`），不写「氛围感拉满」。
4. **只写技法名，不写编号**——`slow push in` 可以，`35` 或 `第 35 条` 或 `35. slow push in` 都会被门拒掉。编号是给人查表用的，模型按名字取词。

时长 3–5 秒为主，超 5 秒拆镜；结尾状态写清，下一镜能接；图像提示词不写角色名。
*（内容由AI生成，仅供参考）*
