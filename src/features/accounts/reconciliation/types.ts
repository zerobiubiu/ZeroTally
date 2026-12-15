/** 账户对账历史记录：保存对账时点的账面余额、用户录入实际余额与差额，不修改账户余额。 */
export interface ReconciliationRecord {
  id: string;
  accountId: string;
  /** 记录时间（ISO 时间戳），用于筛出此后新增或修改的流水 */
  checkedAt: string;
  /** 对账时读取的账面净余额（分，欠款为负） */
  bookBalanceCents: number;
  /** 用户录入的实际净余额（分，欠款为负） */
  actualBalanceCents: number;
  /** 实际 − 账面（分）；正数表示账面少记，负数表示账面多记 */
  deltaCents: number;
  note: string;
}
