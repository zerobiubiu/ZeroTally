import { MAX_COUNTERPARTY_LENGTH, MAX_TRANSACTION_NOTE_LENGTH } from '../transactions';
import type { Category } from '../categories';
import type {
  ParsedStatementRow,
  StatementBatchRecord,
  StatementDraftRow,
  StatementSource,
} from './types';

export const STATEMENT_BATCHES_SETTING_KEY = 'statement_batches_v1';
export const MAX_STATEMENT_BATCHES = 100;

export const STATEMENT_SOURCE_LABELS: Record<StatementSource, string> = {
  wechat: '微信支付',
  alipay: '支付宝',
  bank: '银行流水',
};

function normalizeFingerprintText(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function serializeFingerprintKey(
  accountId: string,
  occurredOn: string,
  type: string,
  amountCents: number,
  counterparty: string,
  storedNote: string
): string {
  return JSON.stringify([
    accountId,
    occurredOn,
    type,
    amountCents,
    normalizeFingerprintText(counterparty),
    normalizeFingerprintText(storedNote),
  ]);
}

/**
 * 将消费对方与商品/备注合成为最终写入交易表的备注，限制 120 字并避免重复重复拼接对方名。
 */
export function buildStatementTransactionNote(counterparty: string, note: string): string {
  const cp = counterparty.trim().slice(0, MAX_COUNTERPARTY_LENGTH);
  const nt = note.trim();
  if (!cp) return nt.slice(0, MAX_TRANSACTION_NOTE_LENGTH);
  if (!nt) return cp.slice(0, MAX_TRANSACTION_NOTE_LENGTH);
  if (nt === cp || nt.startsWith(`${cp} `) || nt.startsWith(`${cp}·`)) {
    return nt.slice(0, MAX_TRANSACTION_NOTE_LENGTH);
  }
  return `${cp} · ${nt}`.slice(0, MAX_TRANSACTION_NOTE_LENGTH);
}

/** 解析行（note 为未拼接对方的原始备注）对应的最终交易指纹，用于与数据库/批次比对查重。 */
export function buildStatementRowFingerprint(params: {
  accountId: string;
  row: Pick<ParsedStatementRow, 'occurredOn' | 'type' | 'amountCents' | 'counterparty' | 'note'>;
}): string {
  const storedNote = buildStatementTransactionNote(params.row.counterparty, params.row.note);
  // 支出/收入流水的 counterparty 字段会被统一清空，对方名称仅体现在 note 中；
  // 指纹必须与落库字段完全一致，否则批次淘汰后无法与既有账本查重。
  return serializeFingerprintKey(
    params.accountId,
    params.row.occurredOn,
    params.row.type,
    params.row.amountCents,
    '',
    storedNote
  );
}

/** 已存储在数据库中的账目（直接按已有 counterparty/note 字段）计算匹配指纹。 */
export function fingerprintStoredTransaction(
  accountId: string,
  tx: {
    occurredOn: string;
    type: string;
    amountCents: number;
    counterparty: string;
    note: string;
  }
): string {
  return serializeFingerprintKey(
    accountId,
    tx.occurredOn,
    tx.type,
    tx.amountCents,
    tx.counterparty,
    tx.note
  );
}

/** 标记文件内重复或与已有账目匹配的疑似重复行（疑似重复默认不勾选，但允许用户手动改选）。 */
export function markStatementDuplicates(params: {
  rows: readonly ParsedStatementRow[];
  accountId: string;
  existingFingerprints: ReadonlySet<string>;
}): { duplicates: boolean[]; fingerprints: string[] } {
  const seen = new Set<string>();
  const duplicates: boolean[] = [];
  const fingerprints: string[] = [];
  for (const row of params.rows) {
    const key = buildStatementRowFingerprint({ accountId: params.accountId, row });
    fingerprints.push(key);
    const duplicate = params.existingFingerprints.has(key) || seen.has(key);
    duplicates.push(duplicate);
    seen.add(key);
  }
  return { duplicates, fingerprints };
}

const EXPENSE_SYNONYM_GROUPS: readonly { pattern: RegExp; hints: readonly string[] }[] = [
  { pattern: /餐饮|美食|美团|饿了么|肯德基|麦当劳|汉堡|咖啡|奶茶|星巴克|瑞幸|烧烤|火锅|外卖|餐厅|饭店|面馆|小吃|水果|零食|菜市场|生鲜/, hints: ['餐饮饮食', '外卖', '食材', '零饮'] },
  { pattern: /房租|租金|物业|水费|电费|燃气|暖气|供暖|取暖|家政|保洁|装修|维修|住房|房贷|居住/, hints: ['居家住房', '房租', '水费', '电费', '物业', '燃气'] },
  { pattern: /保险|保费|车险/, hints: ['保险'] },
  { pattern: /加油|充电|停车|高速|过路|保养|洗车|汽车|用车|违章|车位|滴滴|打车|公交|地铁|共享单车|火车|高铁|飞机|机票|航空|出行|交通|网约车/, hints: ['用车消费', '交通出行', '加油', '停车', '打车', '公交', '地铁'] },
  { pattern: /服饰|服装|衣帽|鞋|理发|美发|美容|美妆|洗护|化妆品|优衣库|淘宝|天猫|京东|唯品会|商场|百货|超市|便利店|购物|拼多多/, hints: ['服饰个护', '综合购物', '百货', '日用', '购物'] },
  { pattern: /母婴|奶粉|尿不湿|纸尿裤|玩具|早教|托育|儿童/, hints: ['母婴育儿', '母婴', '玩具', '早教'] },
  { pattern: /话费|流量|宽带|通信|中国移动|联通|电信|网费|视频会员|音乐会员|云服务/, hints: ['通讯数字', '通讯', '话费', '流量'] },
  { pattern: /医院|药房|药店|诊所|体检|挂号|医保|医疗|健康|牙科/, hints: ['医疗健康', '医疗', '健康', '药'] },
  { pattern: /电影|游戏|KTV|音乐|演出|娱乐|旅游|景点|酒店|住宿|健身/, hints: ['休闲娱乐', '娱乐', '旅游', '酒店'] },
  { pattern: /学费|书店|课程|培训|教育|学习|文具|考试/, hints: ['学习成长', '教育', '学习', '文具'] },
  { pattern: /红包|礼金|礼物|人情|社交|请客/, hints: ['人情社交', '社交', '人情', '红包', '礼物'] },
];

const INCOME_SYNONYM_GROUPS: readonly { pattern: RegExp; hints: readonly string[] }[] = [
  { pattern: /工资|薪资|代发|奖金|绩效|津贴|补贴|薪|薪酬/, hints: ['工资', '薪资', '奖金', '月薪'] },
  { pattern: /利息|理财|基金|分红|收益|股票|证券|余额宝|投资/, hints: ['投资', '理财', '收益', '利息'] },
  { pattern: /红包|转账|礼金|收款/, hints: ['红包', '转账', '礼金'] },
  { pattern: /退款|退货|返现/, hints: ['退款'] },
];

/**
 * 根据已有分类名称与对方/备注关键词推荐分类；优先精确命中分类名，其次同义词分组，最后回退到兜底分类。
 * 仅返回当前启用且收支方向一致的一级/二级分类 ID。
 */
export function suggestStatementCategoryId(
  categories: readonly Category[],
  type: 'expense' | 'income',
  counterparty: string,
  note: string
): string | null {
  const active = categories.filter((cat) => !cat.isArchived && cat.type === type);
  if (active.length === 0) return null;
  const roots = active.filter((cat) => cat.parentId === null);
  const text = `${counterparty} ${note}`.toLowerCase();

  const direct = [...active]
    .filter((cat) => cat.name.trim().length >= 2 && text.includes(cat.name.trim().toLowerCase()))
    .sort((a, b) => b.name.length - a.name.length)[0];
  if (direct) return direct.id;

  const groups = type === 'expense' ? EXPENSE_SYNONYM_GROUPS : INCOME_SYNONYM_GROUPS;
  for (const group of groups) {
    if (!group.pattern.test(text)) continue;
    const matched =
      active.find((cat) => group.hints.some((hint) => cat.name.includes(hint))) ??
      roots.find((cat) => group.hints.some((hint) => cat.name.includes(hint)));
    if (matched) return matched.id;
  }

  const fallbackId = type === 'expense' ? 'cat_exp_other' : 'cat_inc_other';
  return (
    active.find((cat) => cat.id === fallbackId)?.id ??
    roots[0]?.id ??
    active[0]?.id ??
    null
  );
}

/** 生成预览草稿：自动推荐分类、标出疑似重复、默认仅勾选非重复且分类有效的流水。 */
export function buildStatementDrafts(params: {
  rows: readonly ParsedStatementRow[];
  accountId: string;
  existingFingerprints: readonly string[];
  categories: readonly Category[];
}): StatementDraftRow[] {
  const { duplicates } = markStatementDuplicates({
    rows: params.rows,
    accountId: params.accountId,
    existingFingerprints: new Set(params.existingFingerprints),
  });
  return params.rows.map((row, index) => {
    const suggested = suggestStatementCategoryId(
      params.categories,
      row.type,
      row.counterparty,
      row.note
    );
    const categoryExists = params.categories.some(
      (cat) => cat.id === suggested && !cat.isArchived && cat.type === row.type
    );
    const categoryId = categoryExists ? suggested : null;
    const duplicate = duplicates[index] ?? false;
    return {
      ...row,
      categoryId,
      duplicate,
      selected: !duplicate && categoryId !== null,
    };
  });
}

/** 宽松解析已持久化的导入批次历史：过滤损坏记录、去重并按导入时间倒序最多保留 100 条。 */
export function parseStatementBatches(raw: string | null): StatementBatchRecord[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const records: StatementBatchRecord[] = [];
    const seenIds = new Set<string>();
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const obj = item as Record<string, unknown>;
      const id = typeof obj.id === 'string' ? obj.id.trim() : '';
      const source = obj.source;
      const filename = typeof obj.filename === 'string' ? obj.filename.trim() : '';
      const accountId = typeof obj.accountId === 'string' ? obj.accountId.trim() : '';
      const importedAt = typeof obj.importedAt === 'string' ? obj.importedAt.trim() : '';
      const transactionIdsRaw = obj.transactionIds;
      const fingerprintsRaw = obj.fingerprints;
      if (
        !id ||
        seenIds.has(id) ||
        (source !== 'wechat' && source !== 'alipay' && source !== 'bank') ||
        !accountId ||
        !importedAt ||
        Number.isNaN(Date.parse(importedAt)) ||
        !Array.isArray(transactionIdsRaw) ||
        !Array.isArray(fingerprintsRaw) ||
        transactionIdsRaw.length === 0 ||
        transactionIdsRaw.length > 20_000 ||
        transactionIdsRaw.length !== fingerprintsRaw.length ||
        !transactionIdsRaw.every((it) => typeof it === 'string' && it.trim().length > 0) ||
        !fingerprintsRaw.every((it) => typeof it === 'string' && it.trim().length > 0)
      ) {
        continue;
      }
      seenIds.add(id);
      records.push({
        id,
        source,
        filename: filename.slice(0, 120) || '账单文件',
        accountId,
        importedAt,
        transactionIds: transactionIdsRaw as string[],
        fingerprints: fingerprintsRaw as string[],
        rowCount: transactionIdsRaw.length,
      });
    }
    return records
      .sort((a, b) => (a.importedAt < b.importedAt ? 1 : a.importedAt > b.importedAt ? -1 : 0))
      .slice(0, MAX_STATEMENT_BATCHES);
  } catch {
    return [];
  }
}
