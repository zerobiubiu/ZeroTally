/** 隐私遮蔽格式化金额文本：隐藏态统一替换为 ****，避免金额泄露 */
export function maskSensitiveAmount(formatted: string, hidden: boolean): string {
  return hidden ? '****' : formatted;
}
