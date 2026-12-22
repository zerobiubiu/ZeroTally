import { describe, expect, it } from 'vitest';
import {
  DOCK_BLOOM_CARD_HEIGHT,
  DOCK_BLOOM_COLUMNS,
  DOCK_BLOOM_COLUMN_GAP,
  DOCK_BLOOM_DIRECTION_LOCK,
  DOCK_BLOOM_DRAG_DISTANCE,
  DOCK_BLOOM_FLIP_END,
  DOCK_BLOOM_OPEN_THRESHOLD,
  DOCK_BLOOM_PADDING_BOTTOM,
  DOCK_BLOOM_PADDING_TOP,
  DOCK_BLOOM_RADIUS,
  DOCK_BLOOM_REDUCED_MOTION_DURATION,
  DOCK_BLOOM_ROW_GAP,
  DOCK_BLOOM_SHARED_OVERLAP_MIN,
  DOCK_BLOOM_SPRING,
  DOCK_BLOOM_STRIP_LEFT,
  DOCK_BLOOM_STRIP_RIGHT,
  DOCK_BLOOM_VELOCITY_THRESHOLD,
  captureDockBloomSnapshot,
  computeDockBloomContentHeight,
  computeDockBloomGeometry,
  computeDockSelectedScrollX,
  dockBackgroundOpacity,
  dockExpandOnlySpringVelocity,
  dockExpandProgressFromAnyVerticalDrag,
  dockFlipLerp,
  dockFlipProgress,
  dockFlipRectAtProgress,
  dockNonSharedOpacity,
  dockNonSharedScale,
  dockNonSharedTranslateY,
  dockProgressFromTranslationY,
  dockRowRevealProgress,
  dockRowRevealWindow,
  dockShellEdgeFadeOpacity,
  dockShellHeight,
  dockShellLeft,
  dockShellRadius,
  dockShellTop,
  dockShellWidth,
  dockSpringVelocityFromSwipe,
  dockWidthProgress,
  keypadExitOpacity,
  keypadExitProgress,
  keypadExitScale,
  remarkExitProgress,
  remarkOpacity,
  remarkTranslateY,
  resolveDockExpandOnlySnap,
  resolveDockSnap,
  todayExitOpacity,
  todayExitProgress,
  todayExitScale,
  type DockAccountLayout,
} from './record-account-expand-rules';

function buildLayouts(dockWidth: number, count: number): DockAccountLayout[] {
  const geo = computeDockBloomGeometry({
    dockWidth,
    dockHeight: 366,
    cardCount: count,
    todayWidth: 64,
    hideDateButton: false,
  });
  const step = geo.cardWidth + geo.columnGap;
  return Array.from({ length: count }, (_, index) => ({
    id: `acc-${index}`,
    x: index * step,
    width: geo.cardWidth,
  }));
}

