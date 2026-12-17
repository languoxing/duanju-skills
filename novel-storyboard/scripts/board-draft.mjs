#!/usr/bin/env node
/**
 * board-draft —— 分镜草稿自动排镜
 *
 * 目的：把「逐镜写 382 条」这件手工活，换成一条可复用的命令。
 * 只读六阶段产物（script / outline / cast / art），不认任何具体剧本；
 * 运镜与画面特效取自 assets/shot-lexicon-150.json（150 种运镜 + 150 个特效，
 * 分镜里只写「技法名：作用说明」，不带编号）。
 *
 * 用法：
 *   node scripts/board-draft.mjs --project <项目目录> [--out <storyboard.json>] [--lang zh] [--no-balance]
 *
 * 时长口径：草稿切完会按剧本 targetSeconds±tolerance 配平（差额按各镜余量摊回，
 * 不破单镜上下限）；加 --no-balance 看未配平的原始切分。配平后仍不达标的集、
 * 以及单句台词超单镜上限的镜，都会在结尾逐条列出——那是剧本层要改的清单，
 * 本脚本绝不靠放宽参数把红变绿。
 *
 * 产出可直接喂给：
 *   node scripts/novel-storyboard.mjs validate <out> --script ... --outline ... --cast ... --art ...
 *   node scripts/novel-storyboard.mjs render/export ...
 *
 * 这一段是骨架：节拍切分、秒数、景别、具名运镜、特效、H3 骨架都是确定性推导；
 * 表演层次、正反打反应、段末留钩仍需人工或 LLM 精修（见 references/shot-lexicon.md）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beatLayout, burstAllowed } from './beat.mjs';
import { GROUPS, hasWord } from './refs-lexicon.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/* 运镜与特效只认技能目录内的 150 条库，不读项目侧任何本地文件 */
const LEX_PATH = path.join(HERE, '..', 'assets', 'shot-lexicon-150.json');
if (!fs.existsSync(LEX_PATH)) {
  console.error(`找不到运镜特效库：${LEX_PATH}\n请确认 skills/novel-storyboard/assets/shot-lexicon-150.json 在位`);
  process.exit(2);
}
const LEX = JSON.parse(fs.readFileSync(LEX_PATH, 'utf8'));
const MOVES = new Map(LEX.moves150.map((e) => [e.en, { n: e.en, name: e.name, cat: e.cat, enum: e.enum, role: e.role ?? [], sizes: e.sizes ?? [], use: e.use ?? '' }]));
const FX = new Map(LEX.fx150.map((e) => [e.en, { n: e.en, name: e.name, layer: e.layer, kind: e.kind, burst: e.burstCapable === true, use: e.use ?? '' }]));
const MOVE_SIZES = new Map(LEX.moves150.map((e) => [e.en, new Set(e.sizes ?? [])]));

/* ------------------------------------------------------------------ */
/* 分镜功能池：先判这一镜干什么，再在池内按「全系列用得最少」轮换         */
/* ------------------------------------------------------------------ */
/* 选词池：按 150 库自带的 role 现算，不手写编号——库一改，池子跟着变 */
const TAG_ROLE = {
  establish: 'establish', dialog: 'dialogue', dialog_confront: 'dialogue',
  emotion: 'emotion', emotion_hard: 'emotion', emotion_burst: 'punch',
  prop: 'reveal', micro: 'emotion', group: 'establish', chase: 'chase',
  entrance: 'entrance', lonely: 'emotion', empty: 'establish',
  confined: 'cliff', reveal: 'reveal', suspense: 'cliff', pressure: 'twist',
};
const ALL_MOVES = LEX.moves150.map((e) => e.en);
const POOLS = Object.fromEntries(Object.entries(TAG_ROLE).map(([tag, role]) => {
  const hit = LEX.moves150.filter((e) => (e.role ?? []).includes(role)).map((e) => e.en);
  return [tag, hit.length ? hit : ALL_MOVES];
}));
/* 叙事功能 → 运镜池：分镜里写的是 storyFunction，池子就得按它取，
   否则「标注是爽点、运镜是建置」这种驴唇不对马嘴的搭配会一路带进提示词 */
const POOL_BY_ROLE = Object.fromEntries([...new Set(Object.values(TAG_ROLE))].map((role) => {
  const hit = LEX.moves150.filter((e) => (e.role ?? []).includes(role)).map((e) => e.en);
  return [role, hit.length ? hit : ALL_MOVES];
}));

/* 判定标签 → 叙事功能：schema 的 STORY_FUNCTIONS 只有 10 个值，这里一一对上，
   不新增枚举——多了就过不了 ep-mix 的分量口径 */
const TAG_FN = {
  establish: 'establish', dialog: 'dialogue', dialog_confront: 'dialogue',
  emotion: 'emotion', emotion_hard: 'emotion', emotion_burst: 'punch',
  prop: 'reveal', micro: 'reveal', group: 'establish', chase: 'chase',
  entrance: 'entrance', lonely: 'emotion', empty: 'establish',
  confined: 'cliff', reveal: 'reveal', suspense: 'cliff', pressure: 'twist',
};
/* 画面特效：一条只挂一个主特效，且必须有物理动机、咬得住本场光照与场景
   键＝assets/shot-lexicon-150.json 里的 en 名，改库即生效，脚本不再存编号 */
const FX_RULES = [
  ['cracks spreading', /(手机.*(飞出|摔|磕|砸)|屏幕裂|碎屏|裂开|崩裂)/, ['close', 'extreme-close', 'medium'], null, null],
  ['water splashing', /(泥水|水坑|踩进|水花|溅|跳板)/, ['medium', 'close', 'wide'], null, null],
  ['smoke dust', /(摔|栽进|扑倒|踉跄|扑腾|扬起)/, ['medium', 'close', 'wide'], null, null],
  ['falling leaves', /(落叶|叶子|枯叶|风掀|风卷)/, ['medium', 'wide'], null, null],
  ['falling petals', /(花瓣)/, ['medium', 'close'], null, null],
  ['sandstorm', /(扬尘|尘土|浮土|风沙|沙尘)/, ['wide', 'medium'], null, null],
  ['rain', /(下雨|暴雨|雨中|雨声)/, ['wide', 'medium', 'close'], null, null],
  ['lightning side light', /(雷|闪电|劈)/, ['wide', 'medium'], null, null],
  ['motion blur', /(甩|冲过|掠过|疾走|奔跑|奔)/, ['medium', 'wide'], null, null],
  ['backlight', /(夕光|逆光|光斑|阳光|日头|反光)/, ['medium', 'close', 'wide'], null, null],
  ['fog / mist', /./, ['wide', 'medium', 'close'], ['日（夜）', '夜'], ['S01', 'S03', 'S05']],
  ['morning mist', /./, ['wide', 'medium', 'close'], null, ['S02', 'S06']],
  ['sunset rim light', /./, ['medium', 'close', 'wide'], ['日（黄昏）'], null],
  ['volumetric light', /./, ['wide', 'medium', 'extreme-wide'], ['日', '日（晨）'], null],
];

