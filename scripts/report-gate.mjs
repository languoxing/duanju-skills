#!/usr/bin/env node
// 报告闸门：缺文件 / 太小 / 未闭合 / 缺必备区块 → exit 1
import fs from 'node:fs';
import path from 'node:path';

const SPEC = [
  { id: '01', dirs: ['01-outline', 'outline'], suffix: '-outline.json', report: 'outline-report.html',
    must: ['爽点节奏', '分集概览', '场景概览', '关键决策', '人物表', '质量门'] },
  { id: '02', dirs: ['02-characters', 'characters'], suffix: '-cast.json', report: 'characters-report.html',
    must: ['关系图谱', '原文依据', '形象', '配音'] },
  { id: '03', dirs: ['03-art', 'art'], suffix: '-art.json', report: 'art-report.html',
    must: ['场景设定卡', '道具', '质量门'] },
  { id: '04', dirs: ['04-script', 'script'], suffix: '-script.json', report: 'script-report.html',
    must: ['时长仪表', '分集剧本', '台词本', '质量门'] },
  { id: '05', dirs: ['05-staging', 'staging'], suffix: 'staging.json', report: 'staging-report.html',
    must: ['开场站位', '质量门'] },
  { id: '06', dirs: ['06-storyboard', 'storyboard'], suffix: '-storyboard.json', report: 'storyboard-report.html',
    must: ['分镜节奏带', '分集分镜表', '生成批次单', '质量门'] },
];

const argv = process.argv.slice(2);
const root = argv[0];
const onlyIdx = argv.indexOf('--only');
const only = onlyIdx > -1 ? String(argv[onlyIdx + 1]).split(',') : null;
if (!root) { console.error('用法：node scripts/report-gate.mjs <项目根> [--only 01,03]'); process.exit(2); }

const findReport = (s) => {
  for (const d of s.dirs) {
    const abs = path.join(root, d);
    if (!fs.existsSync(abs)) continue;
    const hit = fs.readdirSync(abs).find(f => f === s.report);
    if (hit) return path.join(abs, hit);
  }
  const flat = fs.readdirSync(root).find(f => f === s.report);
  return flat ? path.join(root, flat) : null;
};

let bad = 0;
for (const s of SPEC) {
  if (only && !only.includes(s.id)) continue;
  const p = findReport(s);
  const name = `${s.id} ${s.report}`;
  if (!p) { console.log(`✗ ${name}  缺失（${s.dirs[0]}/）`); bad++; continue; }
  const html = fs.readFileSync(p, 'utf8');
  const size = Buffer.byteLength(html);
  const problems = [];
  if (size < 5 * 1024) problems.push(`体积仅 ${size}B`);
  if (!html.includes('</html>')) problems.push('未闭合');
  const miss = s.must.filter(k => !html.includes(k));
  if (miss.length) problems.push(`缺区块：${miss.join('/')}`);
  if (problems.length) { console.log(`✗ ${name}  ${problems.join('；')}`); bad++; }
  else console.log(`✓ ${name}  ${size}B`);
}

console.log(bad ? `\n${bad} 份报告未达标：先跑 node scripts/make-reports.mjs <项目根>` : '\n6/6 报告全部达标');
process.exit(bad ? 1 : 0);