describe('Plan A 物理与手势阈值 1:1 对齐', () => {
  it('弹簧、行程、方向锁、松手速度与进度阈值与原型一致', () => {
    expect(DOCK_BLOOM_SPRING).toEqual({
      stiffness: 190,
      damping: 25,
      mass: 1,
      overshootClamping: true,
    });
    expect(DOCK_BLOOM_DRAG_DISTANCE).toBe(175);
    expect(DOCK_BLOOM_DIRECTION_LOCK).toBe(8);
    expect(DOCK_BLOOM_OPEN_THRESHOLD).toBe(0.32);
    expect(DOCK_BLOOM_VELOCITY_THRESHOLD).toBe(420);
    expect(DOCK_BLOOM_REDUCED_MOTION_DURATION).toBe(140);
    expect(DOCK_BLOOM_STRIP_LEFT).toBe(12);
    expect(DOCK_BLOOM_STRIP_RIGHT).toBe(12);
    expect(DOCK_BLOOM_SHARED_OVERLAP_MIN).toBe(0.25);
    expect(DOCK_BLOOM_FLIP_END).toBe(0.78);
  });

  it('纵向位移方向：向上(负 Y)增加进度，向下(正 Y)减少进度；可连续打断', () => {
    expect(dockProgressFromTranslationY(0, 0, 175)).toBe(0);
    expect(dockProgressFromTranslationY(0, -87.5, 175)).toBe(0.5);
    expect(dockProgressFromTranslationY(0.4, -175, 175)).toBe(1);
    expect(dockProgressFromTranslationY(1, 87.5, 175)).toBe(0.5);
    expect(dockProgressFromTranslationY(0.8, 40, 175)).toBeCloseTo(0.57142857, 6);
    expect(dockProgressFromTranslationY(0, 500, 175)).toBe(0);
  });

  it('松手吸附：vy<-420 展开、vy>420 收起，否则 p>0.32 展开', () => {
    expect(resolveDockSnap(0, -500).open).toBe(true);
    expect(resolveDockSnap(0.9, 500).open).toBe(false);
    expect(resolveDockSnap(0.33, 0).open).toBe(true);
    expect(resolveDockSnap(0.32, 0).open).toBe(false);
    expect(resolveDockSnap(0.1, 100).open).toBe(false);
    expect(resolveDockSnap(0.9, -100).open).toBe(true);
  });

  it('弹簧初始速度 = clamp(-vy/175, -6, 6)', () => {
    expect(dockSpringVelocityFromSwipe(-175, 175)).toBe(1);
    expect(dockSpringVelocityFromSwipe(350, 175)).toBe(-2);
    expect(dockSpringVelocityFromSwipe(-2000, 175)).toBe(6);
    expect(dockSpringVelocityFromSwipe(2000, 175)).toBe(-6);
  });

  it('双向展开模式：上滑或下滑均正向推进展开，任意方向甩滑均展开', () => {
    expect(dockExpandProgressFromAnyVerticalDrag(0, -87.5, 175)).toBe(0.5);
    expect(dockExpandProgressFromAnyVerticalDrag(0, 87.5, 175)).toBe(0.5);
    expect(dockExpandProgressFromAnyVerticalDrag(0.3, 175, 175)).toBe(1);
    expect(resolveDockExpandOnlySnap(0, -500).open).toBe(true);
    expect(resolveDockExpandOnlySnap(0, 500).open).toBe(true);
    expect(resolveDockExpandOnlySnap(0.33, 0).open).toBe(true);
    expect(resolveDockExpandOnlySnap(0.32, 0).open).toBe(false);
    expect(dockExpandOnlySpringVelocity(-350, 175)).toBe(2);
    expect(dockExpandOnlySpringVelocity(350, 175)).toBe(2);
    expect(dockExpandOnlySpringVelocity(2000, 175)).toBe(6);
  });
});