/* 落到具体实物上的写法：词库原句的泛指换成这一镜的东西（键＝150 库英文名） */
const FX_ADAPT = {
  'water splashing': '泥水被踩得炸开成柱状水花，泥点悬空可见',
  'smoke dust': '土路上的浮土被风整片卷起，横向推进吞没背景',
  'morning mist': '湿冷水汽从画面对角涌入，逐渐淹没到脚踝',
  'cracks spreading': '裂纹从受力点缓慢扩展，碎片悬停半秒才坠落',
  'falling leaves': '风把落叶卷成旋转的漏斗状小旋涡',
  'backlight': '强烈逆光在主体边缘勾出一圈金边',
  'volumetric light': '光束斜射下来，光柱里的浮尘缓缓浮动',
  'sunset rim light': '黄昏的低角度侧光在肩线勾出一道暖边',
  'motion blur': '主体高速掠过画面，留下强烈的方向性拖影',
  'lightning side light': '一道侧向闪电把整个空间瞬间打成冷白色',
};

const SIZE_ZH = { 'extreme-wide': '大远景', wide: '全景', medium: '中景', close: '特写', 'extreme-close': '大特写' };
const LENS = {
  'extreme-wide': '24mm 广角，深景深', wide: '35mm 广角，深景深', medium: '50mm 标准，中景深',
  close: '50mm 标准，浅景深', 'extreme-close': '85mm 长焦，极浅景深',
};
const CAM_ZH = {
  'Static Shot': '固定', 'Push In': '推', 'Pull Out': '拉', 'Tracking Shot': '跟拍',
  'Pan Left': '左摇', 'Pan Right': '右摇', 'Truck Left': '左移', 'Truck Right': '右移',
  'Tilt Up': '仰摇', 'Tilt Down': '俯摇', 'Arc Shot': '环绕', POV: '主观视角',
  'Zoom In': '变焦推', 'Zoom Out': '变焦拉', 'Shake Slightly': '轻微晃动',
  'Shake Strongly': '强烈晃动', 'Pedestal Up': '升', 'Pedestal Down': '降',
  'Roll Clockwise': '顺旋', 'Roll Counterclockwise': '逆旋',
};
const CENTER_TECH = /(center|central|overhead|top-down|bird|flat-on|symmetr)/i;
const DIAG_TECH = /(dutch|diagonal|corner|oblique)/i;
const SYM_TECH = /(symmetr|two-shot|group|ensemble)/i;

/* 台词镜的身体反应：把情绪外化成动作，避免「开口说话」一句铺满全片 */
const REACTION = [
  '肩线绷紧，视线压在对话对象脸上',
  '喉头动了一下，手指攥紧衣角',
  '下颌绷住，眼睛没有眨',
  '身体前倾半寸，嘴唇抿成一条线',
  '肩膀轻轻塌下去，视线落回手里',
  '眉头压低，指节在身侧收紧',
  '眼尾泛红，硬把视线抬回对方脸上',
];

const RE = {
  chase: /(冲|扑|追|跑|奔|摔|栽|扯|夺|抢|拽|撞|掀|扑腾|扑棱|疾走|逃|踢|踹)/,
  entrance: /(走进|进门|推开|踏进|迈|走向|走来|凑近|逼近|跟着|跟上|穿过|跨进|坐到|起身|离开|转身)/,
  confined: /(门缝|窗缝|百叶|窥|偷看|偷听|隔门|隔着|门外|门口)/,
  lonely: /(独|愣|半天|沉默|低头|望着|站定|坐在|蹲在|一个人|空荡)/,
  hard: /(吼|怒|逼|质问|冷笑|咬牙|瞪|摔|骂|狠|威胁|还钱|赔|滚|闭嘴|敢|凭什么|签字|退钱|扣|压价)/,
  realize: /(原来|认出|明白|才知|脸色|瞬间|突然|这才|懂了|看清|愣住)/,
};
const ANIMAL = /(鸡|鸭|鹅|狗|犬|猫|牛|羊|马|鸟|猪)/;

const stripEnd = (s) => String(s ?? '').trim().replace(/[。；;，,]+$/u, '');
const lc = (s) => String(s ?? '').replace(/\s/gu, '').length;
const round1 = (n) => Math.round(n * 10 + 1e-6) / 10;

/* ------------------------------------------------------------------ */
/* 参数与上游产物定位                                                   */
/* ------------------------------------------------------------------ */
const USAGE = `用法：node scripts/board-draft.mjs --project <项目目录> [选项]

  --project, -p <dir>   项目根（output/<剧名>/），自动找 01–04 阶段产物
  --out, -o <file>      草稿写哪；默认 <项目根>/06-storyboard/<剧名>-storyboard.json
  --lang <zh|en>        报告与提示词语言，默认 zh
  --wps <n>             台词折算速度（字/秒），默认 4.5
  --actionSec <n>       动作拍统一秒数；默认按拍位推
  --minCut <n>          单镜下限秒数，默认 2
  --maxCut <n>          单镜上限秒数，默认 5
  --segSec <n>          段上限秒数，默认 15
  --tol <n>             集时长容差，默认 0.15（±15%）
  --balance | --no-balance  是否按 targetSeconds 配平，默认配平
  --backup | --no-backup    覆盖目标时是否留 .bak 备份，默认留；--no-backup 不留
  --help, -h            打印本用法

目标文件已存在时默认先写 <名>.bak-<ISO> 备份再覆盖，备份名会在输出里告诉你；
批量重排不想要备份时加 --no-backup。同一目录里只保留最近 3 份 .bak，更早的自动清掉。`;

function parseArgs(argv) {
  const a = { project: null, out: null, lang: 'zh', wps: 4.5, actionSec: 0, minCut: 2, maxCut: 5, segSec: 15, tol: 0.15, balance: true, backup: true };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--project' || k === '-p') a.project = argv[++i];
    else if (k === '--out' || k === '-o') a.out = argv[++i];
    else if (k === '--lang') a.lang = argv[++i];
    else if (k === '--wps') a.wps = Number(argv[++i]) || a.wps;
    else if (k === '--minCut') a.minCut = Number(argv[++i]) || a.minCut;
    else if (k === '--maxCut') a.maxCut = Number(argv[++i]) || a.maxCut;
    else if (k === '--segSec') a.segSec = Number(argv[++i]) || a.segSec;
    else if (k === '--tol') a.tol = Number(argv[++i]) || a.tol;
    else if (k === '--no-balance') a.balance = false;
    else if (k === '--balance') a.balance = true;
    else if (k === '--no-backup') a.backup = false;
    else if (k === '--help' || k === '-h') { console.log(USAGE); process.exit(0); }
    else if (k === '--actionSec') a.actionSec = Number(argv[++i]) || 0;
    else { console.error(`未知参数：${k}\n\n${USAGE}`); process.exit(2); }
  }
  return a;
}

/* 新旧目录名双向兼容：新目录名优先，旧目录名兜底 */
const STAGE_DIRS = {
  outline: ['01-outline', 'outline'],
  cast: ['02-characters', 'characters'],
  art: ['03-art', 'art'],
  script: ['04-script', 'script'],
  staging: ['05-staging', 'staging'],
  storyboard: ['06-storyboard', 'storyboard'],
};

