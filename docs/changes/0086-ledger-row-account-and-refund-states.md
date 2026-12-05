# 0086 明细行重构：账户压在金额下方与退款状态成套设计

- **状态**：已执行
- **影响范围**：明细列表行（首页 / 搜索 / 账户详情 / 信用账期）、退款动作与退款弹窗
- **生效版本**：v2.14.0（Android `versionCode: 63`）
- **前置 / 关联文档**：
  - [docs/changes/0009-ledger-swipe-detail-sheet-and-refund.md](0009-ledger-swipe-detail-sheet-and-refund.md)（退款链路）
  - [docs/changes/0063-transaction-row-press-menu-and-copy.md](0063-transaction-row-press-menu-and-copy.md)（行操作菜单与复制）
  - 设计预览：`.temp/mockups/row-g1.html`（本地临时资产，不入库）

## 背景

明细行原先把「账户名」和「备注」拼成一条副行字符串（`account · note`），同字号、同灰度、同分隔符，`numberOfLines=1` 下账户名会被备注挤掉；账户既没有固定位置也没有独立形状，长列表里无法扫读。退款状态则以金额下方的橙色 `已退 ¥xx` 呈现，与警示语义混用。

第一版把账户放到右栏金额下方后，又暴露出新问题：标题下方空出一整条，账户只是金额下的一个灰色词，退款状态挤在标题行里。最终版按「备注不显示、账户压在金额下方、标题下方不留空、退款状态完整显示」重做。

## 方案与实施

### 1. 行结构（固定 60dp 两行 2×2）

```
[38 图标]  分类标题 15/600                -¥50.00
           15:44                        微信支付
```

- 行容器 `height: 60`、`paddingHorizontal: 14`、`gap: 11`、`alignItems: 'center'`，所有交易类型零高度跳动。
- 图标 38（线框 19）；右侧主体 `flex: 1`、`gap: 3`、`justifyContent: 'center'`。
- 上行：分类标题 15/600（行高 20，`flexShrink: 1`）与金额 15/600（行高 20，`tabular-nums`，`flexShrink: 0`）同基线。
- 下行：左端时间 / 退款槽 12（行高 16），右端动账账户 12/400 次级灰（`numberOfLines: 1`、`ellipsizeMode="middle"`、`flexShrink: 1`、`minWidth: 48`）。
- 金额颜色：支出红、收入 / 退款流水绿、转账 / 还款 / 调账主文字色（账户详情透视视角只改符号，颜色同样用主文字色）；全额 / 超额退款金额转灰 + 删除线 + 字重 500。
- 手续费流水（type=expense + feeOfId）标题固定「还款手续费」，避免只显示分类名而丢失语义。
- **备注不再显示**：视觉信息只保留分类、账户、金额与状态；备注仍在详情浮窗，无障碍 label 也继续读出备注。

### 2. 左下槽位取值

| 优先级 | 情况 | 左下文案 |
| --- | --- | --- |
| 1 | 部分退款 | `已退¥30 · 实付¥70`（主文字色 500） |
| 1 | 恰好全额退款 | `已全额退款`（次级灰 500，不带原价） |
| 1 | 超额退款 | `已退¥55 · 多退¥5`（主强调色 500） |
| 1 | 退款流水 | `原支出 12月05日`（次级灰 500，回指父支出日期） |
| 2 | 无退款、同日入账 | `HH:mm`（`created_at` 转本地时间） |
| 2 | 无退款、跨日补记 | `补记` |

- 退款副文案使用紧凑金额：整数元省略 `.00`（`¥30`），非整数保留两位（`¥30.50`）；主金额仍保留两位小数。
- 退款流水通过新增 `refundOfOccurredOn` 关联列取父支出日期，不改数据库 schema。
- 退款槽 `flexShrink: 0`（优先完整），账户在窄屏下允许收缩到 48。

### 3. 退款四态

- **部分退款**：金额保持原额（与 `groupTransactionsByDay` 的「支出记原额、退款记收入」同口径）；左下给出已退与实付。
- **恰好全额**：金额删除线转灰，分类徽章降为 `chipInactive` + `textMuted`，标题转次级灰，整行读作「已结清」。
- **超额退款**：服务层 `normalizeRefundInput` 不限制超过原额（运费/补偿场景），因此 `refundedCents > amountCents` 是真实状态，左下与详情浮窗统一为 `已退¥55 · 多退¥5`。
- **退款流水**：独立行（收入色、退款图标），与父行各自显示自己的入账账户。
- 隐私模式：金额、已退、实付、多退走 `maskSensitiveAmount` 掩码；`已全额退款`、`原支出 X月X日`、`HH:mm`、`补记`、账户名均不掩码。

