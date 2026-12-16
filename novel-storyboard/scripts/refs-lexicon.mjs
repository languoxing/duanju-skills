// refs-lexicon.mjs — 分镜跨环节引用用到的「外观词词典」与扫描器。
// 单一来源：novel-storyboard 的 align 子命令与仓库根 scripts/cross-check.mjs 都从这里取，
// 免得两套词表各改各的、判定口径漂移。零依赖，只用标准库。

/*
 * 每组是「同一件事的多种说法」。命中任一变体即算命中该组；只要组里有一个变体
 * 出现在本镜可用词表（角色 image.prompt / 道具 image.prompt / 道具名）里，就判为通过。
 * 这样「长大衣」不会因为提示词只写了「军呢大衣」而被误报，
 * 「货担」也不会因为提示词只写了「扁担」「货箱」而被误报。
 */
export const GROUPS = [
  ['旗袍', 'qipao', 'cheongsam'],
  ['长衫', '长袍', '道袍', '僧袍', 'robe', 'gown'],
  ['马褂', '坎肩', '短褐', '布衣', 'tunic'],
  ['学生装', '校服', 'uniform', 'school uniform'],
  ['中山装', '西装', '洋装', '西服', 'suit'],
  ['连衣裙', '及膝裙', '百褶裙', '裙', 'skirt'],
  ['棉袄', '夹袄', '棉衣', 'padded jacket'],
  ['长大衣', '军呢大衣', '大衣', '风衣', '外套', 'overcoat', 'trench coat', 'jacket', 'coat'],
  ['披风', '斗篷', '大氅', 'cape', 'cloak', 'mantle'],
  ['蓑衣', 'rain cape'],
  ['斗笠', '草帽', '礼帽', '瓜皮帽', '帽子', 'straw hat', 'conical hat'],
  ['盔甲', 'armour', 'armor'],
  ['军装', '制服', '工装', '短打'],
  ['衬衫', '衬衣', 'shirt'],
  ['围裙', 'apron'],
  ['头巾', '面纱', 'turban', 'veil', 'hood'],
  ['发簪', '簪子', 'hairpin'],
  ['发带', '头绳', '发绳'],
  ['长辫', '辫子', 'braid', 'queue'],
  ['秃顶', '秃头', 'bald'],
  ['光头', 'shaved head'],
  ['刘海', 'bangs', 'fringe'],
  ['旱烟', '烟袋', '烟锅', '烟杆', 'pipe'],
  ['折扇', '扇子', 'fan'],
  ['油纸伞', '雨伞', '伞', 'umbrella'],
  ['竹篙', '篙', 'boat pole'],
  ['扁担', '货担', '货箱', '挑担', 'carrying pole', 'pole'],
  ['挎包', '包袱', '背包', 'shoulder bag', 'bundle'],
  ['皮箱', '手提箱', '箱', 'suitcase'],
  ['手杖', '拐杖', 'cane'],
  ['腰刀', '佩剑', '匕首', 'sword', 'dagger'],
  ['和服', 'kimono'],
  ['短寸', '寸头', 'buzz cut'],
  ['胡茬', '胡须', 'stubble', 'beard'],
].map((g) => g.slice().sort((a, b) => b.length - a.length));

const isAscii = (w) => /^[\x00-\x7F]+$/.test(w);
const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// 英文必须用词边界：否则 cape 会命中 landscape / soundscape
export const reOf = (w) => new RegExp(isAscii(w) ? `\\b${esc(w)}\\b` : esc(w), isAscii(w) ? 'gi' : 'g');

export function hasWord(text, w) {
  return reOf(w).test(String(text ?? ''));
}

/*
 * 扫描一段文本，返回 [{ group, hit }]：同一组只报一次。
 * 最长匹配优先，命中后从待扫串里剔除，避免「大衣」与「长大衣」重复报。
 * allowText 是本镜可用词表；组内任一变体在其中即放行。
 */
export function scanGroups(text, allowText) {
  let rest = String(text ?? '');
  const out = [];
  const done = new Set();
  const variants = [];
  GROUPS.forEach((g, gi) => g.forEach((w) => variants.push({ w, gi })));
  variants.sort((a, b) => b.w.length - a.w.length);
  for (const { w, gi } of variants) {
    if (done.has(gi) || !rest) continue;
    const re = reOf(w);
    const m = rest.match(re);
    if (!m) continue;
    rest = rest.replace(re, ' ');
    const allowed = GROUPS[gi].some((v) => hasWord(allowText, v));
    if (!allowed) { done.add(gi); out.push({ group: GROUPS[gi], hit: m[0] }); }
  }
  return out;
}

/** 组内除命中词以外的同义词，用来在报错里给「可用词」提示。 */
export function altHint(group, hit) {
  return (group || []).filter((v) => v !== hit).slice(0, 3).join(' / ');
}

/*
 * 这个词组其实在讲某件道具吗？是的话返回那条道具的 id。
 * 用来把「道具没写进 cut.props」和「角色外观越界」分开报——前者改 props，
 * 后者改 cast 的 image.prompt，混在一起会让人找错地方。
 */
export function propForGroup(group, art) {
  for (const p of art?.props || []) {
    const text = `${p.name || ''} ${p.image?.prompt || ''}`;
    if ((group || []).some((v) => hasWord(text, v))) return p.id;
  }
  return null;
}