function pick(dir, suffix) {
  const hits = [];
  const walk = (d, depth) => {
    let ents;
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (depth < 2) walk(p, depth + 1);
      } else if (e.name.endsWith(suffix)) hits.push(p);
    }
  };
  if (fs.existsSync(dir)) walk(dir, 0);
  return hits.sort((x, y) => fs.statSync(y).size - fs.statSync(x).size)[0] ?? null;
}

function findStage(names, suffix, root) {
  for (const n of names) {
    const hit = pick(path.join(root, n), suffix);
    if (hit) return hit;
  }
  // 最后兜底：旧项目把产物直接摊在项目根（只扫一层，不进 .work 免得拿到中间版本）
  const flat = [];
  try {
    for (const e of fs.readdirSync(root, { withFileTypes: true })) {
      if (e.isFile() && e.name.endsWith(suffix)) flat.push(path.join(root, e.name));
    }
  } catch { /* 目录不存在就让上层报缺产物 */ }
  return flat.sort((x, y) => fs.statSync(y).size - fs.statSync(x).size)[0] ?? null;
}

const args = parseArgs(process.argv.slice(2));
if (!args.project) {
  console.error('用法：node scripts/board-draft.mjs --project <项目目录> [--out <storyboard.json>] [--lang zh]');
  process.exit(2);
}
const PJ = path.resolve(args.project);

/* 开工闸：六步问答没收齐，一行镜都不许排。
   这是「每步先反问需求」的硬约束——不是文档里的一句叮嘱，缺答复直接 exit 4。 */
{
  const { spawnSync } = await import('node:child_process');
  const QA = path.join(HERE, '..', '..', 'scripts', 'qa.mjs');
  const g = spawnSync(process.execPath, [QA, 'gate', PJ, '--steps', '01,02,03,04,05,06'], { encoding: 'utf8' });
  process.stdout.write(g.stdout || '');
  process.stderr.write(g.stderr || '');
  if (g.status !== 0) process.exit(4);
}

const files = {
  script: findStage(STAGE_DIRS.script, '-script.json', PJ),
  outline: findStage(STAGE_DIRS.outline, '-outline.json', PJ),
  cast: findStage(STAGE_DIRS.cast, '-cast.json', PJ),
  art: findStage(STAGE_DIRS.art, '-art.json', PJ),
};
for (const [k, v] of Object.entries(files)) {
  if (!v) { console.error(`找不到 ${k} 产物：请先跑完上游那一段`); process.exit(2); }
}
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const script = read(files.script);
const outline = read(files.outline);
// 口径以剧本为准：单镜上限 / 段长 / 容差剧本写了就按剧本，命令行只做兜底覆盖
const SP = script.params ?? {};
if (Number(SP.maxCutSeconds) > 0) args.maxCut = Number(SP.maxCutSeconds);
if (Number(SP.minCutSeconds) > 0) args.minCut = Number(SP.minCutSeconds);
if (Number(SP.maxSegmentSeconds) > 0) args.segSec = Number(SP.maxSegmentSeconds);
if (Number(SP.tolerance) > 0) args.tol = Number(SP.tolerance);
const cast = read(files.cast);
const art = read(files.art);

/* ------------------------------------------------------------------ */
/* 角色表：outline 定编号顺序，cast 补身份；通用身份自动推导             */
/* ------------------------------------------------------------------ */
const CHARS = new Map();
outline.characters.forEach((c, i) => {
  CHARS.set(`C${String(i + 1).padStart(2, '0')}`, {
    name: c.name, aliases: [...(c.aliases ?? [])], tier: c.tier ?? '', persona: {},
  });
});
cast.characters.forEach((c, i) => {
  const id = `C${String(i + 1).padStart(2, '0')}`;
  const cur = CHARS.get(id);
  if (!cur) return;
  cur.persona = c.persona ?? {};
  for (const a of c.aliases ?? []) if (!cur.aliases.includes(a)) cur.aliases.push(a);
});

const NAME2ID = new Map();
for (const [id, c] of CHARS) {
  for (const nm of [c.name, ...c.aliases]) if (nm) NAME2ID.set(nm, id);
}

/** 通用身份：优先用 persona.generic；否则由 gender/ageRange/identity 末句拼，动物单列 */
function genericOf(id) {
  const c = CHARS.get(id);
  if (!c) return '一名在场者';
  const p = c.persona ?? {};
  if (p.generic) return p.generic;
  const identity = String(p.identity ?? '').replace(/[。；;]/gu, '，');
  const age = String(p.ageRange ?? '');
  if (ANIMAL.test(identity) || ANIMAL.test(String(p.gender ?? ''))) {
    const g = String(p.gender ?? '');
    const noun = /雄鸡|公鸡/.test(g + identity) ? '公鸡' : /母鸡/.test(g + identity) ? '母鸡' : /狗|犬/.test(identity) ? '土狗' : '动物';
    return `一只${age ? age + '的' : ''}${noun}`;
  }
  const tail = identity.split('，').filter(Boolean).pop() ?? '';
  // 身份末句若撞上任何人物的姓名/别名（如「账号凯哥收果」），整句弃用，只留年龄性别——
  // 通用身份里出现角色名会被「禁角色名」门拦下，且读起来也别扭
  const dirty = [...NAME2ID.keys()].some((nm) => nm && tail.includes(nm));
  const cleaned = dirty ? '' : tail.replace(/^(现在|如今|目前|现|目前是)/u, '').replace(/^在/gu, '');
  const gender = /女/.test(String(p.gender ?? '')) ? '女性' : /男/.test(String(p.gender ?? '')) ? '男性' : '';
  const head = `一名${age}${gender}`;
  return cleaned ? `${head}，${cleaned}` : head;
}

/** 去人名 → 通用身份；顺带去掉程序会加的符号与秒数 */
function sanitizeNames(text) {
  let t = String(text ?? '');
  for (const [nm, id] of [...NAME2ID.entries()].sort((a, b) => b[0].length - a[0].length)) {
    if (nm && t.includes(nm)) t = t.replaceAll(nm, `§${id}§`);
  }
  for (const id of CHARS.keys()) t = t.replaceAll(`§${id}§`, genericOf(id));
  // 通用身份里若残留别人物的别名/本名，换成在场者（人名门只认台词里的称呼）
  for (const nm of NAME2ID.keys()) if (nm && t.includes(nm)) t = t.replaceAll(nm, '在场者');
  t = t.replace(/\d+(?:\.\d+)?\s*(?:[–\-~至到]\s*\d+(?:\.\d+)?)?\s*秒/gu, '');
  t = t.replace(/\d{1,2}:\d{2}/gu, '');
  t = t.replace(/[{}<>（）[\]【】]/gu, '');
  return t.replace(/\s+/gu, ' ').trim().replace(/^[，。]+|[，。]$/gu, '');
}

function findChars(text, whitelist) {
  const out = [];
  for (const [nm, id] of [...NAME2ID.entries()].sort((a, b) => b[0].length - a[0].length)) {
    if (nm && text.includes(nm) && !out.includes(id) && (!whitelist || whitelist.has(id))) out.push(id);
  }
  return out;
}

