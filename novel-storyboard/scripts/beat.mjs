/**
 * beat.mjs —— 段内四拍定位（起 / 承 / 转 / 收）
 *
 * 一个「段」就是一次生成调用，内部按四拍推进，锚点在 3.75 / 7.5 / 11.25 秒
 * （15 秒单元的四等分）。段长不一定是 15 秒，所以按段总时长等比四分：
 * 总时长 × 0.25 / 0.5 / 0.75，15 秒段正好落回这三个锚点，短段同比缩放。
 *
 * 全链只认这一处推导：
 *   board-draft 写 cut.beatSlot → novel-storyboard 校验 beatSlot → 报告读 beatSlot
 * 任何一段都不另存秒表，改规则即全链生效，不会出现两套口径互相漂。
 */
export const BEAT_SLOTS = ['open', 'carry', 'turn', 'close'];
export const BEAT_ZH = { open: '起拍', carry: '承拍', turn: '转拍', close: '收拍' };
/** 四等分比例：起|承 3.75、承|转 7.5、转|收 11.25（15 秒段） */
export const BEAT_RATIOS = [0.25, 0.5, 0.75];
/** 爆点只允许落在收拍，或转拍的末段 */
const BURST_END_SLOTS = new Set(['turn', 'close']);

const r2 = (x) => Math.round(x * 100) / 100;

/** 段内三个拍锚点（秒），随段总时长等比缩放 */
export function beatAnchors(total) {
  const t = Number(total) || 0;
  return BEAT_RATIOS.map((k) => r2(t * k));
}

/** 某一时刻落在哪一拍：起点压在锚点上算进入下一拍（3.75 秒 → 承拍） */
export function beatSlotAt(sec, total) {
  const [a, b, c] = beatAnchors(total);
  const x = Number(sec) || 0;
  if (x < a) return 'open';
  if (x < b) return 'carry';
  if (x < c) return 'turn';
  return 'close';
}

/**
 * 整段的拍位布局：逐镜给出起点／终点秒数与起止拍。
 * slot 是这一镜「起点」所在的拍（就是 cut.beatSlot 该写的值）；
 * endSlot 是这一镜「结尾」落到的拍，决定能不能挂爆点。
 */
export function beatLayout(cuts) {
  const list = Array.isArray(cuts) ? cuts : [];
  const total = r2(list.reduce((n, c) => n + (Number(c?.seconds) || 0), 0));
  let t = 0;
  return list.map((c, i) => {
    const start = r2(t);
    const sec = Number(c?.seconds) || 0;
    const end = r2(t + sec);
    t = end;
    return {
      index: i,
      total,
      start,
      end,
      slot: beatSlotAt(start, total),
      // 终点压线时算是上一拍：end - 0.001 让它停在原来那一拍里
      endSlot: beatSlotAt(Math.max(start, r2(end - 0.001)), total),
    };
  });
}

/** 该镜结尾是否允许挂爆点（收拍，或转拍末） */
export function burstAllowed(lay) {
  if (!lay) return true;
  return BURST_END_SLOTS.has(lay.endSlot);
}

/** 便捷：整段的 beatSlot 列表，与 cuts 一一对应 */
export function beatSlots(cuts) {
  return beatLayout(cuts).map((l) => l.slot);
}