describe('双向 Dock Bloom 几何与 3 列固定网格', () => {
  it('412×366 原型几何：收起 316×60 圆角 14，展开全输入区 412×366 圆角 0', () => {
    const geo = computeDockBloomGeometry({
      dockWidth: 412,
      dockHeight: 366,
      cardCount: 11,
      todayWidth: 64,
      hideDateButton: false,
    });
    expect(geo.collapsedWidth).toBe(316);
    expect(geo.collapsedHeight).toBe(60);
    expect(geo.expandedWidth).toBe(412);
    expect(geo.expandedHeight).toBe(366);
    expect(geo.rows).toBe(4);
    expect(geo.cardWidth).toBe(124);
    expect(geo.dragDistance).toBe(175);
    expect(geo.paddingX).toBe(12);
    expect(geo.paddingTop).toBe(14);
    expect(geo.paddingBottom).toBe(14);
    expect(geo.columnGap).toBe(8);
    expect(geo.rowGap).toBe(10);
    expect(DOCK_BLOOM_COLUMNS).toBe(3);
    expect(DOCK_BLOOM_COLUMN_GAP).toBe(8);
    expect(DOCK_BLOOM_RADIUS).toBe(14);
  });

  it('12 个以内账户 4 行网格内容高 298dp 完整落在一屏；13+ 超出时开启纵向滚动', () => {
    const fourRows = computeDockBloomGeometry({
      dockWidth: 412,
      dockHeight: 366,
      cardCount: 12,
      todayWidth: 64,
      hideDateButton: false,
    });
    expect(fourRows.gridContentHeight).toBe(
      DOCK_BLOOM_PADDING_TOP +
        4 * DOCK_BLOOM_CARD_HEIGHT +
        3 * DOCK_BLOOM_ROW_GAP +
        DOCK_BLOOM_PADDING_BOTTOM
    );
    expect(fourRows.gridContentHeight).toBe(298);
    expect(fourRows.canScroll).toBe(false);

    const fiveRows = computeDockBloomGeometry({
      dockWidth: 412,
      dockHeight: 366,
      cardCount: 13,
      todayWidth: 64,
      hideDateButton: false,
    });
    expect(fiveRows.rows).toBe(5);
    expect(fiveRows.gridContentHeight).toBe(368);
    expect(fiveRows.canScroll).toBe(true);
  });

  it('390dp 屏宽下 3 列卡宽约 116.7dp，满足 5 字账户名与 7 位余额零截断预算', () => {
    const geo = computeDockBloomGeometry({
      dockWidth: 390,
      dockHeight: 366,
      cardCount: 11,
      todayWidth: 64,
      hideDateButton: false,
    });
    expect(geo.cardWidth).toBeCloseTo((390 - 24 - 16) / 3, 8);
    expect(geo.cardWidth).toBeGreaterThanOrEqual(116.6);
    expect(geo.cardWidth - 14 - 24 - 6 - 3).toBeGreaterThanOrEqual(69);
  });

  it('内容高度：1–3 个账户不可滚动时至少撑满展开输入区并包含 stripTop+60，可滚动时保持 gridContentHeight', () => {
    const oneRow = computeDockBloomGeometry({
      dockWidth: 390,
      dockHeight: 366,
      cardCount: 2,
      todayWidth: 64,
      hideDateButton: false,
    });
    expect(oneRow.gridContentHeight).toBe(88);
    expect(oneRow.canScroll).toBe(false);
    const oneRowHeight = computeDockBloomContentHeight(oneRow, 56);
    expect(oneRowHeight).toBe(366);
    expect(oneRowHeight).toBeGreaterThanOrEqual(56 + oneRow.collapsedHeight);

    const smallDockOneRow = computeDockBloomGeometry({
      dockWidth: 390,
      dockHeight: 100,
      cardCount: 1,
      todayWidth: 64,
      hideDateButton: false,
    });
    expect(computeDockBloomContentHeight(smallDockOneRow, 56)).toBe(116);

    const scrollable = computeDockBloomGeometry({
      dockWidth: 390,
      dockHeight: 300,
      cardCount: 13,
      todayWidth: 64,
      hideDateButton: false,
    });
    expect(scrollable.canScroll).toBe(true);
    expect(computeDockBloomContentHeight(scrollable, 56)).toBe(
      scrollable.gridContentHeight
    );
  });

  it('隐藏日期按钮（快捷模板）时收起条左右各留 12dp', () => {
    const geo = computeDockBloomGeometry({
      dockWidth: 411,
      dockHeight: 368,
      cardCount: 4,
      todayWidth: 64,
      hideDateButton: true,
    });
    expect(geo.collapsedWidth).toBe(411 - 24);
    expect(geo.expandedWidth).toBe(411);
  });
});