### 4. 动作态

- `buildRowActions` 在 `refundedCents > 0 && refundedCents >= amountCents` 时把退款动作文案改为「追加退款」（仍可继续退款）。
- `RefundSheet` 在新建模式且剩余可退为 0 时，金额区提示「已退满，可追加运费/补偿」。

### 5. 无障碍

- 行 `accessibilityLabel` 由 `标题，第二行，金额，账户，备注` 组成；备注虽不显示仍会被读出，转账使用完整账户名（非视觉简称）。

## 改动文件

- `src/features/transactions/components/TransactionRow.tsx`：60dp 2×2 结构、时间 / 退款槽、账户行、徽章降级、无障碍标签。
- `src/features/transactions/rules.ts`：新增 `formatLocalTimeOrBackdate` 与 `formatCompactYuan`。
- `src/features/transactions/types.ts` / `repository.ts`：新增 `refundOfOccurredOn` 关联列（父支出日期，不改 schema）。
- `src/features/transactions/rules.test.ts`：时间槽 2 例、紧凑金额 1 例。
- `src/features/transactions/row-actions-rules.ts`：已退满时退款动作改名。
- `src/features/transactions/row-actions-rules.test.ts`：新增「追加退款」文案用例。
- `src/features/transactions/components/RefundSheet.tsx`：已退满提示。
- `eslint.config.js`：忽略 `.temp/**`（本地预览与临时脚本目录，与 .gitignore 对齐）。
- `package.json` / `app.json` / `CHANGELOG.md` / `docs/README.md`：版本与索引。

## 执行验证记录

- **执行环境**：Windows 10.0.26300；Bun + TypeScript + Expo 58；Android 模拟器 `emulator-5554`（1080×2400，420dpi = 2.625×），Release APK 覆盖安装（数据保留）。
- **静态与单测**：
  - `bun run check:version` → `版本校验通过：v2.14.0`
  - `bun run typecheck`（`tsc --noEmit`）→ 0 错误
  - `bun run lint`（全量）→ 0 problem
  - `bunx vitest run` → 58 个测试文件 / 344 个用例全部通过（新增时间槽 2 例、紧凑金额 1 例）
- **构建与产物**：
  - `bun x expo prebuild --platform android --no-install && bun run build:apk` → `BUILD SUCCESSFUL`，产物 63.18 MB
  - `aapt2 dump badging` → `versionCode='63' versionName='2.14.0'`，label `ZeroTally`
  - `apksigner verify --print-certs` → V2 签名通过，`CN=ZeroTally`
- **设备实测**（模拟器安装后逐项截图与 uiautomator 核对）：
  - 行高：行容器 `bounds [42,958][1038,1116]` = 158px / 2.625 ≈ **60.2dp**，所有类型一致；
  - 上行：同日支出显示 `15:44`，与金额同基线；跨日补记支出显示 `补记`；
  - 部分退款：原支出 ¥100 退 30，左下 `已退¥30 · 实付¥70`，金额保持原额；
  - 全额退款：原支出 ¥20 全额退回，徽章 / 标题转灰、金额删除线、左下 `已全额退款`；
  - 超额退款：累计退回 55 > 原额 50，左下 `已退¥55 · 多退¥5`（强调色）；
  - 退款流水：`原支出 12月05日` 回指父支出，金额收入绿；
  - 转账：`账户转账`、左下 `13:49`、右下 `钱包 → Savings`；
  - 隐私模式：金额与 `已退 / 实付 / 多退` 同步 `****`；时间、补记、原支出日期、账户名不掩码；
  - 360dp 窄屏（945×2400）：退款槽完整、账户收缩不截断本行数据；
  - 无障碍：label 形如「餐饮饮食，15:44，-¥50.00，钱包」。
- **验证结论**：固定 60dp 两行、零高度跳动、时间 / 补记 / 退款槽、账户纯文字与隐私掩码全部达成；`bun run verify` 全绿。

## 已知限制

- 备注从列表行移除，需要查看备注时要进详情浮窗（无障碍 label 仍读出）。
- 转账两端显示完整账户名，132dp 内以中间省略截断；极端长名时两端尾号可能都被截掉，可点开详情确认。
- 退款流水的分类徽章仍沿用原有警示琥珀色，本次未改。
- 日表头按原额、月表头按净额的既有口径差异未处理。
- 单账户详情页中，付款账户与页面账户相同的行会在右栏重复显示同一账户名。