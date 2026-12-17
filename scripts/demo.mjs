#!/usr/bin/env node
// demo.mjs — 一条命令跑通六个 skill 的完整链路，产出六份报告。
//
//   node scripts/demo.mjs [--out <目录>] [--keep]
//
// 做的事（全确定性、不联网、不需要 API Key）：
//   1. 把各 skill 的 examples/渡口-*.json 组装成一个标准六阶段项目目录
//   2. novel-storyboard board-draft 从剧本排出分镜草稿
//   3. validate 校验草稿
//   4. make-reports 生成六份自包含 HTML 报告
//   5. report-gate 复核六份报告是否达标
//   6. cross-check 跨文件引用一致性
//
// 任何一步 rc≠0 都以非零退出，方便直接挂 CI。默认输出目录 demo/渡口（已 .gitignore）。

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

const argv = process.argv.slice(2);
const argOf = (k, d) => {
  const i = argv.indexOf(k);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
};
const OUT = path.resolve(ROOT, argOf('--out', path.join('demo', '渡口')));
const KEEP = argv.includes('--keep');
const TITLE = '渡口';

const STAGES = [
  ['novel-outline', '01-outline'],
  ['novel-characters', '02-characters'],
  ['novel-art', '03-art'],
  ['novel-script', '04-script'],
  ['novel-staging', '05-staging'],
];

function run(label, args) {
  const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' });
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
  const ok = r.status === 0;
  console.log(`${ok ? '✓' : '✗'} ${label}${ok ? '' : `（rc=${r.status}）`}`);
  if (!ok || process.env.DEMO_VERBOSE) {
    for (const line of out.split('\n').slice(0, 40)) if (line.trim()) console.log(`    ${line}`);
  } else {
    const first = out.split('\n').find((l) => l.trim().startsWith('✓'));
    if (first) console.log(`    ${first.trim()}`);
  }
  return { ok, out };
}

// ---------- 1. 组装项目 ----------
if (fs.existsSync(OUT) && !KEEP) fs.rmSync(OUT, { recursive: true, force: true });
for (const [skill, stage] of STAGES) {
  const src = path.join(ROOT, skill, 'examples', `${TITLE}-${stage.split('-')[1] === 'characters' ? 'cast' : stage.split('-')[1]}.json`);
  const dst = path.join(OUT, stage, path.basename(src));
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}
const artSrc = path.join(ROOT, 'novel-art', 'examples', `${TITLE}-art.json`);
fs.copyFileSync(artSrc, path.join(OUT, '03-art', `${TITLE}-art.json`));

// 六步问答fixture：demo 演示的是「问过且答完」的项目，不是跳过提问的项目
for (const [skill, stage] of STAGES.concat([['novel-storyboard', '06-storyboard']])) {
  const id = stage.slice(0, 2);
  const src = path.join(ROOT, 'qa', 'fixtures', TITLE, `${id}-qa.json`);
  if (!fs.existsSync(src)) { console.error(`✗ 缺问答 fixture：${src}（demo 不允许在没答完的情况下跑）`); process.exit(4); }
  fs.mkdirSync(path.join(OUT, stage), { recursive: true });
  fs.copyFileSync(src, path.join(OUT, stage, `${id}-qa.json`));
}
// 答复落库：把 fixture 里的答案按 target 写进产物并盖 qaHash（.qaHash 是 gate 的比对依据）
const QA = path.join(ROOT, 'scripts', 'qa.mjs');
const ART = {
  '01': ['01-outline', `${TITLE}-outline.json`],
  '02': ['02-characters', `${TITLE}-cast.json`],
  '03': ['03-art', `${TITLE}-art.json`],
  '04': ['04-script', `${TITLE}-script.json`],
  '05': ['05-staging', `${TITLE}-staging.json`],
  '06': ['06-storyboard', `${TITLE}-storyboard.json`],
};
const stamp = (id) => {
  const [dir, file] = ART[id];
  const art = path.join(OUT, dir, file);
  if (!fs.existsSync(art)) return;
  const r = spawnSync(process.execPath, [QA, 'apply', path.join(OUT, dir, `${id}-qa.json`), art], { encoding: 'utf8' });
  if (r.status !== 0) { console.error(r.stderr || r.stdout); process.exit(r.status || 4); }
};
for (const id of ['01', '02', '03', '04', '05']) stamp(id);
console.log(`✓ 项目目录 ${path.relative(ROOT, OUT)}（六阶段 examples + 六份问答记录已就位，答复已落库）`);

const script = path.join(OUT, '04-script', `${TITLE}-script.json`);
const outline = path.join(OUT, '01-outline', `${TITLE}-outline.json`);
const cast = path.join(OUT, '02-characters', `${TITLE}-cast.json`);
const art = path.join(OUT, '03-art', `${TITLE}-art.json`);
const board = path.join(OUT, '06-storyboard', `${TITLE}-storyboard.json`);

// ---------- 2. 草稿 ----------
const draft = run('board-draft 从剧本排出分镜草稿', [
  path.join(ROOT, 'novel-storyboard', 'scripts', 'board-draft.mjs'),
  '--project', OUT, '--out', board, '--no-backup',
]);
if (!draft.ok) process.exit(1);
stamp('06');

// ---------- 3. 校验 ----------
const steps = [
  ['validate 校验分镜', [path.join(ROOT, 'novel-storyboard', 'scripts', 'novel-storyboard.mjs'), 'validate', board,
    '--script', script, '--outline', outline, '--cast', cast, '--art', art]],
  ['make-reports 生成六份报告', [path.join(ROOT, 'scripts', 'make-reports.mjs'), OUT]],
  ['report-gate 复核报告达标', [path.join(ROOT, 'scripts', 'report-gate.mjs'), OUT]],
  ['cross-check 跨文件引用一致性', [path.join(ROOT, 'scripts', 'cross-check.mjs'), OUT]],
];
let failed = 0;
for (const [label, args] of steps) if (!run(label, args).ok) failed += 1;

const reports = STAGES.concat([['novel-storyboard', '06-storyboard']]).map(([skill, stage]) => {
  const files = fs.existsSync(path.join(OUT, stage))
    ? fs.readdirSync(path.join(OUT, stage)).filter((f) => f.endsWith('-report.html')) : [];
  return { stage, files };
});
console.log('\n报告：');
for (const r of reports) console.log(`  ${r.stage}: ${r.files.length ? r.files.join(', ') : '——'}`);
console.log(`\n输出目录：${OUT}`);
process.exit(failed ? 1 : 0);
