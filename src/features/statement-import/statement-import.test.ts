import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TextEncoder as PolyTextEncoder } from '@kayahr/text-encoding/no-encodings';
import { strToU8, zipSync } from 'fflate';
import { createNodeTestDatabase } from '../../db/node-test-client';
import { initializeSchema } from '../../db/schema';
import { DEFAULT_WALLET_ACCOUNT_ID, seedDefaultData } from '../../db/seed';
import type { SqlExecutor } from '../../db/types';
import { adjustAccountBalance, getAccountById } from '../accounts/service';
import { listCategories } from '../categories/service';
import { getAppSetting } from '../settings/repository';
import { getTransactionById, updateTransaction } from '../transactions/service';
import { parseStatementAmount, parseStatementBytes } from './parse';
import {
  buildStatementDrafts,
  buildStatementRowFingerprint,
  buildStatementTransactionNote,
  markStatementDuplicates,
  parseStatementBatches,
  suggestStatementCategoryId,
} from './rules';
import {
  commitStatementImport,
  loadStatementImportContext,
  undoStatementBatch,
} from './service';
import type { ParsedStatementRow, StatementCommitRow } from './types';

function xlsxCell(ref: string, value: string, style?: number): string {
  const styleAttr = style !== undefined ? ` s="${style}"` : '';
  const escaped = value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<c r="${ref}"${styleAttr} t="inlineStr"><is><t>${escaped}</t></is></c>`;
}

function buildWechatWorkbook(): Uint8Array {
  const header = [
    '交易时间',
    '交易类型',
    '交易对方',
    '商品',
    '收/支',
    '金额(元)',
    '当前状态',
    '交易单号',
    '商户单号',
    '备注',
  ];
  const rows: string[][] = [
    header,
    [
      '2026-11-02 08:15:00',
      '商户消费',
      '瑞幸咖啡',
      '拿铁',
      '支出',
      '¥19.90',
      '支付成功',
      'WX1001',
      'MCH1',
      '工作日早餐',
    ],
    ['2026-11-04 10:00:00', '商户消费', '瑞幸咖啡', '退款', '支出', '¥19.90', '已全额退款', 'WX1002', 'MCH1', ''],
    ['2026-11-05 12:00:00', '转账', '张三', '红包', '收入', '¥200.00', '已收钱', 'WX1003', '', '朋友还款'],
    ['2026-11-06 12:00:00', '零钱提现', '零钱', '提现', '/', '¥50.00', '提现成功', 'WX1004', '', ''],
  ];
  const rowXml = rows
    .map((cells, rowIndex) => {
      const cellsXml = cells
        .map((value, colIndex) => {
          const col = String.fromCharCode(65 + colIndex);
          const isDateColumn = colIndex === 0 && rowIndex > 0;
          return xlsxCell(`${col}${rowIndex + 1}`, value, isDateColumn ? 1 : 0);
        })
        .join('');
      return `<row r="${rowIndex + 1}">${cellsXml}</row>`;
    })
    .join('');
  const sheetXml = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowXml}</sheetData></worksheet>`;
  return zipSync({
    'xl/workbook.xml': strToU8(
      '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="微信支付账单明细" sheetId="1" r:id="rId1"/></sheets></workbook>'
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'
    ),
    'xl/styles.xml': strToU8(
      '<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>'
    ),
    'xl/worksheets/sheet1.xml': strToU8(sheetXml),
  });
}

