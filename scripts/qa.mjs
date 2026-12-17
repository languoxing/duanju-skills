#!/usr/bin/env node
// qa.mjs — 每一步开工前的“问答闸”：把「先问用户」从叮嘱变成会 exit 4 的命令。
//
//   node scripts/qa.mjs ask <step> [--source 剧名] [--out <file>]
//        整屏列出该步全部问题（勾选式），写出 answer 全为 null 的模板
//   node scripts/qa.mjs check <file>
//        每条必答项都必须有答案；缺一条就 exit 4，并点名缺哪条
//   node scripts/qa.mjs apply <file> <artifact.json>
//        把答复按 target 写进产物（如 params.episodes），并写入 answersHash
//   node scripts/qa.mjs gate <项目根> [--steps 01,02,...]
//        交付前总闸：任一必答步缺 qa 文件或有未答项 → exit 4
//   node scripts/qa.mjs summary <file>
//        打印可直接贴进报告的「本步确认」区块
//
// 退出码：0 通过 / 2 用法错 / 4 未收齐答复（缺文件、缺项、类型不符）
// 零依赖，node >= 18。

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const QDIR = path.join(REPO, 'qa', 'questions');

const STEPS = {
  '01': { skill: 'novel-outline',     dir: '01-outline',     art: '-outline.json',    label: '大纲' },
  '02': { skill: 'novel-characters',  dir: '02-characters',  art: '-cast.json',       label: '人物' },
  '02b':{ skill: 'character-refs',    dir: '02-characters',  art: '-refs.json',       label: '角色锚定图' },
  '03': { skill: 'novel-art',         dir: '03-art',         art: '-art.json',        label: '美术' },
  '04': { skill: 'novel-script',      dir: '04-script',      art: '-script.json',     label: '剧本' },
  '05': { skill: 'novel-staging',     dir: '05-staging',     art: 'staging.json',     label: '站位' },
  '06': { skill: 'novel-storyboard',  dir: '06-storyboard',  art: '-storyboard.json', label: '分镜' },
};
const qaName = (id) => `${id}-qa.json`;

const die = (code, msg) => { console.error(msg); process.exit(code); };
const argv = process.argv.slice(2);
const cmd = argv[0];
const flagOf = (k, d = null) => { const i = argv.indexOf(k); return i > 0 && argv[i + 1] ? argv[i + 1] : d; };
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const sha = (o) => crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex').slice(0, 16);

function loadQuestions(step) {
  const p = path.join(QDIR, `${step}.json`);
  if (!fs.existsSync(p)) die(2, `没有这一步的问题清单：${p}\n先建 qa/questions/${step}.json（见 qa/README.md）`);
  return readJson(p);
}

function template(step, source) {
  const q = loadQuestions(step);
  return {
    step, skill: q.skill, source: source ?? q.source ?? '',
    createdAt: new Date().toISOString(),
    questions: q.questions.map((x) => ({ ...x, answer: null, answerAt: null })),
    answersHash: null,
  };
}

/* ---------- ask：整屏列出，勾选式 ---------- */
function cmdAsk() {
  const step = argv[1];
  if (!STEPS[step]) die(2, `用法：qa.mjs ask <step>   可选 ${Object.keys(STEPS).join(' / ')}`);
  const t = template(step, flagOf('--source'));
  const out = path.resolve(flagOf('--out', qaName(step)));
  if (fs.existsSync(out)) die(2, `✗ ${out} 已存在。改一份就编辑它；重开一份先挪走旧文件（避免旧答复冒充新答复）`);
  fs.writeFileSync(out, JSON.stringify(t, null, 2) + '\n');

  const L = [];
  L.push(`⛔ 第 ${step} 步（${STEPS[step].label}）开工前必须把下面 ${t.questions.length} 条逐条答完，一条不答不许进下一步。`);
  L.push('');
  t.questions.forEach((q, i) => {
    const star = q.required ? '**必答**' : '可空但必须显式回答';
    L.push(`**Q${i + 1}｜${q.ask}**（${star}）`);
    if (q.options) q.options.forEach((o, k) => L.push(`  - [ ] ${String.fromCharCode(65 + k)}. ${o}`));
    else L.push('  - [ ] ______________________');
    if (q.hint) L.push(`  > ${q.hint}`);
    L.push('');
  });
  L.push(`答完写回：${out}`);
  L.push(`校验：node scripts/qa.mjs check ${out}   （缺项 exit 4）`);
  console.log(L.join('\n'));
}