function findProps(text, sceneProps = []) {
  const out = [];
  const t = String(text ?? '');
  for (const pid of sceneProps) {
    const p = art.props.find((x) => x.id === pid);
    if (!p) continue;
    const base = p.name.split('（')[0].split('(')[0];
    if (base && t.includes(base) && !out.includes(pid)) { out.push(pid); continue; }
    // 同义词兜底：道具名与画面用词常常不是一套说法（「竹篙」vs「篙」），
    // 词表只在 refs-lexicon 里维护一份，这里复用同一组判定口径
    const propText = `${p.name ?? ''} ${p.image?.prompt ?? ''}`;
    const hit = GROUPS.some((g) => g.some((v) => hasWord(propText, v)) && g.some((v) => hasWord(t, v)));
    if (hit && !out.includes(pid)) out.push(pid);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* 切与段                                                              */
/* ------------------------------------------------------------------ */
const USED = new Map();   // 技法全系列用量
const OVER = [];          // 台词比单镜上限长的镜（剧本层问题，必须报出来）
const DURATION = [];      // 集总时长偏离 targetSeconds±tolerance 的集
const BALANCE = [];       // 每集配平前后的秒数（配平也救不回来的会同时进 DURATION）
const FXSERIES = new Map(); // 特效全系列用量

function pickMove(tag, size, usedSet) {
  const pool = POOLS[tag] ?? POOL_BY_ROLE[tag] ?? POOL_BY_ROLE.dialogue ?? ALL_MOVES;
  // 回退也走 en 名：库已改成以 en 为键，别再用 1/2/11 那种编号兜底（会直接取空）
  let cands = pool.filter((n) => MOVE_SIZES.get(n)?.has(size));
  if (!cands.length) cands = ALL_MOVES.filter((n) => MOVE_SIZES.get(n)?.has(size));
  if (!cands.length) cands = [...ALL_MOVES];
  const free = cands.filter((n) => !usedSet.has(n));
  const list = free.length ? free : cands;
  let best = list[0] ?? ALL_MOVES[0];
  let bestCount = Infinity;
  for (const n of list) {
    const c = USED.get(n) ?? 0;
    if (c < bestCount) { best = n; bestCount = c; }
  }
  return best;
}

function moveText(n) {
  // 150 库只给 use（用途），没有长描述——按用途起句，别拼出 undefined
  const m = MOVES.get(n);
  return `${m.name}：${String(m.use ?? '').split('，适合')[0].trim()}`;
}

function fxText(n, action) {
  const f = FX.get(n);
  if (n in FX_ADAPT) return `${f.name}：${FX_ADAPT[n]}`;
  if (n === 58) {
    let obj = '袜子';
    for (const k of ['围裙', '袖', '衣', '布']) if (action.includes(k)) { obj = { 袖: '袖子', 衣: '衣料' }[k] ?? k; break; }
    return `布料撕裂：${obj}在撕扯处纤维断裂，布片飘落`;
  }
  return `${f.name}：${String(f.use ?? '').trim()}`;
}

function pickFx(action, size, lighting, sceneId, epCap, seriesCap, allowBurst = true) {
  for (const [n, rx, sizes, lights, scenes] of FX_RULES) {
    if (seriesCap.get(n) >= 10) continue;
    // 爆点只落收拍或转拍末：这一镜位置不允许就直接跳过，换下一条规则，不白占一个特效额度
    if (!allowBurst && FX.get(n)?.burst) continue;
    if (!sizes.includes(size)) continue;
    if (lights && !lights.includes(lighting)) continue;
    if (scenes && !scenes.includes(sceneId)) continue;
    if (rx && !rx.test(action ?? '')) continue;
    if (epCap.get(n) >= 2) continue;
    return n;
  }
  return null;
}

function classify(cut, body, hasLine) {
  const lt = `${cut._line}|${body}`;
  if (!cut.characters.length) return 'empty';
  if (hasLine) {
    if (cut.characters.length >= 2) return RE.hard.test(lt) ? 'dialog_confront' : 'dialog';
    if (RE.realize.test(lt)) return 'emotion_burst';
    return RE.hard.test(lt) ? 'emotion_hard' : 'emotion';
  }
  if (RE.confined.test(body) && ['medium', 'close'].includes(cut.size)) return 'confined';
  if (RE.chase.test(body)) return 'chase';
  if (cut.size === 'extreme-close') return 'micro';
  if (cut.props.length && ['close', 'extreme-close'].includes(cut.size)) return 'prop';
  if (RE.entrance.test(body)) return 'entrance';
  if (cut.characters.length >= 3) return 'group';
  if (RE.lonely.test(body)) return 'lonely';
  return cut.characters.length >= 2 ? 'dialog' : 'emotion';
}

function sceneOf(sceneId) {
  return art.scenes.find((s) => s.id === sceneId) ?? { name: sceneId, anchors: [] };
}

function buildCut(epNo, scene, beats, idx) {
  const chars = [];
  const props = [];
  const actions = [];
  const speakers = [];
  let dlgSec = 0;
  for (const b of beats) {
    if (b.line) {
      if (b.speaker && b.speaker !== 'VO' && !chars.includes(b.speaker)) chars.push(b.speaker);
      speakers.push(b.speaker);
      dlgSec += lc(b.line) / args.wps;
    } else if (b.action) {
      actions.push(b.action);
      for (const c of findChars(b.action, new Set(scene.characters))) if (!chars.includes(c)) chars.push(c);
      for (const p of findProps(b.action, scene.props ?? [])) if (!props.includes(p)) props.push(p);
    }
  }
  if (!chars.length) chars.push(...(scene.characters ?? []).slice(0, 1));
  let note;
  let onScreen = chars;
  if (onScreen.length > 3) {
    note = '同框人数超过三人，生成时拆成两组反应镜头分别认领';
    onScreen = onScreen.slice(0, 3);
  }
  const actBeats = beats.filter((b) => b.action).length;
  const actPerBeat = args.actionSec > 0 ? args.actionSec : 2.5;
  const actExact = actBeats * actPerBeat;
  const actionSec = actBeats * args.actionSec;
  // 台词秒数逐拍取一位小数再累加，与 novel-storyboard 的 expandScript 完全同口径，
  // 闸怎么算这里就怎么算，避免两边差 0.02 秒互相打架。
  // 动作拍不再单独占秒：一镜里人边说边动才是常态，若动作另起一镜，60 秒剧本会被撑到 140 秒。
  const dlgExact = beats.reduce((n, b) => n + (b.line ? round1(lc(b.line) / args.wps) : 0), 0);
  const over = dlgExact > args.maxCut;
  if (over) OVER.push({ ep: epNo, sceneIndex: scene.sceneIndex, chars: lc(beats.filter((b) => b.line).map((b) => b.line).join('')), sec: round1(dlgExact) });
  const cap = Number(args.maxCut) || 5;
  const floor = Number(args.minCut) || 2;
  // 台词撑不出下限就给下限，撑破上限就如实记 OVER——绝不悄悄放宽上限掩盖剧本超量
  // 台词秒必须被分镜秒完全覆盖：先向上取到 0.1 网格，再兜一层浮点——2.9000000000000004 这种
  // 二进制误差会让闸判「2.9 秒装不进 2.9 秒」，所以网格值一旦小于台词秒就再进一档。
  // 纯动作镜没有台词可摊，早先一律给下限 2 秒——剧本层按「动作拍 × 2.5 秒」折算，
  // 草稿只给 2 秒，一集十几拍就凭空少掉二三十秒，必然落在集时长门外（复审报告 R2）。
  // 有台词的镜仍以台词秒为准（边说边动，不叠加，否则 60 秒剧本会撑到 140 秒）。
  let sec = Math.ceil(Math.max(dlgExact, actExact) * 10 - 1e-9) / 10;
  if (sec < dlgExact) sec = Math.round(sec * 10 + 1) / 10;
  sec = round1(Math.min(cap, Math.max(floor, sec)));
  const hasLine = beats.some((b) => b.line);
  const size = hasLine ? 'close' : idx === 0 ? 'wide' : 'medium';

  const sc = sceneOf(scene.sceneId);
  const sceneName = sc.name ?? scene.sceneId;
  const anchor = (sc.anchors ?? [])[0]?.name ?? '';
  const nameOf = (id) => CHARS.get(id)?.name ?? id;
  const shortOf = (id) => {
    const g = genericOf(id);
    return g.replace(/^一名|^一只/gu, '').split('，').pop().replace(/^[\d约上下余]{0,3}十?[一二三四五六七八九十]*岁?/u, '').trim() || g;
  };
  const propName = (pid) => art.props.find((p) => p.id === pid)?.name.split('（')[0] ?? pid;
  const body = actions.map(stripEnd).join('；');

  const react = REACTION[(epNo * 7 + idx * 3) % REACTION.length];
  const sp = speakers.find((x) => x && x !== 'VO');
  let base;
  if (actions.length) base = sanitizeNames(body);
  else if (speakers[0] === 'VO') base = `画外音响起，镜头停在场人物的反应上，唇形保持闭合，${react}`;
  else if (sp) base = `${genericOf(sp)}开口说话，${react}`;
  else base = '人物在场景内完成本段动作，镜头保持观察';
  base = sanitizeNames(base);

  let frame = `${SIZE_ZH[size]}，${sceneName}${anchor ? '，' + anchor : ''}，${body || react}`;
  if (chars.length) frame += `，画面人物：${onScreen.map(nameOf).join('、')}`;
  if (props.length) frame += `，随身物件：${props.map(propName).join('、')}`;

  const idx0 = idx === 0;
  return {
    beats: [beats[0]._n, beats[beats.length - 1]._n],
    seconds: sec,
    size,
    camera: 'Static Shot',
    characters: onScreen,
    props,
    frame,
    shot: base,
    lens: LENS[size],
    cameraPosition: chars.length >= 2 ? '双人 + 平视正面' : '单人 + 平视正面',
    composition: size === 'close' ? '中心构图' : '三分法',
    eyeline: props.length && ['close', 'extreme-close'].includes(size) ? props.map(propName).join('、') : chars.length >= 2 ? '对方面部' : '手中之物',
    focus: props.length && ['close', 'extreme-close'].includes(size) ? `锁定${props.map(propName).join('、')}细节` : `锁定${onScreen.map(shortOf).join('、') || '场景主体'}上半身`,
    stability: 'stable',
    ...(note ? { note } : {}),
    _body: body, _hasLine: hasLine, _base: base, _dlg: round1(dlgExact), _line: speakers.length ? beats.filter((b) => b.line).map((b) => b.line).join('；') : '', _idx0: idx0,
    _beats: beats,
  };
}

function finalize(cut, idx, n, scene, lighting, usedSet, fxState) {
  // 叙事功能在 prepareSegment 里已经落定（段首宽景定场 / 判定标签映射），
  // 这里直接按叙事功能取运镜池：标注是爽点就必须拿爽点池里的运镜，不许各说各的。
  const role = cut.storyFunction ?? 'dialogue';
  const m = pickMove(role, cut.size, usedSet);
  usedSet.add(m);
  USED.set(m, (USED.get(m) ?? 0) + 1);
  cut.camera = MOVES.get(m).enum;
  cut.move = MOVES.get(m).name;
  cut.moveTag = role;
  let shot = cut._base ? `${moveText(m)}；${cut._base}` : moveText(m);
  if (fxState.ep < 8) {
    const okBurst = burstAllowed(cut._lay);
    const fx = pickFx(cut._body, cut.size, lighting, scene.sceneId, fxState.cap, FXSERIES, okBurst);
    if (fx && (okBurst || !FX.get(fx)?.burst)) {
      fxState.ep += 1;
      fxState.cap.set(fx, (fxState.cap.get(fx) ?? 0) + 1);
      FXSERIES.set(fx, (FXSERIES.get(fx) ?? 0) + 1);
      const meta = FX.get(fx);
      cut.fx = meta.name;
      // vfx 只收 kind=normal 的画面层效果：调色/风格/转场级另有归属，塞进单镜会被闸拒
      if (meta.kind === 'normal') cut._fx = fx;
      shot = `${shot}；${fxText(fx, cut._body)}`;
    }
  }
  cut.shot = stripEnd(shot.replace(/[{}<>（）[\]【】]/gu, ''));
  if (CENTER_TECH.test(m)) cut.composition = '中心构图';
  else if (DIAG_TECH.test(m)) cut.composition = '对角线';
  else if (SYM_TECH.test(m)) cut.composition = '对称';
  if ([43, 53, 96].includes(m)) cut.stability = 'handheld';
  else if ([52, 54, 31, 58, 65].includes(m)) cut.stability = 'slight-shake';

  // 镜头卡固定四件：叙事功能、具名运镜、画面层特效、结尾状态。
  // 缺任意一件，下游配方无从选、下一镜也不知道从哪儿接。
  cut.storyFunction = role;
  cut.cameraMove = [m];
  cut.vfx = cut._fx ? [cut._fx] : [];
  cut.endHook = endHookOf(cut);
  cut.soundHook = soundHookOf(cut, scene);
  return cut;
}

/* 结尾状态：取本镜最后一个动作的半程收束点，没有动作就收在表情上。
   写法固定，是为了让下一镜的起手有明确接口，而不是「人还在那」这种空话。 */
function endHookOf(cut) {
  const bs = cut._beats ?? [];
  const withAct = [...bs].reverse().find((b) => b.action);
  const act = stripEnd(sanitizeNames(withAct?.action ?? '')).slice(0, 30);
  const who = cut.characters.length >= 2 ? '两人' : (cut.characters[0] ? '人物' : '画面主体');
  if (act) return `${who}停在「${act}」半程，手还举着没放下，下一镜从这个动作接着走`;
  return `${who}的表情定在半信半疑上，嘴唇刚合，视线没有移开，下一镜从这里接`;
}

/* 同期声钩子：给下一镜的音景留接口，不写具体音效名（音景由段级 soundscape 统一给） */
function soundHookOf(cut, scene) {
  const indoor = isIndoor(sceneOf(scene?.sceneId ?? '')?.name ?? '');
  return cut._hasLine
    ? `台词落点后的余响${indoor ? '，室内低混响收得干净' : '，户外风声压过尾音'}`
    : `动作声收在这一镜尾，${indoor ? '室内混响短' : '户外风噪持续'}`;
}

const hhmmss = (t) => {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const ms = Math.round((t - Math.floor(t)) * 1000);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
};

function alignLine(cuts) {
  if (cuts.length <= 1) return '目标视频在 0.00 秒处完全参照图 1（来自镜头 1）。';
  let t = 0;
  const starts = cuts.map((c) => { const v = t; t = round1(t + c.seconds); return v; });
  return '参考图与目标视频的对齐——' + cuts.map((_, i) => `图 ${i + 1}（来自镜头 ${i + 1}）对齐目标视频 ${starts[i].toFixed(2)} 秒处`).join('；') + '。';
}

const AMBIENT = {
  indoor: '室内的持续环境声，器物磕碰与布料摩擦',
  outdoor: '户外的持续环境声，风穿过草木，远处有鸡鸣',
};
const isIndoor = (name) => /(棚|屋|堂|店|室|房|厅|仓|铺)/u.test(name ?? '');

/** 音景可覆盖：<项目>/06-storyboard/ambience.json 写成 { "S01": "…", "S02": "…" }，不写就用通用底。 */
let AMB_OVERRIDE = {};
try {
  const p = STAGE_DIRS.storyboard
    .map((d) => path.join(PJ, d, 'ambience.json'))
    .find((f) => fs.existsSync(f));
  if (p) AMB_OVERRIDE = JSON.parse(fs.readFileSync(p, 'utf8'));
} catch { AMB_OVERRIDE = {}; }

/* 一镜一功能：段首宽景必是定场，其余按判定标签翻成叙事功能。
   功能先落、运镜后挑（按功能取池），标注和运镜就不会各说各的。 */
function prepareSegment(epNo, scene, cuts, segNo) {
  const lays = beatLayout(cuts);
  cuts.forEach((c, i) => {
    c.beatSlot = lays[i].slot;
    c._lay = lays[i];
    if (i === 0 && segNo === 1) {
      // 全片第一镜必须交代「在哪儿」：台词照录，但画面先给全景定场
      if (!['wide', 'extreme-wide'].includes(c.size)) {
        c.size = 'wide';
        c.lens = LENS.wide;
        c.frame = c.frame.replace(/^(大远景|全景|中景|特写|大特写)/u, SIZE_ZH.wide);
      }
      c.storyFunction = 'establish';
    } else if (i === 0 && ['wide', 'extreme-wide'].includes(c.size)) c.storyFunction = 'establish';
    else if (!c.storyFunction) {
      const fn = TAG_FN[classify(c, c._body, c._hasLine)] ?? 'dialogue';
      // 有台词的镜，即便画面里只有一个人，镜头语言上也是正反打的对话镜；
      // 情绪镜的活儿交给没台词的反应镜去认领，别把「说话」这件功能丢掉。
      c.storyFunction = c._hasLine && (fn === 'emotion' || fn === 'dialogue') ? 'dialogue' : fn;
    }
  });
  return { epNo, scene, cuts, segNo };
}

function emitSegment(seg, epFx) {
  const { epNo, scene, cuts, segNo } = seg;
  const sc = sceneOf(scene.sceneId);
  const sceneName = sc.name ?? scene.sceneId;
  const usedSet = new Set();
  const fxState = { ep: epFx.n, cap: epFx.cap };
  // 拍位已在 prepareSegment 落定：finalize 挑特效要看这一镜的起止拍（爆点不许落在起拍承拍）
  cuts.forEach((c, i) => finalize(c, i, cuts.length, scene, scene.lighting ?? '', usedSet, fxState));
  epFx.n = fxState.ep;

  // 首帧引用：段首镜给本场场景资产（交代在哪儿），其余按本镜第一个角色的锚定图给，
  // 保证每段至少一条场景资产、且角色锚定图取自本场在场人物——两道引用门才都过得去。
  const sceneRef = `${scene.sceneId}_${sceneName}_场景资产.png`;
  cuts.forEach((c, i) => {
    const cid = (c.characters ?? [])[0];
    const charRef = cid && CHARS.get(cid) ? `${cid}_${CHARS.get(cid).name}_锚定图.png` : null;
    c.firstFrameRef = i === 0 ? sceneRef : (charRef ?? sceneRef);
  });

  const chars = [...new Set(cuts.flatMap((c) => c.characters))];
  const shortOf = (id) => genericOf(id).replace(/^一名|^一只/gu, '').split('，').pop();
  const blocking = `${sceneName}内，${chars.map(shortOf).join('、') || '在场人物'}按剧本站位分列画面两侧，相距约两步，面朝对方或场景主体；本段镜头沿节拍依次推进。`;
  const sound = AMB_OVERRIDE[scene.sceneId]
    ?? (isIndoor(sceneName) ? AMBIENT.indoor : AMBIENT.outdoor);

  let t = 0;
  const lines = cuts.map((c, i) => {
    const start = round1(t); t = round1(t + c.seconds);
    const d = (c._beats ?? []).filter((b) => b.line).map((b) => (b.speaker === 'VO'
      ? `<d>[画外音]${b.line}</d>`
      : `<d>[${CHARS.get(b.speaker)?.name ?? '在场者'}]${b.line}</d>`)).join('');
    const cam = CAM_ZH[c.camera] ?? '';
    const tail = cam && !c.shot.includes(cam) ? `，运镜为${cam}` : '';
    const head = i === 0 ? `[镜头 1]，${c.shot}${tail}` : `[镜头 ${i + 1}] 于 ${hhmmss(start)}，${c.shot}${tail}`;
    return head + (head.endsWith('。') ? '' : '。') + d;
  });
  const music = '极轻的低音弦乐持续音，只铺底不给旋律';
  return {
    id: `E${String(epNo).padStart(2, '0')}-${String(segNo).padStart(2, '0')}`,
    sceneIndex: scene.sceneIndex,
    cuts: cuts.map(({ _body, _hasLine, _base, _dlg, _line, _idx0, _beats, _lay, _fx, ...rest }) => rest),
    blocking,
    soundscape: sound,
    music,
    h3Prompt: `${alignLine(cuts)}\n\n整体视听描述：\n${lines.join('\n')}\n整体音景：\n${sound}\n非叙事配乐：\n${music}`,
  };
}

/* 分组即切分镜：按台词容量贪心装填。
   一镜的台词装到 1.8 秒（约 8 字）才封口，短句不许自己占一镜——
   60 秒剧本里 31 句台词，若每句都独立成镜，光最短 2 秒的下限就能把片子撑到 90 秒以上。
   动作拍不占秒，跟着同一镜走：人边说边动才是分镜常态。 */
function planGroups(beats, minDlg = 2.4) {
  const cap = Number(args.maxCut) || 5;
  const MIN_DLG = minDlg;
  const actSec = Number(args.actionSec) > 0 ? Number(args.actionSec) : 2.5;
  // 与 expandScript 同口径：逐句取一位小数再累加，闸怎么算这里就怎么算
  const dlgOf = (g) => g.reduce((n, b) => n + (b.line ? round1(lc(b.line) / args.wps) : 0), 0);
  // 过去的合并只盯台词秒数，纯动作拍（台词 0 秒）会被一路并进同一镜，
  // 再被单镜 5s 上限截断——短剧里动作拍是先后发生的，不是同时发生的，
  // 逐拍累加才对得上剧本折算，否则草稿系统性比剧本短一截（复审报告 R2）。
  const beatSec = (b) => {
    const dlg = b.line ? round1(lc(b.line) / args.wps) : 0;
    const act = (Number(b.actBeats) || 1) * actSec;
    return b.line ? Math.max(dlg, act) : act;
  };
  const secOf = (g) => g.reduce((n, b) => n + beatSec(b), 0);
  const groups = [];
  let cur = [];
  const flush = () => { if (cur.length) { groups.push(cur); cur = []; } };
  for (const b of beats) {
    if (cur.length && (secOf([...cur, b]) > cap + 1e-9 || dlgOf([...cur, b]) > cap)) flush();
    cur.push(b);
    if (secOf(cur) >= MIN_DLG || dlgOf(cur) >= MIN_DLG) flush();
  }
  flush();
  return groups;
}

/* 时长配平：切分口径与剧本折算一致（台词秒与动作拍秒逐拍累加，纯动作拍也占时长），
   草稿秒数本就贴着剧本折算；配平只负责把零头摊到各镜余量上，让每集落进
   targetSeconds±tolerance：短镜先涨、长镜后涨，一律不破单镜上限；
   超目标的集反向削到台词刚好装得下为止。
   削不动、涨不满的差额如实打印，让人知道该去剧本层加/删拍，而不是放宽闸。 */
function balanceEpisode(ep, sceneCuts) {
  if (!args.balance) return null;
  const target = Number(ep.targetSeconds) || Number(script.params?.targetSeconds) || 0;
  if (!target) return null;
  const tol = Number(script.params?.tolerance ?? args.tol);
  const lo = target * (1 - tol);
  const hi = target * (1 + tol);
  const cuts = sceneCuts.flatMap((x) => x.cuts);
  if (!cuts.length) return null;
  const cap = Number(args.maxCut) || 5;
  const floor = Number(args.minCut) || 2;
  const total0 = round1(cuts.reduce((n, c) => n + c.seconds, 0));
  if (total0 >= lo - 1e-9 && total0 <= hi + 1e-9) return { ep: Number(ep.ep), total0, total: total0, target, changed: false };

  // 每镜的可涨余量（涨到单镜上限）与可削余量（削到台词刚好装得下、不低于下限）
  const up = cuts.map((c) => round1(Math.max(0, cap - c.seconds)));
  const down = cuts.map((c) => round1(Math.max(0, c.seconds - Math.max(floor, Math.min(cap, Number(c._dlg) || 0)))));
  const sumUp = round1(up.reduce((a, b) => a + b, 0));
  const sumDown = round1(down.reduce((a, b) => a + b, 0));

  const apply = (delta) => {
    // delta>0 涨、delta<0 削；按余量比例分摊，再逐 0.1 修正到落进区间
    const pool = delta > 0 ? up : down;
    const sum = delta > 0 ? sumUp : sumDown;
    if (!sum) return;
    const want = Math.min(Math.abs(delta), sum) * Math.sign(delta);
    cuts.forEach((c, i) => {
      const step = round1((want * pool[i]) / sum);
      c.seconds = round1(Math.max(floor, Math.min(cap, round1(c.seconds + step))));
    });
  };

  let total = total0;
  const needUp = round1(lo - total);
  if (needUp > 0) apply(needUp);
  total = round1(cuts.reduce((n, c) => n + c.seconds, 0));
  // 比例分摊会因逐镜取整留残差，逐 0.1 补到下限为止
  while (total < lo - 1e-9) {
    const c = cuts.filter((x) => x.seconds < cap - 1e-9).sort((a, b) => a.seconds - b.seconds)[0];
    if (!c) break;
    c.seconds = round1(c.seconds + 0.1);
    total = round1(total + 0.1);
  }
  const needDown = round1(total - hi);
  if (needDown > 0) {
    apply(-needDown);
    total = round1(cuts.reduce((n, c) => n + c.seconds, 0));
    while (total > hi + 1e-9) {
      const c = cuts
        .filter((x) => x.seconds - 0.1 >= Math.max(floor, Math.min(cap, Number(x._dlg) || 0)) - 1e-9)
        .sort((a, b) => b.seconds - a.seconds)[0];
      if (!c) break;
      c.seconds = round1(c.seconds - 0.1);
      total = round1(total - 0.1);
    }
  }
  return { ep: Number(ep.ep), total0, total, target, lo, hi, changed: true };
}

function planEpisode(ep) {
  // 先把每场的切排完（不切段），配平时才能看到整集总量
  const build = (minDlg) => (ep.scenes ?? []).map((raw, si) => {
    const scene = {
      sceneIndex: si + 1, sceneId: raw.sceneId, lighting: raw.lighting ?? '',
      characters: raw.characters ?? [], props: raw.props ?? [],
    };
    const beats = (raw.flow ?? []).map((b, i) => ({ ...b, _n: i + 1 }));
    return { scene, cuts: planGroups(beats, minDlg).map((g, gi) => buildCut(ep.ep, scene, g, gi)) };
  });
  // 配平只能用「单镜上限」这条余量，切数不够时怎么摊都够不着 targetSeconds。
  // 这时把装填阈值调细（一镜少装一句台词 → 组更多 → 切更多），逐级重排到进区间为止，
  // 仍进不去就停在最细一档并如实报缺口——不许靠放宽单镜上限制造假绿（复审报告 R2）。
  let sceneCuts = build(2.4);
  let bal = balanceEpisode(ep, sceneCuts);
  let usedMinDlg = 2.4;
  for (const minDlg of [1.2, 0.6, 0]) {
    if (!bal || bal.changed === false || bal.total >= bal.lo - 1e-9) break;
    const next = build(minDlg);
    const nextBal = balanceEpisode(ep, next);
    if (!nextBal) break;
    const gained = nextBal.total > bal.total + 1e-9;
    sceneCuts = next; bal = nextBal; usedMinDlg = minDlg;
    if (!gained) break;
  }
  if (bal) BALANCE.push({ ...bal, minDlg: usedMinDlg });

  const segs = [];
  let segNo = 0;
  for (const { scene, cuts } of sceneCuts) {
    let bucket = [];
    let bucketSec = 0;
    for (const cut of cuts) {
      if (bucket.length && round1(bucketSec + cut.seconds) > args.segSec) {
        segNo += 1;
        segs.push(prepareSegment(ep.ep, scene, bucket, segNo));
        bucket = []; bucketSec = 0;
      }
      bucket.push(cut);
      bucketSec = round1(bucketSec + cut.seconds);
    }
    if (bucket.length) {
      segNo += 1;
      segs.push(prepareSegment(ep.ep, scene, bucket, segNo));
    }
  }
  return segs;
}

/* 集内功能配平：ep-mix 要求一集至少覆盖 5 类叙事功能。
   缺什么就补到最合适的镜上——补的是标注，也顺带把运镜池跟着换过去。 */
function patchFunctions(segs) {
  const cuts = segs.flatMap((s) => s.cuts);
  if (!cuts.length) return;
  const has = (fn) => cuts.some((c) => c.storyFunction === fn);
  const free = (c) => c && c.storyFunction !== 'establish' && c.storyFunction !== 'cliff';
  const last = cuts[cuts.length - 1];

  if (!has('establish')) {
    const c = cuts.find((x) => !x._hasLine && ['wide', 'extreme-wide', 'medium'].includes(x.size))
      ?? cuts.find((x) => !x._hasLine);
    if (c) c.storyFunction = 'establish';
  }
  if (!has('punch')) {
    const hard = cuts.filter((c) => free(c) && c !== last && c._hasLine && RE.hard.test(`${c._line}|${c._body}`));
    const pick = hard.sort((a, b) => b._line.length - a._line.length)[0]
      ?? cuts.filter((c) => free(c) && c !== last && c._hasLine).sort((a, b) => b.seconds - a.seconds)[0]
      ?? cuts.filter((c) => free(c) && c !== last)[0]
      ?? last;
    if (pick) pick.storyFunction = 'punch';
  }
  if (!has('cliff')) last.storyFunction = 'cliff';
  if (!has('reveal')) {
    const c = cuts.find((x) => free(x) && (x.props ?? []).length);
    if (c) c.storyFunction = 'reveal';
  }
  if (!has('entrance')) {
    const c = cuts.find((x) => free(x) && RE.entrance.test(x._body ?? ''));
    if (c) c.storyFunction = 'entrance';
  }
}

function buildEp(ep) {
  const epFx = { n: 0, cap: new Map() };
  const segs = planEpisode(ep);
  patchFunctions(segs);
  const segments = segs.map((s) => emitSegment(s, epFx));
  const total = round1(segments.reduce((n, s) => n + s.cuts.reduce((m, c) => m + c.seconds, 0), 0));
  const target = Number(ep.targetSeconds) || Number(script.params?.targetSeconds) || 0;
  const tol = Number(script.params?.tolerance ?? args.tol);
  if (target && (total > target * (1 + tol) + 1e-9 || total < target * (1 - tol) - 1e-9)) {
    const lo = round1(target * (1 - tol));
    const hi = round1(target * (1 + tol));
    DURATION.push({
      ep: Number(ep.ep), total, target, tol,
      cuts: segments.reduce((n, s) => n + s.cuts.length, 0),
      gap: round1(total < lo ? lo - total : total - hi),
    });
  }
  return { ep: Number(ep.ep), segments };
}

const board = {
  source: script.source ?? outline.source ?? path.basename(PJ),
  aspectRatio: args.aspect ?? (JSON.parse(fs.existsSync(path.join(PJ, 'project.json')) ? fs.readFileSync(path.join(PJ, 'project.json'), 'utf8') : '{}').aspect) ?? '9:16',
  promptLang: args.lang,
  // 单镜上限就是剧本口径里的 5 秒：不按最长台词镜放宽，放宽等于自己改自己的闸
  params: {
    maxSegmentSeconds: args.segSec,
    minCutSeconds: args.minCut,
    maxCutSeconds: args.maxCut,
    maxOnScreen: Number(script.params?.maxOnScreen) || 3,
    tolerance: Number(script.params?.tolerance ?? args.tol),
  },
  episodes: script.episodes.map(buildEp),
};

const out = args.out ?? path.join(PJ, '06-storyboard', `${board.source}-storyboard.json`);
fs.mkdirSync(path.dirname(out), { recursive: true });
// 覆盖前先留底：这份草稿是人工精修的起点，被无声覆盖过一次就等于白改一遍
let backup = null;
let pruned = 0;
if (fs.existsSync(out)) {
  if (args.backup) {
    backup = `${out}.bak-${new Date().toISOString().replace(/[:.]/gu, '-').slice(0, 19)}`;
    fs.copyFileSync(out, backup);
    // 同一目标的历史备份只留最近 3 份，免得 06 目录被 .bak 堆满
    const dir = path.dirname(out);
    const base = `${path.basename(out)}.bak-`;
    const olds = fs.readdirSync(dir).filter((f) => f.startsWith(base)).sort();
    for (const f of olds.slice(0, Math.max(0, olds.length - 3))) {
      fs.rmSync(path.join(dir, f), { force: true });
      pruned += 1;
    }
  }
}
fs.writeFileSync(out, JSON.stringify(board, null, 2), 'utf8');

const all = board.episodes.flatMap((e) => e.segments.flatMap((s) => s.cuts));
const fxN = all.filter((c) => c.fx).length;
const fns = new Map();
for (const c of all) fns.set(c.storyFunction, (fns.get(c.storyFunction) ?? 0) + 1);
const mixTxt = [...fns.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}×${v}`).join(' ');
const epTotals = board.episodes.map((e) => `${e.ep}:${round1(e.segments.flatMap((s) => s.cuts).reduce((n, c) => n + c.seconds, 0))}s`).join(' ');

console.log(`✓ 草稿 → ${out}`);
if (backup) console.log(`  旧稿已备份 → ${path.basename(backup)}（确认新稿没问题后可删）`);
if (pruned) console.log(`  已清掉 ${pruned} 份更早的 .bak（同一目标只留最近 3 份）`);
if (!args.backup) console.log('  --no-backup：未留备份，直接覆盖');
console.log(`  ${board.episodes.length} 集 / ${board.episodes.reduce((n, e) => n + e.segments.length, 0)} 段 / ${all.length} 切 / ${round1(all.reduce((n, c) => n + c.seconds, 0))}s（${epTotals}）`);
console.log(`  运镜 ${USED.size} 种，叙事功能 ${fns.size} 类（${mixTxt}）`);
console.log(`  画面特效 ${fxN} 镜（${Math.round((100 * fxN) / all.length)}%）`);
const balTxt = BALANCE.filter((b) => b.changed)
  .map((b) => `E${String(b.ep).padStart(2, '0')} ${b.total0}→${b.total}s`);
if (balTxt.length) console.log(`  时长配平（按剧本 targetSeconds 摊回单镜余量）：${balTxt.join('｜')}`);

let bad = 0;
if (DURATION.length) {
  bad += 1;
  for (const d of DURATION) {
    const short = d.total < round1(d.target * (1 - d.tol));
    const why = short
      ? `本集 ${d.cuts} 个切已全部顶到 ${args.maxCut}s 单镜上限，仍差 ${d.gap}s——内容量不够，回剧本层加拍或调 targetSeconds`
      : `已削到台词刚好装得下仍超 ${d.gap}s——回剧本层删句或调 targetSeconds`;
    console.log(`  ✗ 时长门：E${String(d.ep).padStart(2, '0')} 实 ${d.total}s，目标 ${d.target}s±${Math.round(d.tol * 100)}%（${round1(d.target * (1 - d.tol))}–${round1(d.target * (1 + d.tol))}s）——${why}`);
  }
}
if (OVER.length) {
  bad += 1;
  for (const o of OVER.slice(0, 8)) {
    console.log(`  ✗ 单镜门：E${String(o.ep).padStart(2, '0')} 场${o.sceneIndex} 一句台词 ${o.chars} 字 = ${o.sec}s，超过单镜上限 ${args.maxCut}s——剧本层拆句，不许放宽上限掩盖`);
  }
  if (OVER.length > 8) console.log(`  ……另有 ${OVER.length - 8} 镜同理`);
}
if (bad) {
  console.log('  草稿已写盘，但以上门不可能靠放宽参数过——先改剧本，再重跑本脚本');
  process.exit(1);
}
console.log('  下一步：novel-storyboard.mjs validate / render / export');
