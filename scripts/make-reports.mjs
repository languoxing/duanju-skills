#!/usr/bin/env node
// 一键产出 6 份报告：execFile 直调 render，不经过 shell 重定向，
// 规避 Windows PowerShell 中文路径传参 ENOENT（实测必踩）
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = process.argv[2];
const onlyIdx = process.argv.indexOf('--only');
const only = onlyIdx > -1 ? String(process.argv[onlyIdx + 1]).split(',') : null;
if (!root) { console.error('用法：node scripts/make-reports.mjs <项目根> [--only 01,03]'); process.exit(2); }

const STAGES = [
  { id: '01', skill: 'novel-outline',    script: 'novel-outline.mjs',    dirs: ['01-outline', 'outline'],       suffix: '-outline.json',    report: 'outline-report.html',    args: () => ['--html'] },
  { id: '02', skill: 'novel-characters', script: 'novel-characters.mjs', dirs: ['02-characters', 'characters'], suffix: '-cast.json',       report: 'characters-report.html', args: () => ['--html'] },
  { id: '03', skill: 'novel-art',        script: 'novel-art.mjs',        dirs: ['03-art', 'art'],               suffix: '-art.json',        report: 'art-report.html',        args: () => ['--html'] },
  { id: '04', skill: 'novel-script',     script: 'novel-script.mjs',     dirs: ['04-script', 'script'],         suffix: '-script.json',     report: 'script-report.html',     args: (f) => pairs(['--outline', f['01']], ['--art', f['03']], ['--cast', f['02']], '--html') },
  { id: '05', skill: 'novel-staging',    script: 'novel-staging.mjs',    dirs: ['05-staging', 'staging'],       suffix: 'staging.json',     report: 'staging-report.html',    args: () => ['--html'] },
  { id: '06', skill: 'novel-storyboard', script: 'novel-storyboard.mjs', dirs: ['06-storyboard', 'storyboard'], suffix: '-storyboard.json', report: 'storyboard-report.html', args: (f) => pairs(['--script', f['04']], ['--outline', f['01']], ['--art', f['03']], ['--cast', f['02']], '--html') },
];

// 拼参数：flag 带值时跳过缺值的，裸开关直接带上
function pairs(...items) {
  const out = [];
  for (const it of items) {
    if (typeof it === 'string') { out.push(it); continue; }
    const [k, v] = it;
    if (v) out.push(k, v);
  }
  return out;
}

const findJson = (s) => {
  for (const d of s.dirs) {
    const abs = path.join(root, d);
    if (!fs.existsSync(abs)) continue;
    const hit = fs.readdirSync(abs).filter(f => f.endsWith(s.suffix)).sort();
    if (hit.length) return path.join(abs, hit.at(-1));
  }
  const flat = fs.readdirSync(root).filter(f => f.endsWith(s.suffix)).sort();
  return flat.length ? path.join(root, flat.at(-1)) : null;
};

const found = {};
for (const s of STAGES) found[s.id] = findJson(s);

/* 交付闸：六步问答没收齐，报告一份都不生成（exit 4）。
   放在渲染之前——报告是给人签字的，没问过就不该有签字页。 */
{
  const { spawnSync } = await import('node:child_process');
  const g = spawnSync(process.execPath, [path.join(REPO, 'scripts', 'qa.mjs'), 'gate', root], { encoding: 'utf8' });
  process.stdout.write(g.stdout || '');
  process.stderr.write(g.stderr || '');
  if (g.status !== 0) process.exit(4);
}

let bad = 0;
for (const s of STAGES) {
  if (only && !only.includes(s.id)) continue;
  const json = found[s.id];
  if (!json) { console.log(`✗ ${s.id} 找不到 ${s.suffix}`); bad++; continue; }
  const args = ['render', json, ...s.args(found).filter(a => a && a !== 'undefined')];
  const script = path.join(REPO, s.skill, 'scripts', s.script);
  try {
    const out = execFileSync(process.execPath, [script, ...args], { maxBuffer: 1 << 28 });
    const dest = path.join(path.dirname(json), s.report);
    fs.writeFileSync(dest, out);
    console.log(`✓ ${s.id} ${path.relative(root, dest).replace(/\\/g, '/')}  ${out.length}B`);
  } catch (e) {
    console.log(`✗ ${s.id} 渲染失败：${String(e.stderr || e.message).split('\n')[0]}`);
    bad++;
  }
}

if (!only) {
  console.log('\n--- 闸门 ---');
  // 报告先全部落盘，再过闸门：报告是给人看的，跨文件引用没对齐不该让人连报告都拿不到。
  // 但闸门顺序是「先报告齐 → 再跨文件一致性」，后者不过时退出码非 0，交付流程必须停。
  try {
    execFileSync(process.execPath, [path.join(REPO, 'scripts', 'report-gate.mjs'), root], { stdio: 'inherit' });
  } catch {
    bad++;
  }
  console.log('\n--- 跨文件引用一致性 ---');
  try {
    execFileSync(process.execPath, [path.join(REPO, 'scripts', 'cross-check.mjs'), root], { stdio: 'inherit' });
  } catch {
    bad++;
  }
}
process.exit(bad ? 1 : 0);
