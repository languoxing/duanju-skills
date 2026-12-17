#!/usr/bin/env node
// cross-check.mjs — 跨环节引用一致性校验（分镜 → cast / art / script）
// 零依赖。用法: node scripts/cross-check.mjs <项目根> [--only 06] [--quiet]
//
// 只读校验：不改任何一个上游文件，也不改分镜。有 error 就 exit 1。
// 编号从上游 JSON 读取，代码里不出现任何具体剧名／角色名／场景名。
import fs from 'node:fs';
import path from 'node:path';
// 外观词典单一来源：novel-storyboard 的 align 子命令与该脚本共用同一套词表与判定口径
import { GROUPS, altHint, hasWord, propForGroup, scanGroups } from '../novel-storyboard/scripts/refs-lexicon.mjs';

const root = process.argv[2];
if (!root) { console.error('用法: node scripts/cross-check.mjs <项目根> [--only 06] [--quiet]'); process.exit(2); }
const quiet = process.argv.includes('--quiet');

/*
 * --only 是 make-reports 传下来的：只出某一环节报告时，没必要为分镜去卡跨文件校验。
 * 给的清单里没有 06 就跳过整段分镜校验，否则只跑 01 也会因为分镜没生成而红。
 */
const onlyIdx = process.argv.indexOf('--only');
const only = onlyIdx > 0 && process.argv[onlyIdx + 1]
  ? String(process.argv[onlyIdx + 1]).split(',').map((s) => s.trim()).filter(Boolean)
  : null;
const needStoryboard = !only || only.includes('06');

const DIRS = {
  cast:       ['02-characters', 'characters'],
  art:        ['03-art', 'art'],
  script:     ['04-script', 'script'],
  storyboard: ['06-storyboard', 'storyboard'],
};
const SUFFIX = { cast: '-cast.json', art: '-art.json', script: '-script.json', storyboard: '-storyboard.json' };

function findJson(kind) {
  for (const d of DIRS[kind]) {
    const dir = path.join(root, d);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (f.endsWith(SUFFIX[kind])) return path.join(dir, f);
    }
  }
  return null;
}

const errors = [];
const warns = [];
const err = (where, msg) => errors.push({ where, msg });
const warn = (where, msg) => warns.push({ where, msg });

const kinds = needStoryboard ? Object.keys(DIRS) : ['cast', 'art', 'script'];
const files = Object.fromEntries(kinds.map((k) => [k, findJson(k)]));
for (const [k, p] of Object.entries(files)) {
  if (!p) err(k, `未找到 ${SUFFIX[k]}，无法做跨文件校验`);
}
if (!files.cast || !files.art || !files.script || (needStoryboard && !files.storyboard)) finish();

const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const cast = read(files.cast);
const art = read(files.art);
const script = read(files.script);
const sb = needStoryboard ? read(files.storyboard) : null;

// ---------- 编号映射 ----------
const pad = (n) => String(n).padStart(2, '0');
const castMap = new Map();
(cast.characters || []).forEach((c, i) => {
  const code = c.code || `C${pad(i + 1)}`;
  if (castMap.has(code)) err('cast', `角色编号 ${code} 重复`);
  castMap.set(code, { name: c.name, prompt: (c.image && c.image.prompt) || '' });
});
const missingCode = (cast.characters || []).filter((c) => !c.code).length;
if (!quiet) {
  console.log(`--- cast 编号映射（${missingCode ? '按数组顺序推导，请确认顺序正确' : '取自 cast.json 的 code 字段'}）---`);
  for (const [k, v] of castMap) console.log(`  ${k} → ${v.name}${v.prompt ? '' : '  ⚠️ 无 image.prompt'}`);
  if (missingCode) {
    console.log(`  ⚠️ ${missingCode} 个角色没有 code 字段，编号靠数组顺序推导——上游补 code 才算稳`);
  }
}

const sceneMap = new Map((art.scenes || []).map((s) => [s.id, s.name]));
const propMap = new Map((art.props || []).map((p) => [p.id, { name: p.name, prompt: (p.image && p.image.prompt) || '' }]));
const propNames = [...propMap.values()].map((p) => p.name).filter(Boolean);

// ---------- 剧本场次 ----------
const sceneOf = new Map(); // `${ep}-${idx}` → sceneId
for (const e of script.episodes || []) {
  (e.scenes || []).forEach((s, i) => sceneOf.set(`${e.ep}-${i + 1}`, s.sceneId));
}

// ---------- 剧本角色编号 ----------
const VO_WHITELIST = new Set(['VO', 'OS', '旁白']);
const seenCodes = new Set();
for (const e of script.episodes || []) {
  for (const s of e.scenes || []) {
    (s.characters || []).forEach((c) => seenCodes.add(c));
    (s.flow || []).forEach((f) => { if (f && f.speaker) seenCodes.add(f.speaker); });
  }
}
for (const c of seenCodes) {
  if (VO_WHITELIST.has(c)) continue;
  if (!castMap.has(c)) err('script', `剧本引用了 ${c}，但 cast 中没有对应角色（需在上游补卡或改号）`);
}

/* ---------- 外观词典 ---------- */
// GROUPS / hasWord / reOf / scanGroups 全部来自 refs-lexicon.mjs，此处不再重定义，
// 保证 align 子命令与 cross-check 判定口径一致。

// ---------- 分镜逐镜校验 ----------
let cutCount = 0;
let segCount = 0;

