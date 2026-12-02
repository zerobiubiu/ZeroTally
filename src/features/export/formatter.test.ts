import { describe, expect, it } from 'vitest';
import type { Account } from '../accounts/types';
import type { Category } from '../categories/types';
import type { QuickTemplate } from '../quick-record/types';
import type { TransactionListItem } from '../transactions/types';
import {
  buildExportFilename,
  buildLedgerExportPayload,
  EXPORT_SCHEMA_VERSION,
  serializeLedgerToJson,
  validateLedgerImportJson,
} from './formatter';

const SAMPLE_ACCOUNTS: Account[] = [
  {
    id: 'acc_wallet',
    name: '钱包',
    kind: 'asset',
    category: 'cash',
    templateType: 'funds',
    balanceCents: 250000,
    includeInNetWorth: true,
    includeInTotalAssets: true,
    isSelectable: true,
    icon: 'wallet-outline',
    color: '#017853',
    note: '',
    cardNumber: '',
    bankName: '',
    bankBranch: '',
    openedOn: '',
    statementDay: null,
    statementDayRule: 'next',
    repaymentDay: null,
    creditLimitCents: null,
    counterparty: null,
    interestRateBp: null,
    interestStartDate: null,
    depositTermMonths: null,
    depositStartDate: null,
    reminderDaysBefore: null,
    isArchived: false,
    sortOrder: 10,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-25T00:00:00.000Z',
  },
  {
    id: 'acc_credit',
    name: '信用卡',
    kind: 'liability',
    category: 'credit',
    templateType: 'credit',
    balanceCents: -50000,
    includeInNetWorth: true,
    includeInTotalAssets: true,
    isSelectable: true,
    icon: 'card-outline',
    color: '#E11D48',
    note: '',
    cardNumber: '',
    bankName: '',
    bankBranch: '',
    openedOn: '',
    statementDay: 20,
    statementDayRule: 'next',
    repaymentDay: 10,
    creditLimitCents: 5_000_000,
    counterparty: null,
    interestRateBp: null,
    interestStartDate: null,
    depositTermMonths: null,
    depositStartDate: null,
    reminderDaysBefore: 3,
    isArchived: false,
    sortOrder: 20,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-25T00:00:00.000Z',
  },
];

const SAMPLE_CATEGORIES: Category[] = [
  {
    id: 'cat_exp_food',
    name: '餐饮美食',
    type: 'expense',
    icon: 'restaurant-outline',
    color: '#D97706',
    parentId: null,
    isSystem: true,
    isArchived: false,
    sortOrder: 10,
    createdAt: '2026-11-01T00:00:00.000Z',
  },
  {
    id: 'cat_exp_food_lunch',
    name: '午餐',
    type: 'expense',
    icon: 'fast-food-outline',
    color: '#D97706',
    parentId: 'cat_exp_food',
    isSystem: true,
    isArchived: false,
    sortOrder: 20,
    createdAt: '2026-11-01T00:00:00.000Z',
  },
  {
    id: 'cat_inc_salary',
    name: '工资薪金',
    type: 'income',
    icon: 'briefcase-outline',
    color: '#059669',
    parentId: null,
    isSystem: true,
    isArchived: false,
    sortOrder: 10,
    createdAt: '2026-11-01T00:00:00.000Z',
  },
];

const SAMPLE_QUICK_TEMPLATES: QuickTemplate[] = [
  {
    id: 'qtp_lunch',
    name: '工作午餐',
    type: 'expense',
    amountCents: 2200,
    categoryId: 'cat_exp_food_lunch',
    accountId: 'acc_wallet',
    note: '食堂',
    sortOrder: 10,
    createdAt: '2026-11-20T00:00:00.000Z',
    updatedAt: '2026-11-20T00:00:00.000Z',
  },
];