describe('statement-import 账单解析、查重与批次撤销', () => {
  let db: SqlExecutor;
  let close: () => void;

  beforeEach(async () => {
    const conn = createNodeTestDatabase(':memory:');
    db = conn.db;
    close = conn.close;
    await initializeSchema(db);
    await seedDefaultData(db);
  });

  afterEach(() => {
    close();
  });

  it('解析微信 XLSX：识别表头与行内容，跳过退款/非收支并保留交易摘要', () => {
    const sheet = buildWechatWorkbook();
    const parsed = parseStatementBytes(sheet, '微信支付账单.xlsx');
    expect(parsed.source).toBe('wechat');
    expect(parsed.filename).toBe('微信支付账单.xlsx');
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.skippedCount).toBe(2);

    const [expense, income] = parsed.rows;
    expect(expense).toMatchObject({
      occurredOn: '2026-11-02',
      type: 'expense',
      amountCents: 1990,
      counterparty: '瑞幸咖啡',
      reference: 'WX1001',
    });
    expect(expense!.note).toContain('拿铁');
    expect(expense!.note).toContain('工作日早餐');
    expect(income).toMatchObject({
      occurredOn: '2026-11-05',
      type: 'income',
      amountCents: 20000,
      counterparty: '张三',
      reference: 'WX1003',
    });
    expect(parsed.warnings.some((item) => item.includes('退款'))).toBe(true);
  });

  it('解析支付宝 UTF-8 CSV 与 GBK 银行 CSV，支持引号逗号和收入/支出分列', () => {
    const alipayCsv = [
      '支付宝（中国）网络技术有限公司 交易明细',
      '交易时间,交易分类,交易对方,商品说明,收/支,金额,收/付款方式,交易状态,交易订单号,商家订单号,备注',
      '2026-11-02 08:15:00,餐饮美食,瑞幸咖啡,"拿铁,大杯",支出,19.90,余额宝,交易成功,ALI1,SHOP1,"早餐,热饮"',
      '2026-11-03 09:00:00,转账红包,李四,转账,收入,200.00,余额,交易成功,ALI2,,朋友还款',
      '2026-11-04 10:00:00,餐饮美食,瑞幸咖啡,退款,支出,19.90,余额宝,退款成功,ALI3,,',
      '2026-11-05 10:00:00,投资理财,余额宝,转入,不计收支,500.00,余额,交易成功,ALI4,,',
    ].join('\r\n');
    const alipay = parseStatementBytes(new TextEncoder().encode(alipayCsv), 'alipay.csv');
    expect(alipay.source).toBe('alipay');
    expect(alipay.rows).toHaveLength(2);
    expect(alipay.rows[0]).toMatchObject({
      occurredOn: '2026-11-02',
      type: 'expense',
      amountCents: 1990,
      counterparty: '瑞幸咖啡',
    });
    expect(alipay.rows[0]!.note).toContain('拿铁,大杯');
    expect(alipay.rows[0]!.note).toContain('早餐,热饮');
    expect(alipay.rows[1]).toMatchObject({ type: 'income', amountCents: 20000 });
    expect(alipay.skippedCount).toBe(2);

    // GBK 编码的银行流水：通过 TextEncoder('gbk') 构造真实 GBK 字节，由解码回退链识别
    const bankText = [
      '交易日期,交易摘要,对方户名,收入金额,支出金额,交易流水号,备注,交易状态',
      '2026/11/06,工资代发,某科技公司,15000.00,,BANK1,11月工资,成功',
      '2026/11/07,消费,永辉超市,,128.50,BANK2,日用品,成功',
      '2026/11/08,退款,永辉超市,10.00,,BANK3,部分退款,退款成功',
    ].join('\n');
    const bankBytes = new PolyTextEncoder('gbk').encode(bankText);
    const bank = parseStatementBytes(bankBytes, 'bank.csv');
    expect(bank.source).toBe('bank');
    expect(bank.rows).toHaveLength(2);
    expect(bank.rows[0]).toMatchObject({
      occurredOn: '2026-11-06',
      type: 'income',
      amountCents: 1_500_000,
      counterparty: '某科技公司',
      reference: 'BANK1',
    });
    expect(bank.rows[1]).toMatchObject({
      occurredOn: '2026-11-07',
      type: 'expense',
      amountCents: 12_850,
      counterparty: '永辉超市',
    });
    expect(bank.skippedCount).toBe(1);

    // 单金额列银行流水按正负号判定方向
    const signed = [
      '交易日期,交易金额,摘要,对方户名',
      '2026-11-09,-45.60,便利店消费,罗森',
      '2026-11-10,1000.00,转账收款,王五',
    ].join('\n');
    const signedBank = parseStatementBytes(new TextEncoder().encode(signed), 'signed.csv');
    expect(signedBank.source).toBe('bank');
    expect(signedBank.rows.map((row) => [row.type, row.amountCents])).toEqual([
      ['expense', 4560],
      ['income', 100000],
    ]);
  });

  it('规则层：推荐分类、标记文件内/账本查重、合成备注与宽松历史解析', async () => {
    const categories = await listCategories(db);
    expect(suggestStatementCategoryId(categories, 'expense', '瑞幸咖啡', '拿铁')).toBe(
      'cat_exp_food'
    );
    expect(suggestStatementCategoryId(categories, 'income', '公司', '11月工资')).toBeTruthy();
    expect(suggestStatementCategoryId(categories, 'expense', '未知商户', '')).toBe('cat_exp_other');
    expect(suggestStatementCategoryId([], 'expense', '未知', '')).toBeNull();

    expect(buildStatementTransactionNote('瑞幸咖啡', '拿铁')).toBe('瑞幸咖啡 · 拿铁');
    expect(buildStatementTransactionNote('瑞幸咖啡', '')).toBe('瑞幸咖啡');
    expect(buildStatementTransactionNote('瑞幸咖啡', '瑞幸咖啡 拿铁')).toBe('瑞幸咖啡 拿铁');

    const baseRow: ParsedStatementRow = {
      sourceRow: 3,
      occurredOn: '2026-11-02',
      type: 'expense',
      amountCents: 1990,
      counterparty: '瑞幸咖啡',
      note: '拿铁',
      reference: 'R1',
    };
    const fingerprint = buildStatementRowFingerprint({
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      row: baseRow,
    });
    const drafts = buildStatementDrafts({
      rows: [
        baseRow,
        { ...baseRow, sourceRow: 4 },
        { ...baseRow, sourceRow: 5, counterparty: '超市', amountCents: 3000 },
      ],
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      existingFingerprints: [],
      categories,
    });
    expect(drafts.map((item) => [item.duplicate, item.selected])).toEqual([
      [false, true],
      [true, false],
      [false, true],
    ]);
    expect(drafts[0]!.categoryId).toBe('cat_exp_food');

    const dup = markStatementDuplicates({
      rows: [baseRow],
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      existingFingerprints: new Set([fingerprint]),
    });
    expect(dup.duplicates).toEqual([true]);

    expect(parseStatementBatches(null)).toEqual([]);
    expect(parseStatementBatches('not json')).toEqual([]);
    expect(
      parseStatementBatches(
        JSON.stringify([
          {
            id: 'stmt_1',
            source: 'wechat',
            filename: 'a.xlsx',
            accountId: 'acc_wallet',
            importedAt: '2026-11-20T10:00:00.000Z',
            transactionIds: ['tx_1'],
            fingerprints: [fingerprint],
            rowCount: 1,
            extra: 'ignored',
          },
          { id: 'bad', source: 'unknown' },
        ])
      )
    ).toEqual([
      {
        id: 'stmt_1',
        source: 'wechat',
        filename: 'a.xlsx',
        accountId: 'acc_wallet',
        importedAt: '2026-11-20T10:00:00.000Z',
        transactionIds: ['tx_1'],
        fingerprints: [fingerprint],
        rowCount: 1,
      },
    ]);
  });

  it('服务层：导入入账、重复拦截/显式允许、编辑后拒绝撤销、安全撤销还原余额', async () => {
    await adjustAccountBalance(db, DEFAULT_WALLET_ACCOUNT_ID, 100_000);
    const rows: StatementCommitRow[] = [
      {
        occurredOn: '2026-11-02',
        type: 'expense',
        amountCents: 1990,
        counterparty: '瑞幸咖啡',
        note: '拿铁',
        categoryId: 'cat_exp_food',
      },
      {
        occurredOn: '2026-11-03',
        type: 'income',
        amountCents: 20000,
        counterparty: '张三',
        note: '还款',
        categoryId: 'cat_inc_other',
      },
    ];
    const first = await commitStatementImport(db, {
      source: 'wechat',
      filename: '微信账单.xlsx',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      rows,
    });
    expect(first.transactionCount).toBe(2);
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBe(118_010);

    const tx1 = await getTransactionById(db, first.batch.transactionIds[0]!);
    expect(tx1).toMatchObject({
      type: 'expense',
      amountCents: 1990,
      counterparty: '',
      note: '瑞幸咖啡 · 拿铁',
      categoryId: 'cat_exp_food',
    });

    const context = await loadStatementImportContext(db, DEFAULT_WALLET_ACCOUNT_ID);
    expect(context.batches).toHaveLength(1);
    expect(context.existingFingerprints).toHaveLength(2);
    // 落库指纹与解析行指纹一致：即使批次历史被清空，仍能与既有账本查重
    expect(context.existingFingerprints).toContain(
      buildStatementRowFingerprint({
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
        row: {
          occurredOn: rows[0]!.occurredOn,
          type: rows[0]!.type,
          amountCents: rows[0]!.amountCents,
          counterparty: rows[0]!.counterparty,
          note: rows[0]!.note,
        },
      })
    );

    // 未勾选允许重复时拦截
    await expect(
      commitStatementImport(db, {
        source: 'wechat',
        filename: '重复账单.xlsx',
        accountId: DEFAULT_WALLET_ACCOUNT_ID,
        rows: [rows[0]!],
      })
    ).rejects.toThrow('疑似重复');
    // 批次已记录指纹：显式允许可再次导入
    const duplicated = await commitStatementImport(db, {
      source: 'wechat',
      filename: '重复账单.xlsx',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      rows: [rows[0]!],
      allowDuplicates: true,
    });
    expect(duplicated.transactionCount).toBe(1);
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBe(116_020);

    // 撤销新批次恢复 1990
    const undoneDup = await undoStatementBatch(db, duplicated.batch.id);
    expect(undoneDup.removedCount).toBe(1);
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBe(118_010);

    // 编辑过流水后禁止整体撤销并保留数据
    await updateTransaction(db, tx1!.id, {
      type: 'expense',
      amountCents: 2000,
      categoryId: 'cat_exp_food',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      toAccountId: null,
      occurredOn: '2026-11-02',
      counterparty: '瑞幸咖啡',
      note: '改过',
    });
    await expect(undoStatementBatch(db, first.batch.id)).rejects.toThrow('被编辑过');
    expect(await getTransactionById(db, tx1!.id)).not.toBeNull();

    // 另导入一批后编辑前撤销：余额恢复且批次移除
    const fresh = await commitStatementImport(db, {
      source: 'bank',
      filename: 'bank.csv',
      accountId: DEFAULT_WALLET_ACCOUNT_ID,
      rows: [
        {
          occurredOn: '2026-11-12',
          type: 'expense',
          amountCents: 3500,
          counterparty: '便利店',
          note: '',
          categoryId: 'cat_exp_other',
        },
      ],
    });
    const balanceBeforeUndo = (await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents;
    expect(balanceBeforeUndo).toBe(118_010 - 2000 + 1990 - 3500);
    const undone = await undoStatementBatch(db, fresh.batch.id);
    expect(undone.removedCount).toBe(1);
    expect((await getAccountById(db, DEFAULT_WALLET_ACCOUNT_ID))?.balanceCents).toBe(
      (balanceBeforeUndo ?? 0) + 3500
    );
    await expect(undoStatementBatch(db, fresh.batch.id)).rejects.toThrow('不存在或已撤销');
    expect(await getAppSetting(db, 'statement_batches_v1')).toContain(first.batch.id);
  });

  it('按目标币种小数位解析账单金额（JPY/KRW 无小数）', () => {
    expect(parseStatementAmount('1500', 'JPY')).toEqual({ sign: 1, cents: 1500 });
    expect(parseStatementAmount('1500.49', 'JPY')).toEqual({ sign: 1, cents: 1500 });
    expect(parseStatementAmount('1500.50', 'JPY')).toEqual({ sign: 1, cents: 1501 });
    expect(parseStatementAmount('-12.34', 'USD')).toEqual({ sign: -1, cents: 1234 });
    expect(parseStatementAmount('12.345', 'CNY')).toEqual({ sign: 1, cents: 1235 });
  });

  it('解析层拒绝空文件、非法 XLSX 与缺少表头的内容', () => {
    expect(() => parseStatementBytes(new Uint8Array(), 'empty.csv')).toThrow('账单文件为空');
    expect(() => parseStatementBytes(strToU8('not a zip'), 'fake.xlsx')).toThrow('不是有效的 XLSX');
    expect(() =>
      parseStatementBytes(strToU8('只有一列内容\n没有任何表头'), 'x.csv')
    ).toThrow('未在账单文件中识别到 CSV 分隔符');
    expect(() =>
      parseStatementBytes(strToU8('日期,备注\n2026-11-01,测试'), 'x.csv')
    ).toThrow('未识别到账单表头');
  });
});