for (const e of (sb && sb.episodes) || []) {
  for (const seg of e.segments || []) {
    segCount++;
    const where = seg.id || `EP${e.ep}-seg`;
    const sid = sceneOf.get(`${e.ep}-${seg.sceneIndex}`);
    if (!sid) {
      const n = ((script.episodes || []).find((x) => x.ep === e.ep) || {}).scenes || [];
      err(where, `sceneIndex=${seg.sceneIndex} 在剧本第${e.ep}集中不存在（共 ${n.length} 场）`);
    } else if (!sceneMap.has(sid)) {
      err(where, `剧本该场 sceneId=${sid}，但 art.scenes 中无此场景资产`);
    }

    const sceneRefs = [];
    (seg.cuts || []).forEach((c, i) => {
      cutCount++;
      const w = `${where} 第${i + 1}镜`;
      const ref = c.firstFrameRef || '';

      // 4/5/6/8. 三段式 + 名字逐字一致 + 场景同源
      const m = String(ref).match(/^([CSP]\d{2})_(.+)_(锚定图|场景资产)\.png$/);
      if (!m) {
        err(w, `firstFrameRef 格式不合规: "${ref}"（应为 <ID>_<名字>_<锚定图|场景资产>.png）`);
      } else {
        const [, id, name, kind] = m;
        if (id.startsWith('C')) {
          const ch = castMap.get(id);
          if (!ch) err(w, `firstFrameRef 指向 ${id}，cast 中无此角色`);
          else if (ch.name !== name) err(w, `角色名不符: "${name}" ≠ cast 中的 "${ch.name}"`);
          if (kind !== '锚定图') err(w, `角色 ${id} 的类型应为「锚定图」，实际「${kind}」`);
        } else if (id.startsWith('S')) {
          sceneRefs.push({ i: i + 1, id, name, kind });
          const real = sceneMap.get(id);
          if (!real) err(w, `firstFrameRef 指向场景 ${id}，art 中无此场景`);
          else if (real !== name) err(w, `场景名不符: "${name}" ≠ art 中的 "${real}"`);
          if (sid && id !== sid) err(w, `场景错位: 本段是第${seg.sceneIndex}场(${sid})，却引用了 ${id}`);
          if (kind !== '场景资产') err(w, `场景 id ${id} 的类型应为「场景资产」，实际「${kind}」`);
        } else if (kind !== '锚定图') {
          err(w, `道具 ${id} 不应出现在 firstFrameRef`);
        }
      }

      // 10. 道具编号
      (c.props || []).forEach((pid) => {
        if (!propMap.has(pid)) err(w, `props 声明了 ${pid}，art.props 中无此道具`);
      });

      // 9/11. 外观词与道具名（可用词表只认本镜声明的角色与道具，与 align 同口径）
      const allow = [
        ...(c.characters || []).map((code) => {
          const ch = castMap.get(code) || {};
          return `${ch.prompt || ''} ${ch.appearance || ''} ${ch.identity || ''}`;
        }),
        ...(c.props || []).map((pid) => {
          const p = propMap.get(pid) || {};
          return `${p.name || ''} ${p.prompt || ''}`;
        }),
      ].join(' ');
      const frameText = `${c.frame || ''} ${c.shot || ''}`;
      for (const h of scanGroups(frameText, allow)) {
        const prop = propForGroup(h.group, art);
        if (prop) {
          warn(w, `道具未声明：画面提到「${h.hit}」，但 props 里没写 ${prop}`);
          continue;
        }
        const hint = altHint(h.group, h.hit);
        warn(w, `外观越界「${h.hit}」（frame）：本镜可用词表里没有它${hint ? `，上游同义词：${hint}` : ''}`);
      }
      const undeclared = propNames.filter((n) => n && frameText.includes(n)
        && !(c.props || []).some((pid) => (propMap.get(pid) || {}).name === n));
      if (undeclared.length) warn(w, `frame 提到道具「${undeclared.join('、')}」但 props 未声明`);
    });

    // 9b. 段级 H3 提示词一镜写多人，可用词表取全段并集（与 align 同口径）
    const segAllow = (seg.cuts || []).map((c) => [
      ...(c.characters || []).map((code) => (castMap.get(code) || {}).prompt || ''),
      ...(c.props || []).map((pid) => (propMap.get(pid) || {}).prompt || ''),
    ].join(' ')).join('\n');
    for (const h of scanGroups(seg.h3Prompt || '', segAllow)) {
      const prop = propForGroup(h.group, art);
      warn(seg.id || `E${String(ep.ep).padStart(2, '0')}-${seg.sceneIndex}`, prop
        ? `道具未声明：H3 提示词提到「${h.hit}」，但段内没有分镜挂 ${prop}`
        : `外观越界「${h.hit}」（h3Prompt）：全段可用词表里没有它`);
    }

    // 7. 每段至少一镜场景锚
    if (sid && sceneMap.has(sid) && sceneRefs.length === 0) {
      err(where, `本段（第${seg.sceneIndex}场 ${sid}）没有任何镜头挂本场场景资产`);
    }
  }
}

finish();

function finish() {
  const line = (t) => console.log(t);
  if (errors.length) {
    line(`\n✗ ${errors.length} 个错误`);
    for (const x of errors) line(`  [${x.where}] ${x.msg}`);
  }
  if (warns.length) {
    line(`\n⚠ ${warns.length} 个警告`);
    for (const x of warns) line(`  [${x.where}] ${x.msg}`);
  }
  if (!needStoryboard) {
    line('\n· --only 未包含 06，跳过分镜相关的跨文件校验');
  } else if (!errors.length && !warns.length) {
    line(`\n✓ 跨文件引用一致性全部通过（${segCount} 段 / ${cutCount} 镜）`);
  } else if (!errors.length) {
    line(`\n✓ 无阻断错误，${warns.length} 个警告待人工确认`);
  }
  process.exit(errors.length ? 1 : 0);
}