const SAMPLE_TRANSACTIONS: TransactionListItem[] = [
  {
    id: 'tx_1',
    type: 'expense',
    amountCents: 3250,
    categoryId: 'cat_exp_food_lunch',
    accountId: 'acc_wallet',
    toAccountId: null,
    refundOfId: null,
    feeOfId: null,
    cycleStatementDate: null,
    counterparty: '',
    adjustmentKind: null,
    adjustmentDeltaCents: null,
    balanceBeforeCents: null,
    balanceAfterCents: null,
    occurredOn: '2026-11-25',
    note: '牛肉面',
    createdAt: '2026-11-25T12:00:00.000Z',
    updatedAt: '2026-11-25T12:00:00.000Z',
    categoryName: '午餐',
    categoryIcon: 'fast-food-outline',
    categoryColor: '#D97706',
    categoryParentId: 'cat_exp_food',
    categoryParentName: '餐饮美食',
    categoryParentIcon: 'restaurant-outline',
    categoryParentColor: '#D97706',
    accountName: '钱包',
    toAccountName: null,
    refundedCents: 0,
  },
];

describe('export 完整 JSON 备份格式化与导入校验', () => {
  it('生成带完整配置与确定性校验指纹的 v4 标准 JSON 备份', () => {
    const payload = buildLedgerExportPayload({
      accounts: SAMPLE_ACCOUNTS,
      categories: SAMPLE_CATEGORIES,
      transactions: SAMPLE_TRANSACTIONS,
      quickTemplates: SAMPLE_QUICK_TEMPLATES,
      themePreference: 'dark',
      exportedAt: '2026-11-26T13:00:00.000Z',
    });

    const jsonText = serializeLedgerToJson(payload);
    const validated = validateLedgerImportJson(jsonText);

    expect(validated.checksumMatched).toBe(true);
    expect(validated.warnings).toHaveLength(0);
    expect(validated.payload.schemaVersion).toBe(EXPORT_SCHEMA_VERSION);
    expect(validated.payload.kind).toBe('full-backup');
    expect(validated.payload.settings.themePreference).toBe('dark');
    expect(validated.payload.summary.netWorthCents).toBe(200000);
    expect(validated.payload.summary.totalLiabilitiesYuan).toBe('500.00');
    expect(validated.payload.quickTemplates).toHaveLength(1);
    expect(validated.payload.categories[1]?.parentId).toBe('cat_exp_food');
    expect(validated.payload.transactions[0]?.parentCategoryName).toBe('餐饮美食');
  });

  it('手动修改 JSON 数值后检测出指纹变更，但合法结构仍给出警告并放行', () => {
    const payload = buildLedgerExportPayload({
      accounts: SAMPLE_ACCOUNTS,
      categories: SAMPLE_CATEGORIES,
      transactions: SAMPLE_TRANSACTIONS,
      quickTemplates: SAMPLE_QUICK_TEMPLATES,
      themePreference: 'light',
      exportedAt: '2026-11-26T13:00:00.000Z',
    });

    const edited = JSON.parse(serializeLedgerToJson(payload)) as typeof payload;
    edited.transactions[0]!.note = '手动修改过的备注';

    const validated = validateLedgerImportJson(JSON.stringify(edited));
    expect(validated.checksumMatched).toBe(false);
    expect(validated.warnings.length).toBeGreaterThan(0);
    expect(validated.payload.transactions[0]?.note).toBe('手动修改过的备注');
  });

  it('拦截损坏 JSON、分类配置文件误导与缺失外键引用', () => {
    expect(() => validateLedgerImportJson('{broken')).toThrow('JSON 解析失败');

    expect(() =>
      validateLedgerImportJson(
        JSON.stringify({ app: 'ZeroTally', kind: 'categories', expense: [], income: [] })
      )
    ).toThrow('分类单独配置文件');

    const payload = buildLedgerExportPayload({
      accounts: SAMPLE_ACCOUNTS,
      categories: SAMPLE_CATEGORIES,
      transactions: SAMPLE_TRANSACTIONS,
      quickTemplates: [],
      themePreference: 'system',
    });
    const brokenRef = JSON.parse(serializeLedgerToJson(payload)) as typeof payload;
    brokenRef.transactions[0]!.accountId = 'acc_not_exists';
    expect(() => validateLedgerImportJson(JSON.stringify(brokenRef))).toThrow('引用的账户不存在');
  });

  it('生成规范的带日期导出文件名', () => {
    const date = new Date(2026, 10, 26);
    expect(buildExportFilename(date)).toBe('ZeroTally-2026-11-26.json');
  });

  it('兼容 v3 旧备份导入（按类型归一 kind、继承开关、账户信息全模板保留），拒绝无可选账户并放行超额退款', () => {
    const base = buildLedgerExportPayload({
      accounts: SAMPLE_ACCOUNTS,
      categories: SAMPLE_CATEGORIES,
      transactions: SAMPLE_TRANSACTIONS,
      quickTemplates: [],
      themePreference: 'system',
    });

    // 1. v3 兼容：旧备份 credit 误标为 asset 时自动归一为 liability；账户信息全模板可填不再裁剪；缺省开关正确回退
    const legacy = JSON.parse(serializeLedgerToJson(base)) as Record<string, unknown>;
    legacy.schemaVersion = 3;
    const legacyAccounts = legacy.accounts as Record<string, unknown>[];
    legacyAccounts[0] = {
      ...legacyAccounts[0],
      includeInNetWorth: false,
      includeInTotalAssets: undefined,
      isSelectable: undefined,
      cardNumber: 'SHOULD_BE_STRIPPED',
    };
    legacyAccounts[1] = {
      ...legacyAccounts[1],
      kind: 'asset', // 旧版错误手选性质
      category: 'credit',
      cardNumber: '6225 1234',
      openedOn: '2024-05-20',
    };
    const validatedLegacy = validateLedgerImportJson(JSON.stringify(legacy));
    expect(validatedLegacy.payload.accounts[0]?.includeInTotalAssets).toBe(false);
    expect(validatedLegacy.payload.accounts[0]?.isSelectable).toBe(true);
    expect(validatedLegacy.payload.accounts[0]?.cardNumber).toBe('SHOULD_BE_STRIPPED');
    expect(validatedLegacy.payload.accounts[1]?.kind).toBe('liability');
    expect(validatedLegacy.payload.accounts[1]?.cardNumber).toBe('6225 1234');

    // 2. 拒绝所有未归档账户均不可选的备份
    const noSelectable = JSON.parse(serializeLedgerToJson(base)) as typeof base;
    for (const acc of noSelectable.accounts) {
      acc.isSelectable = false;
    }
    expect(() => validateLedgerImportJson(JSON.stringify(noSelectable))).toThrow(
      '未归档且交易可选的账户'
    );

    // 3. 放行超额退款（原支出 32.50，退款 50.00）
    const overRefundPayload = JSON.parse(serializeLedgerToJson(base)) as typeof base;
    overRefundPayload.transactions.push({
      ...overRefundPayload.transactions[0]!,
      id: 'tx_over_refund',
      type: 'refund',
      typeLabel: '退款',
      amountCents: 5000,
      amountYuan: '50.00',
      refundOfId: 'tx_1',
      refundedCents: 0,
      note: '含运费补偿',
    });
    const validatedOverRefund = validateLedgerImportJson(JSON.stringify(overRefundPayload));
    expect(validatedOverRefund.payload.transactions).toHaveLength(2);

    // 4. Schema v5 支持资产转入还款与无账户直接还款往返校验，拒绝非法自引用还款
    const repayPayload = JSON.parse(serializeLedgerToJson(base)) as typeof base;
    repayPayload.transactions.push(
      {
        ...repayPayload.transactions[0]!,
        id: 'tx_rep_1',
        type: 'repayment',
        typeLabel: '还款',
        amountCents: 50000,
        amountYuan: '500.00',
        categoryId: null,
        categoryName: null,
        parentCategoryName: null,
        accountId: 'acc_credit',
        accountName: '信用卡',
        toAccountId: 'acc_wallet',
        toAccountName: '钱包',
        refundOfId: null,
        refundedCents: 0,
        note: '资产转入还款',
      },
      {
        ...repayPayload.transactions[0]!,
        id: 'tx_rep_2',
        type: 'repayment',
        typeLabel: '还款',
        amountCents: 20000,
        amountYuan: '200.00',
        categoryId: null,
        categoryName: null,
        parentCategoryName: null,
        accountId: 'acc_credit',
        accountName: '信用卡',
        toAccountId: null,
        toAccountName: null,
        refundOfId: null,
        refundedCents: 0,
        note: '无账户直接还款',
      }
    );
    const validatedRepay = validateLedgerImportJson(JSON.stringify(repayPayload));
    expect(validatedRepay.payload.transactions).toHaveLength(3);
    expect(validatedRepay.payload.transactions[1]?.typeLabel).toBe('还款');
    expect(validatedRepay.payload.transactions[2]?.toAccountId).toBeNull();
  });

  it('模板与新字段导出往返：旧备份缺失宽容推导，非法 templateType 拒绝，三开关层级归一', () => {
    const base = buildLedgerExportPayload({
      accounts: SAMPLE_ACCOUNTS,
      categories: SAMPLE_CATEGORIES,
      transactions: SAMPLE_TRANSACTIONS,
      quickTemplates: [],
      themePreference: 'system',
    });
    // 导出携带模板与新字段
    expect(base.accounts[1]?.templateType).toBe('credit');
    expect(base.accounts[1]?.templateLabel).toBe('信用账户');
    expect(base.accounts[1]?.statementDay).toBe(20);
    expect(base.accounts[1]?.creditLimitCents).toBe(5_000_000);
    expect(base.accounts[1]?.reminderDaysBefore).toBe(3);

    // 旧备份（无 templateType 与新字段）宽容导入：按 category 推导模板，新字段归 null
    const legacy = JSON.parse(serializeLedgerToJson(base)) as Record<string, unknown>;
    const legacyAccounts = legacy.accounts as Record<string, unknown>[];
    for (const acc of legacyAccounts) {
      delete acc.templateType;
      delete acc.templateLabel;
      delete acc.statementDay;
      delete acc.repaymentDay;
      delete acc.creditLimitCents;
      delete acc.counterparty;
      delete acc.interestRateBp;
      delete acc.interestStartDate;
      delete acc.depositTermMonths;
      delete acc.depositStartDate;
      delete acc.reminderDaysBefore;
    }
    const validatedLegacy = validateLedgerImportJson(JSON.stringify(legacy));
    expect(validatedLegacy.payload.accounts[0]?.templateType).toBe('funds');
    expect(validatedLegacy.payload.accounts[1]?.templateType).toBe('credit');
    expect(validatedLegacy.payload.accounts[1]?.statementDay).toBeNull();
    expect(validatedLegacy.payload.accounts[1]?.creditLimitCents).toBeNull();

    // 非法 templateType 拒绝
    const badTemplate = JSON.parse(serializeLedgerToJson(base)) as Record<string, unknown>;
    (badTemplate.accounts as Record<string, unknown>[])[0]!.templateType = 'bogus';
    expect(() => validateLedgerImportJson(JSON.stringify(badTemplate))).toThrow('templateType 无效');

    // 三开关层级：关总资产但开净资产的脏数据导入时归一为双关
    const dirtySwitches = JSON.parse(serializeLedgerToJson(base)) as Record<string, unknown>;
    const dirtyAcc = (dirtySwitches.accounts as Record<string, unknown>[])[0]!;
    dirtyAcc.includeInTotalAssets = false;
    dirtyAcc.includeInNetWorth = true;
    const validatedSwitches = validateLedgerImportJson(JSON.stringify(dirtySwitches));
    expect(validatedSwitches.payload.accounts[0]?.includeInTotalAssets).toBe(false);
    expect(validatedSwitches.payload.accounts[0]?.includeInNetWorth).toBe(false);

    // stored / lent 子类型合法往返
    const newCategories = JSON.parse(serializeLedgerToJson(base)) as Record<string, unknown>;
    const accs = newCategories.accounts as Record<string, unknown>[];
    accs.push({
      ...accs[0]!,
      id: 'acc_lent',
      name: '借给李四',
      category: 'lent',
      templateType: 'lent',
      kind: 'asset',
      counterparty: '李四',
      interestRateBp: 360,
      interestStartDate: '2026-01-01',
      balanceCents: 100000,
    });
    const validatedNew = validateLedgerImportJson(JSON.stringify(newCategories));
    const lent = validatedNew.payload.accounts.find((a) => a.id === 'acc_lent');
    expect(lent?.templateType).toBe('lent');
    expect(lent?.counterparty).toBe('李四');
    expect(lent?.interestRateBp).toBe(360);

    // 回归：备份仅含不可记支出模板（如 investment/lent）时拒绝导入；旧备份含已废弃 iconStylePreference 时宽容忽略
    const nonSpendable = JSON.parse(serializeLedgerToJson(base)) as Record<string, unknown>;
    nonSpendable.accounts = (nonSpendable.accounts as Record<string, unknown>[]).map((acc) => ({
      ...acc,
      templateType: 'investment',
      category: 'investment',
      kind: 'asset',
      statementDay: null,
      repaymentDay: null,
      creditLimitCents: null,
    }));
    nonSpendable.transactions = [];
    expect(() => validateLedgerImportJson(JSON.stringify(nonSpendable))).toThrow(
      '可记支出的账户'
    );

    const legacyIconPref = JSON.parse(serializeLedgerToJson(base)) as Record<string, unknown>;
    (legacyIconPref.settings as Record<string, unknown>).iconStylePreference = 'color';
    const validatedLegacyPref = validateLedgerImportJson(JSON.stringify(legacyIconPref));
    expect(validatedLegacyPref.payload.settings.themePreference).toBe('system');
  });

  it('Schema v8 支持 adjustment 调账往返、拒绝畸形调账并兼容导入 v7 旧备份', () => {
    const withAdjustment = buildLedgerExportPayload({
      accounts: SAMPLE_ACCOUNTS,
      categories: SAMPLE_CATEGORIES,
      transactions: [
        ...SAMPLE_TRANSACTIONS,
        {
          id: 'tx_adj_1',
          type: 'adjustment',
          amountCents: 50000,
          categoryId: null,
          accountId: 'acc_wallet',
          toAccountId: null,
          refundOfId: null,
          feeOfId: null,
          cycleStatementDate: null,
          counterparty: '',
          adjustmentKind: 'opening',
          adjustmentDeltaCents: 50000,
          balanceBeforeCents: 0,
          balanceAfterCents: 50000,
          occurredOn: '2026-11-25',
          note: '',
          createdAt: '2026-11-25T10:00:00.000Z',
          updatedAt: '2026-11-25T10:00:00.000Z',
          categoryName: null,
          categoryIcon: null,
          categoryColor: null,
          categoryParentId: null,
          categoryParentName: null,
          categoryParentIcon: null,
          categoryParentColor: null,
          accountName: '钱包',
          toAccountName: null,
          refundedCents: 0,
        },
      ],
      quickTemplates: SAMPLE_QUICK_TEMPLATES,
      exportedAt: '2026-11-26T13:00:00.000Z',
    });
    expect(withAdjustment.schemaVersion).toBe(8);
    const validated = validateLedgerImportJson(serializeLedgerToJson(withAdjustment));
    expect(validated.checksumMatched).toBe(true);
    const adj = validated.payload.transactions.find((t) => t.id === 'tx_adj_1');
    expect(adj).toMatchObject({
      type: 'adjustment',
      typeLabel: '调账',
      adjustmentKind: 'opening',
      adjustmentDeltaCents: 50000,
      balanceBeforeCents: 0,
      balanceAfterCents: 50000,
    });

    // 畸形调账：前后余额差与 delta 不一致被拒绝
    const badAdj = JSON.parse(serializeLedgerToJson(withAdjustment)) as Record<string, unknown>;
    (badAdj.transactions as Record<string, unknown>[])[1]!.balanceAfterCents = 40000;
    expect(() => validateLedgerImportJson(JSON.stringify(badAdj))).toThrow('不一致');

    // v7 旧备份（不含 adjustment 四列）宽容兼容导入并归零为 null
    const legacyV7 = JSON.parse(serializeLedgerToJson(
      buildLedgerExportPayload({
        accounts: SAMPLE_ACCOUNTS,
        categories: SAMPLE_CATEGORIES,
        transactions: SAMPLE_TRANSACTIONS,
        quickTemplates: SAMPLE_QUICK_TEMPLATES,
        exportedAt: '2026-11-26T13:00:00.000Z',
      })
    )) as Record<string, unknown>;
    legacyV7.schemaVersion = 7;
    const t0 = (legacyV7.transactions as Record<string, unknown>[])[0]!;
    delete t0.adjustmentKind;
    delete t0.adjustmentDeltaCents;
    delete t0.balanceBeforeCents;
    delete t0.balanceAfterCents;
    const validatedV7 = validateLedgerImportJson(JSON.stringify(legacyV7));
    expect(validatedV7.payload.transactions[0]?.adjustmentKind).toBeNull();
    expect(validatedV7.payload.transactions[0]?.adjustmentDeltaCents).toBeNull();
  });
});
