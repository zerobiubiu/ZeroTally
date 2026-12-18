# 补齐展开层空白区点击收起与 1–3 账户共享卡起始内容高度

- **状态**：已执行
- **生效版本**：v2.26.1（Android versionCode 102）
- **影响范围**：仅 `ExpandDockShell` 内部内容高度与空白区点击收起；FLIP 快照、几何、弹簧、描边配色与手势均不变
- **前置文档**：修正 `docs/changes/0125-record-account-plan-a-flip-polish.md` 遗漏的空白区点击入口与短内容高度边界

## 背景

1. 路径 1 明确包含「点击空白区」收起，但 `RecordAccountDockBloom` 内只有卡片 Pressable 与宿主顶栏遮罩，卡片间隙与底部灰底空白点击无响应。
2. 1–3 个账户时 `gridContentHeight = 14 + 60 + 14 = 88dp`，小于共享卡起点 `stripTop(56) + 60 = 116dp`；`ScrollView` 内容容器仅 88dp，共享卡在 p≈0 的下半截落到内容容器之外，可能被裁切且无法命中。

## 方案

- 新增纯函数 `computeDockBloomContentHeight(geometry, stripTop)`：
  - `canScroll=true`：返回 `gridContentHeight`，空白随内容滚动；
  - `canScroll=false`：返回 `max(gridContentHeight, expandedHeight, stripTop + collapsedHeight)`，至少撑满整个展开输入区且覆盖共享卡起点底边。
- `RecordAccountDockBloom` 的 `ScrollView contentContainerStyle.height` 与内层 `View.height` 统一使用该内容高度。
- 内容层卡片下方新增透明 `Pressable`（`accessible={false}`、`disabled={!settledOpen}`、`onPress={onRequestClose}`、`StyleSheet.absoluteFill`），覆盖卡片间隙、四周内边距与底部空白；卡片 zIndex 1/10 位于其上，点击卡片仍走选卡逻辑。

## 改动文件清单

- 规则与单测：`src/features/transactions/components/record-account-expand-rules.ts`、`record-account-expand-rules.test.ts`
- 组件：`src/features/transactions/components/RecordAccountDockBloom.tsx`
- 文档与版本：`package.json`、`app.json`、`CHANGELOG.md`、`README.md`、`src/features/onboarding/rules.ts`、`docs/README.md`、`docs/changes/README.md`、`docs/design/0002-ux-interaction-guardrails.md`、`docs/changes/0126-blank-tap-close-and-content-height.md`

## 执行验证记录

- **执行环境**：Windows 11；Bun 1.4.5；Android 模拟器 AVD `ZeroTallyShot`（Android 37，1080×2400，420dpi，无头静音）。
- **验证命令与结果**
  - `bun run verify`：通过（v2.26.1 版本校验、tsc、eslint 0 错 0 警、Vitest 85 文件 / 440 用例全绿）。
  - `bun x expo prebuild --platform android --no-install && bun run build:apk`：Release APK 构建成功，aapt2/apksigner/SHA-256 校验通过（终验记录见交付）。
- **模拟器实拍**：默认单账户（1–3 账户边界）展开后点击底部灰底空白区正常收起，卡片显示完整无裁切；点击卡片仍正常选中并收起。
- **验证结论**：路径 1 空白区点击收起与短内容高度裁切问题均已修复。

## 后续验证建议

- 真机核对 1–3 账户与 13+ 账户两种边界下的空白区点击与纵向滚动协作。