/* ---------- check：一条不许少 ---------- */
function problemsOf(qa) {
  const bad = [];
  const seen = new Set();
  for (const q of qa.questions ?? []) {
    if (seen.has(q.id)) bad.push(`问题 id 重复：${q.id}`);
    seen.add(q.id);
    // 所有问题都必须有一条明确答复：「可空」＝可以答「无」，不等于可以不答。
    const answered = q.answer !== null && q.answer !== undefined;
    if (!answered) { bad.push(`未答：${q.id}（${q.ask}）`); continue; }
    if (q.required && ((typeof q.answer === 'string' && !q.answer.trim())
      || (Array.isArray(q.answer) && q.answer.length === 0))) {
      bad.push(`${q.id} 是必答项，答复不能为空（${q.ask}）`);
      continue;
    }
    if (q.type === 'number') {
      if (typeof q.answer !== 'number' || Number.isNaN(q.answer)) bad.push(`${q.id} 必须是数字，实际 ${JSON.stringify(q.answer)}`);
      else if (q.min != null && q.answer < q.min) bad.push(`${q.id} 不能小于 ${q.min}`);
      else if (q.max != null && q.answer > q.max) bad.push(`${q.id} 不能大于 ${q.max}`);
    }
    if (q.type === 'enum' && q.options && !q.options.includes(q.answer)) {
      bad.push(`${q.id} 只能是 ${q.options.join(' / ')}，实际 ${JSON.stringify(q.answer)}`);
    }
    if (q.type === 'multiselect' && !Array.isArray(q.answer)) bad.push(`${q.id} 必须是数组`);
  }
  return bad;
}

function cmdCheck() {
  const file = argv[1];
  if (!file) die(2, '用法：qa.mjs check <file>');
  if (!fs.existsSync(file)) die(4, `✗ 没有 ${file}——这一步还没收参数，不许开工`);
  const qa = readJson(file);
  const bad = problemsOf(qa);
  if (bad.length) {
    console.error(`✗ ${bad.length} 处未收齐（exit 4）：\n`);
    for (const b of bad) console.error('  ' + b);
    process.exit(4);
  }
  qa.answersHash = sha(qa.questions.map((q) => [q.id, q.answer]));
  qa.checkedAt = new Date().toISOString();
  fs.writeFileSync(file, JSON.stringify(qa, null, 2) + '\n');
  const n = qa.questions.filter((q) => q.answer !== null && q.answer !== undefined).length;
  console.log(`✓ ${n}/${qa.questions.length} 条已答（answersHash=${qa.answersHash}）`);
}

/* ---------- apply：答复落成数据 ---------- */
function setPath(obj, dotted, val) {
  const ks = dotted.split('.');
  let o = obj;
  for (const k of ks.slice(0, -1)) { if (typeof o[k] !== 'object' || o[k] === null) o[k] = {}; o = o[k]; }
  o[ks.at(-1)] = val;
}

function cmdApply() {
  const [file, art] = argv.slice(1);
  if (!file || !art) die(2, '用法：qa.mjs apply <qa.json> <artifact.json>');
  const qa = readJson(file);
  const bad = problemsOf(qa);
  if (bad.length) die(4, `✗ 未收齐，拒绝写入产物：\n  ${bad.join('\n  ')}`);
  const doc = readJson(art);
  doc.params = doc.params ?? {};
  const applied = [];
  for (const q of qa.questions) {
    if (!q.target || q.answer === null) continue;
    // 「无」不是值：多选项答「无」落成空数组，别把字符串塞进数组里
    let val = q.answer;
    if (q.type === 'multiselect' && Array.isArray(val) && val.length === 1 && String(val[0]).trim() === '无') val = [];
    setPath(doc, q.target, val);
    applied.push(`${q.target} = ${JSON.stringify(val)}`);
    // 单集分钟数是派生源：阈值秒数跟着一起写，避免两处手抄不一致
    if (q.id === 'minutesPerEpisode') {
      setPath(doc, 'params.thresholds.maxEpisodeSeconds', Math.round(q.answer * 60));
      applied.push(`params.thresholds.maxEpisodeSeconds = ${Math.round(q.answer * 60)}`);
    }
  }
  const hash = sha(qa.questions.map((q) => [q.id, q.answer]));
  doc.qaHash = hash;
  if (applied.length) { doc.params = doc.params ?? {}; doc.params.qaHash = hash; }
  fs.writeFileSync(art, JSON.stringify(doc, null, 2) + '\n');
  console.log(`✓ 写入 ${applied.length} 项：` + (applied.join('；') || '（本题无落库字段）'));
  console.log(`  qaHash = ${hash}`);
}