describe('ExpandDockShell 双向扩张与下层退场线性曲线', () => {
  it('Shell 几何：pW=clamp(p/0.42) 先宽后高、top 向上、radius 14→0、底色 p≤0.25 显影', () => {
    expect(dockShellTop(56, 0)).toBe(56);
    expect(dockShellTop(56, 0.5)).toBe(28);
    expect(dockShellTop(56, 1)).toBe(0);
    expect(dockShellLeft(0)).toBe(12);
    expect(dockShellLeft(0.21)).toBe(6);
    expect(dockShellLeft(0.42)).toBe(0);
    expect(dockWidthProgress(0.42)).toBe(1);
    expect(dockShellWidth(316, 411, 0)).toBe(316);
    expect(dockShellWidth(316, 411, 0.42)).toBe(411);
    expect(dockShellWidth(316, 411, 1)).toBe(411);
    expect(dockShellHeight(60, 366, 0)).toBe(60);
    expect(dockShellHeight(60, 366, 0.5)).toBe(213);
    expect(dockShellHeight(60, 366, 1)).toBe(366);
    expect(dockShellRadius(0)).toBe(14);
    expect(dockShellRadius(1)).toBe(0);
    expect(dockBackgroundOpacity(0)).toBe(0);
    expect(dockBackgroundOpacity(0.125)).toBe(0.5);
    expect(dockBackgroundOpacity(0.25)).toBe(1);
  });

  it('Shell 右缘羽化遮罩 p≤0.20 保持 1，在 p∈[0.20,0.32] 线性淡出到 0', () => {
    expect(dockShellEdgeFadeOpacity(0)).toBe(1);
    expect(dockShellEdgeFadeOpacity(0.12)).toBe(1);
    expect(dockShellEdgeFadeOpacity(0.2)).toBe(1);
    expect(dockShellEdgeFadeOpacity(0.26)).toBeCloseTo(0.5, 8);
    expect(dockShellEdgeFadeOpacity(0.32)).toBe(0);
    expect(dockShellEdgeFadeOpacity(1)).toBe(0);
  });

  it('备注/金额栏 p∈[0,0.26] 上移 -10dp 并淡出（线性）', () => {
    expect(remarkExitProgress(0.13)).toBeCloseTo(0.5, 8);
    expect(remarkTranslateY(0.13)).toBeCloseTo(-5, 8);
    expect(remarkOpacity(0.13)).toBeCloseTo(0.5, 8);
    expect(remarkOpacity(0.26)).toBe(0);
    expect(remarkOpacity(1)).toBe(0);
  });

  it('「今天」按钮 p∈[0,0.22] 缩放 1→0.90 并淡出（线性）', () => {
    expect(todayExitProgress(0.11)).toBeCloseTo(0.5, 8);
    expect(todayExitScale(0.11)).toBeCloseTo(0.95, 8);
    expect(todayExitOpacity(0.11)).toBeCloseTo(0.5, 8);
    expect(todayExitScale(0.22)).toBeCloseTo(0.9, 8);
    expect(todayExitOpacity(0.22)).toBe(0);
  });

  it('数字键盘 p∈[0,0.32] 缩放 1→0.96 并淡出（线性）', () => {
    expect(keypadExitProgress(0.16)).toBeCloseTo(0.5, 8);
    expect(keypadExitScale(0.16)).toBeCloseTo(0.98, 8);
    expect(keypadExitOpacity(0.16)).toBeCloseTo(0.5, 8);
    expect(keypadExitScale(0.32)).toBeCloseTo(0.96, 8);
    expect(keypadExitOpacity(0.32)).toBe(0);
  });
});