/* ---------- gate：交付前总闸 ---------- */
function findQa(root, step) {
  const d = path.join(root, STEPS[step].dir);
  for (const cand of [path.join(d, qaName(step)), path.join(d, 'qa.json')]) if (fs.existsSync(cand)) return cand;
  return null;
}

function cmdGate() {
  const from = flagOf('--from');
  const root = from ? findProjectRoot(from) : argv[1];
  if (!root || String(root).startsWith('--')) die(2, '用法：qa.mjs gate <项目根> [--steps 01,02]  或  gate --from <某步产物>');
  const steps = (flagOf('--steps') ?? '01,02,03,04,05,06').split(',').map((s) => s.trim()).filter(Boolean);
  const bad = gateErrors(root, steps);
  if (bad.length) {
    console.error(`✗ ${bad.length} 步的问答没收齐，不许往下走（exit 4）：\n`);
    for (const b of bad) console.error('  ' + b);
    console.error('\n补齐：node scripts/qa.mjs ask <step>，答完 node scripts/qa.mjs check <file>');
    process.exit(4);
  }
  console.log(`✓ ${steps.length} 步问答齐备（${steps.join(' / ')}）`);
}

/* ---------- summary：报告里的「本步确认」 ---------- */
function cmdSummary() {
  const file = argv[1];
  if (!file) die(2, '用法：qa.mjs summary <file>');
  const qa = readJson(file);
  const rows = (qa.questions ?? []).map((q) => `| ${q.ask} | ${Array.isArray(q.answer) ? q.answer.join('、') : (q.answer ?? '（未答）')} |`);
  console.log(['| 开工前确认 | 你的答复 |', '| --- | --- |', ...rows].join('\n'));
}

const CMDS = { ask: cmdAsk, check: cmdCheck, apply: cmdApply, gate: cmdGate, summary: cmdSummary };

export function findProjectRoot(fromFile) {
  let d = path.dirname(path.resolve(fromFile));
  for (let i = 0; i < 6; i++) {
    if (Object.values(STEPS).some((s) => fs.existsSync(path.join(d, s.dir)))) return d;
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  return path.dirname(path.resolve(fromFile));
}

/** 给各 skill 的开工命令用：不过闸就 exit 4（不是返回 false 让人忘判） */
export function gateOrExit(root, steps) {
  const errs = gateErrors(root, steps);
  if (errs.length) {
    console.error(`✗ ${errs.length} 步的问答没收齐，不许往下走（exit 4）：\n`);
    for (const e of errs) console.error('  ' + e);
    console.error('\n补齐：node scripts/qa.mjs ask <step>，答完 node scripts/qa.mjs check <file>');
    process.exit(4);
  }
  console.log(`✓ ${steps.length} 步问答齐备（${steps.join(' / ')}）`);
}

const ART_SUFFIX = { '01': '-outline.json', '02': '-cast.json', '03': '-art.json', '04': '-script.json', '05': 'staging.json', '06': '-storyboard.json' };

function findArtifact(root, step) {
  const dir = path.join(root, STEPS[step].dir);
  if (!fs.existsSync(dir)) return null;
  const hit = fs.readdirSync(dir).filter((f) => f.endsWith(ART_SUFFIX[step])).sort();
  return hit.length ? path.join(dir, hit.at(-1)) : null;
}

export function gateErrors(root, steps) {
  const bad = [];
  for (const s of steps) {
    if (!STEPS[s]) { bad.push(`未知步骤 ${s}`); continue; }
    const f = findQa(root, s);
    if (!f) { bad.push(`${s} ${STEPS[s].label}：缺 ${STEPS[s].dir}/${qaName(s)}`); continue; }
    const qa = readJson(f);
    const ps = problemsOf(qa);
    if (ps.length) { bad.push(`${s} ${STEPS[s].label}：${ps.length} 条未收齐（${ps[0]}${ps.length > 1 ? ' …' : ''}）`); continue; }
    // 产物已经在了，就必须是按这答复生成的——否则「答 60 集、写 6 集」这种会一路混过去
    const art = findArtifact(root, s);
    if (!art) continue;
    const want = sha(qa.questions.map((q) => [q.id, q.answer]));
    const got = readJson(art).qaHash;
    if (!got) bad.push(`${s} ${STEPS[s].label}：产物没盖 qaHash——不是按答复生成的，先跑 qa.mjs apply`);
    else if (got !== want) bad.push(`${s} ${STEPS[s].label}：产物 qaHash（${got}）与答复（${want}）不一致——答复改过，产物没重做`);
  }
  return bad;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  if (!CMDS[cmd]) die(2, '用法：qa.mjs <ask|check|apply|gate|summary> …');
  CMDS[cmd]();
}