describe('方案 A：共享卡片判定与 FLIP 坐标映射', () => {
  const geo = computeDockBloomGeometry({
    dockWidth: 390,
    dockHeight: 366,
    cardCount: 11,
    todayWidth: 64,
    hideDateButton: false,
  });
  const layouts = buildLayouts(390, 11);

  it('① scrollX=0：前 3 张卡均判定共享，起点严格位于横滑条矩形、终点落在固定 3 列槽位', () => {
    const snap = captureDockBloomSnapshot({
      layouts,
      scrollX: 0,
      geometry: geo,
      stripTop: 56,
    });
    expect(snap.scrollX).toBe(0);
    expect(snap.cards.filter((c) => c.isShared).map((c) => c.index)).toEqual([0, 1, 2]);
    for (const card of snap.cards.slice(0, 3)) {
      expect(card.startX).toBeCloseTo(card.targetX, 8);
      expect(card.startY).toBe(56);
      expect(card.targetY).toBe(14);
    }
    expect(snap.cards[0]!.targetX).toBe(12);
    expect(snap.cards[1]!.targetX).toBeCloseTo(12 + geo.cardWidth + 8, 8);
    expect(snap.cards[2]!.targetX).toBeCloseTo(12 + 2 * (geo.cardWidth + 8), 8);
    expect(snap.cards[4]!.targetY).toBeCloseTo(14 + 60 + 10, 8);
  });

  it('② 横滑中段（索引 2/3/4 类似中行/济宁/支付宝）：共享卡为 2,3,4；<25% 边缘残片过滤为非共享', () => {
    const step = geo.cardWidth + 8;
    const mid = captureDockBloomSnapshot({
      layouts,
      scrollX: 2 * step,
      geometry: geo,
      stripTop: 56,
    });
    expect(mid.cards.filter((c) => c.isShared).map((c) => c.index)).toEqual([2, 3, 4]);

    const fragmentScrollX = 12 + 5 * step - (12 + geo.collapsedWidth - 20);
    const fragment = captureDockBloomSnapshot({
      layouts,
      scrollX: fragmentScrollX,
      geometry: geo,
      stripTop: 56,
    });
    const sharedIdx = fragment.cards.filter((c) => c.isShared).map((c) => c.index);
    expect(sharedIdx).toEqual([3, 4]);
    expect(fragment.cards[2]!.isShared).toBe(false);
    expect(fragment.cards[5]!.isShared).toBe(false);
    const edgeRatio =
      (12 + geo.collapsedWidth - fragment.cards[5]!.startX) /
      fragment.cards[5]!.startW;
    expect(edgeRatio).toBeGreaterThan(0);
    expect(edgeRatio).toBeLessThan(0.25);
  });

  it('共享卡 FLIP：p_flip=clamp(p/0.78) 线性插值坐标与尺寸，p=0/0.39/0.78/1 自洽', () => {
    const snap = captureDockBloomSnapshot({
      layouts,
      scrollX: 0,
      geometry: geo,
      stripTop: 56,
    });
    const card = snap.cards[0]!;
    const start = dockFlipRectAtProgress(card, 0);
    const mid = dockFlipRectAtProgress(card, 0.39);
    const end = dockFlipRectAtProgress(card, DOCK_BLOOM_FLIP_END);
    expect(start).toEqual({
      x: card.startX,
      y: card.startY,
      width: card.startW,
      height: card.startH,
    });
    expect(end).toEqual({
      x: card.targetX,
      y: card.targetY,
      width: card.targetW,
      height: card.targetH,
    });
    expect(mid.x).toBeCloseTo((card.startX + card.targetX) / 2, 8);
    expect(mid.y).toBeCloseTo((card.startY + card.targetY) / 2, 8);
    expect(mid.width).toBeCloseTo((card.startW + card.targetW) / 2, 8);
    expect(mid.height).toBeCloseTo((card.startH + card.targetH) / 2, 8);
    expect(dockFlipProgress(0.78)).toBe(1);
    expect(dockFlipProgress(1)).toBe(1);
    expect(dockFlipLerp(10, 30, 0.39)).toBeCloseTo(20, 8);
  });

  it('③ 非共享卡按行错峰窗口延迟净空后上浮淡入：Row0[.16,.50] / Row1[.22,.58] / Row2[.28,.68] / Row3+[.34,.80]', () => {
    expect(dockRowRevealWindow(0)).toEqual([0.16, 0.5]);
    expect(dockRowRevealWindow(1)).toEqual([0.22, 0.58]);
    expect(dockRowRevealWindow(2)).toEqual([0.28, 0.68]);
    expect(dockRowRevealWindow(3)).toEqual([0.34, 0.8]);
    expect(dockRowRevealWindow(4)).toEqual([0.34, 0.8]);

    expect(dockRowRevealProgress(0.16, 0)).toBe(0);
    expect(dockNonSharedOpacity(0.16, 0)).toBe(0);
    expect(dockNonSharedTranslateY(0.16, 0)).toBe(14);
    expect(dockNonSharedScale(0.16, 0)).toBeCloseTo(0.96, 8);
    expect(dockRowRevealProgress(0.33, 0)).toBeCloseTo(0.5, 8);
    expect(dockNonSharedTranslateY(0.33, 0)).toBeCloseTo(7, 8);
    expect(dockNonSharedOpacity(0.33, 0)).toBeCloseTo(0.5, 8);
    expect(dockNonSharedScale(0.33, 0)).toBeCloseTo(0.98, 8);
    expect(dockNonSharedOpacity(0.5, 0)).toBe(1);
    expect(dockNonSharedTranslateY(0.5, 0)).toBe(0);
    expect(dockNonSharedScale(0.5, 0)).toBe(1);

    expect(dockRowRevealProgress(0.4, 1)).toBeCloseTo(0.5, 8);
    expect(dockRowRevealProgress(0.48, 2)).toBeCloseTo(0.5, 8);
    expect(dockRowRevealProgress(0.57, 3)).toBeCloseTo(0.5, 8);
    expect(dockRowRevealProgress(0.57, 4)).toBeCloseTo(0.5, 8);
    expect(dockNonSharedOpacity(0.22, 1)).toBe(0);
    expect(dockNonSharedOpacity(0.8, 4)).toBe(1);
  });

  it('④ 点选新卡：nextScrollX 使选中卡居中，用 nextScrollX 重算快照后选中卡成为共享卡且回落坐标居中', () => {
    const targetScrollX = computeDockSelectedScrollX({
      layouts,
      selectedId: 'acc-8',
      viewportWidth: geo.collapsedWidth,
      fallbackScrollX: 0,
    });
    const selected = layouts[8]!;
    const step = geo.cardWidth + 8;
    const contentWidth = 10 * step + geo.cardWidth;
    const maxScroll = Math.max(0, contentWidth - geo.collapsedWidth);
    expect(targetScrollX).toBeCloseTo(
      Math.min(maxScroll, selected.x + selected.width / 2 - geo.collapsedWidth / 2),
      8
    );
    const snap = captureDockBloomSnapshot({
      layouts,
      scrollX: targetScrollX,
      geometry: geo,
      stripTop: 56,
    });
    const selectedCard = snap.cards.find((c) => c.id === 'acc-8')!;
    expect(selectedCard.isShared).toBe(true);
    const centerX = selectedCard.startX + selectedCard.startW / 2;
    expect(centerX).toBeCloseTo(DOCK_BLOOM_STRIP_LEFT + geo.collapsedWidth / 2, 8);
    expect(snap.cards.filter((c) => c.isShared).map((c) => c.index)).toEqual([7, 8, 9]);

    const lastScrollX = computeDockSelectedScrollX({
      layouts,
      selectedId: 'acc-10',
      viewportWidth: geo.collapsedWidth,
      fallbackScrollX: 0,
    });
    expect(lastScrollX).toBeCloseTo(maxScroll, 8);
    expect(
      computeDockSelectedScrollX({
        layouts,
        selectedId: 'missing',
        viewportWidth: geo.collapsedWidth,
        fallbackScrollX: 42,
      })
    ).toBe(42);
  });

  it('收起快照保持原 scrollX 不重置：未换卡反向驱动后共享卡原路回到起点坐标', () => {
    const step = geo.cardWidth + 8;
    const scrollX = 2 * step;
    const snap = captureDockBloomSnapshot({
      layouts,
      scrollX,
      geometry: geo,
      stripTop: 56,
    });
    const shared = snap.cards.filter((c) => c.isShared);
    for (const card of shared) {
      const back = dockFlipRectAtProgress(card, 0);
      expect(back.x).toBeCloseTo(card.startX, 8);
      expect(back.y).toBe(56);
    }
    expect(snap.scrollX).toBe(scrollX);
  });
});

