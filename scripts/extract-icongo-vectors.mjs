#!/usr/bin/env node
/**
 * 从已安装的 jaywcjlove/icongo 图标包（@icongo/bl、@icongo/ccp、@icongo/lg、@icongo/si）
 * 精选提取真实 SVG 矢量路径，并与本土高频金融/民生服务的双模式几何矢量图标合并，
 * 境内银行采用 iconfont 合集 23316（scripts/vendor/iconfont-23316）的全彩 logo 覆盖，
 * 生成离线静态注册表 src/shared/ui/icongo-vectors.ts（全彩 + 线框双模式，零运行期外部依赖）。
 *
 * 运行方式：node scripts/extract-icongo-vectors.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_FILE = path.join(ROOT_DIR, 'src/shared/ui/icongo-vectors.ts');

/**
 * 解析 @icongo/* ESM 编译产物中的 JSX 树为纯数据节点。
 */
function loadIcongoSvgTree(pkgName, exportName) {
  const filePath = path.join(ROOT_DIR, 'node_modules', pkgName, 'esm', `${exportName}.js`);
  if (!fs.existsSync(filePath)) {
    throw new Error(`找不到 icongo 图标文件: ${filePath}`);
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  // 将标准 ESM 的 import/export 转为可在 vm 沙箱运行的同步函数
  const body = raw
    .replace(/^import\s+[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, '')
    .replace(/export\s*\{\s*([A-Za-z0-9_$]+)\s*\};?\s*$/, 'return $1({});');

  const _extends = (...objs) => Object.assign({}, ...objs);
  const _jsx = (tag, props = {}) => ({ tag, props });
  const _jsxs = (tag, props = {}) => ({ tag, props });

  const sandbox = { _extends, _jsx, _jsxs };
  const fn = vm.runInNewContext(`(function() {\n${body}\n})`, sandbox, {
    filename: `${pkgName}/${exportName}.js`,
  });
  const tree = fn();
  if (!tree || tree.tag !== 'svg') {
    throw new Error(`解析失败，根节点不是 svg: ${pkgName}/${exportName}`);
  }
  return tree;
}

/**
 * 将 JSX SVG 子树拍平为标准 SvgVectorElement 数组（自动展开 <g> 的继承属性）。
 */
function flattenElements(node, inherited = {}, acc = []) {
  if (!node) return acc;
  if (Array.isArray(node)) {
    for (const child of node) flattenElements(child, inherited, acc);
    return acc;
  }
  if (typeof node !== 'object' || !node.tag) return acc;

  const props = node.props || {};
  const merged = {
    fill: props.fill ?? inherited.fill,
    fillRule: props.fillRule ?? inherited.fillRule,
    stroke: props.stroke ?? inherited.stroke,
    strokeWidth: props.strokeWidth ?? inherited.strokeWidth,
    strokeLinecap: props.strokeLinecap ?? inherited.strokeLinecap,
    strokeLinejoin: props.strokeLinejoin ?? inherited.strokeLinejoin,
  };

  if (node.tag === 'svg' || node.tag === 'g') {
    flattenElements(props.children, merged, acc);
    return acc;
  }

  const allowedTags = new Set(['path', 'circle', 'rect', 'ellipse', 'polygon']);
  if (!allowedTags.has(node.tag)) {
    return acc;
  }

  const el = { tag: node.tag };
  if (props.d !== undefined) el.d = String(props.d);
  if (props.cx !== undefined) el.cx = Number(props.cx);
  if (props.cy !== undefined) el.cy = Number(props.cy);
  if (props.r !== undefined) el.r = Number(props.r);
  if (props.rx !== undefined) el.rx = Number(props.rx);
  if (props.ry !== undefined) el.ry = Number(props.ry);
  if (props.x !== undefined) el.x = Number(props.x);
  if (props.y !== undefined) el.y = Number(props.y);
  if (props.width !== undefined) el.width = Number(props.width);
  if (props.height !== undefined) el.height = Number(props.height);
  if (props.points !== undefined) el.points = String(props.points);

  if (merged.fill !== undefined && merged.fill !== '') el.fill = String(merged.fill);
  if (merged.fillRule === 'evenodd' || merged.fillRule === 'nonzero') {
    el.fillRule = merged.fillRule;
  }
  if (merged.stroke !== undefined && merged.stroke !== '') el.stroke = String(merged.stroke);
  if (merged.strokeWidth !== undefined && !Number.isNaN(Number(merged.strokeWidth))) {
    el.strokeWidth = Number(merged.strokeWidth);
  }
  if (
    merged.strokeLinecap === 'butt' ||
    merged.strokeLinecap === 'round' ||
    merged.strokeLinecap === 'square'
  ) {
    el.strokeLinecap = merged.strokeLinecap;
  }
  if (
    merged.strokeLinejoin === 'miter' ||
    merged.strokeLinejoin === 'round' ||
    merged.strokeLinejoin === 'bevel'
  ) {
    el.strokeLinejoin = merged.strokeLinejoin;
  }

  acc.push(el);
  return acc;
}

/**
 * 估算路径 d 的坐标极值，用于为 @icongo/bl/*Rect 银行徽标自动计算紧凑不裁切的 viewBox。
 */
function estimatePathBounds(d) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const include = (x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [];
  let i = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;

  const readNum = () => Number(tokens[i++]);
  const isCmd = (t) => /^[a-zA-Z]$/.test(t);

  while (i < tokens.length) {
    if (isCmd(tokens[i])) {
      cmd = tokens[i++];
      if (cmd === 'Z' || cmd === 'z') {
        cx = sx;
        cy = sy;
        continue;
      }
    }
    const rel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === 'M') {
      const x = readNum() + (rel ? cx : 0);
      const y = readNum() + (rel ? cy : 0);
      cx = x;
      cy = y;
      sx = x;
      sy = y;
      include(cx, cy);
      cmd = rel ? 'l' : 'L';
    } else if (upper === 'L' || upper === 'T') {
      const x = readNum() + (rel ? cx : 0);
      const y = readNum() + (rel ? cy : 0);
      cx = x;
      cy = y;
      include(cx, cy);
    } else if (upper === 'H') {
      const x = readNum() + (rel ? cx : 0);
      cx = x;
      include(cx, cy);
    } else if (upper === 'V') {
      const y = readNum() + (rel ? cy : 0);
      cy = y;
      include(cx, cy);
    } else if (upper === 'C') {
      const x1 = readNum() + (rel ? cx : 0);
      const y1 = readNum() + (rel ? cy : 0);
      const x2 = readNum() + (rel ? cx : 0);
      const y2 = readNum() + (rel ? cy : 0);
      const x = readNum() + (rel ? cx : 0);
      const y = readNum() + (rel ? cy : 0);
      include(x1, y1);
      include(x2, y2);
      include(x, y);
      cx = x;
      cy = y;
    } else if (upper === 'S' || upper === 'Q') {
      const x1 = readNum() + (rel ? cx : 0);
      const y1 = readNum() + (rel ? cy : 0);
      const x = readNum() + (rel ? cx : 0);
      const y = readNum() + (rel ? cy : 0);
      include(x1, y1);
      include(x, y);
      cx = x;
      cy = y;
    } else if (upper === 'A') {
      const rx = Math.abs(readNum());
      const ry = Math.abs(readNum());
      readNum(); // rotation
      readNum(); // large-arc
      readNum(); // sweep
      const x = readNum() + (rel ? cx : 0);
      const y = readNum() + (rel ? cy : 0);
      include(cx, cy);
      include(x, y);
      // 仅对近似半圆的短半径弧做少量极值补偿（大半径近直线弧几乎无外凸）
      const chord = Math.hypot(x - cx, y - cy);
      const bulge = rx > chord * 2 ? 0 : Math.min(rx, ry, chord * 0.25);
      if (bulge > 0) {
        const midX = (cx + x) / 2;
        const midY = (cy + y) / 2;
        include(midX - bulge, midY - bulge);
        include(midX + bulge, midY + bulge);
      }
      cx = x;
      cy = y;
    } else {
      i++;
    }
  }

  return { minX, minY, maxX, maxY };
}

function computeSquareViewBoxFromElements(elements, fallbackViewBox, paddingRatio = 0.08) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const el of elements) {
    if (el.tag === 'path' && el.d) {
      const b = estimatePathBounds(el.d);
      if (b.minX < minX) minX = b.minX;
      if (b.minY < minY) minY = b.minY;
      if (b.maxX > maxX) maxX = b.maxX;
      if (b.maxY > maxY) maxY = b.maxY;
    }
  }

  if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) {
    return fallbackViewBox;
  }

  const w = maxX - minX;
  const h = maxY - minY;
  const side = Math.max(w, h);
  const pad = side * paddingRatio;
  const finalSide = side + pad * 2;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const vx = Math.round(cx - finalSide / 2);
  const vy = Math.round(cy - finalSide / 2);
  const vs = Math.round(finalSide);
  return `${vx} ${vy} ${vs} ${vs}`;
}

/**
 * 提取 @icongo/bl/*Rect 银行徽标：
 * - 自动剥离第 0 条白色底块（M224 0h576...），保留纯正官方多色行徽；
 * - 补齐省略 fill 的深色路径为 #111827；
 * - 自动拟合正方形紧凑 viewBox，使全彩与线框模式下银行标视觉尺度与默认图标一致。
 */
function extractBankRect(exportName) {
  return buildBankAsset(flattenElements(loadIcongoSvgTree('@icongo/bl', exportName)), exportName);
}

const IFONT_DIR = path.join(ROOT_DIR, 'scripts/vendor/iconfont-23316');
const IFONT_BANKS = JSON.parse(fs.readFileSync(path.join(IFONT_DIR, 'banks.json'), 'utf8'));

/** 读取 iconfont 银行 SVG（入库时已校验只含 path 的 d 与 fill） */
function extractIconfontBank(bank) {
  const svg = fs.readFileSync(path.join(IFONT_DIR, `${bank.iconfontId}.svg`), 'utf8');
  const elements = [...svg.matchAll(/<path d="([^"]+)"(?: fill="([^"]+)")?\/>/g)].map(
    ([, d, fill]) => ({ tag: 'path', d, ...(fill ? { fill } : {}) })
  );
  return buildBankAsset(elements, bank.label);
}

function buildBankAsset(all, exportName) {
  // 第 0 条为铺满 1024 画布的圆角底块：白色剥离，彩色底块属于官方图形则保留并满幅展示
  const first = all[0];
  const bounds = first?.tag === 'path' && first.d ? estimatePathBounds(first.d) : null;
  const isFullPlate = bounds !== null && bounds.maxX - bounds.minX >= 1000;
  const isWhiteBackdrop =
    Boolean(first?.fill) &&
    ['#FFF', '#FFFFFF'].includes(first.fill.toUpperCase()) &&
    (isFullPlate || /^M22[45]/.test(first.d));
  const emblem = (isWhiteBackdrop ? all.slice(1) : all).map((el) => ({
    ...el,
    fill: el.fill ?? '#111827',
  }));
  const isColorPlate = isFullPlate && !isWhiteBackdrop;
  if (emblem.length === 0) {
    throw new Error(`银行图标剥离底块后为空: ${exportName}`);
  }
  const colorVb = isColorPlate
    ? '0 0 1024 1024'
    : computeSquareViewBoxFromElements(emblem, '140 140 744 744', 0.06);
  const outlineEmblem = isColorPlate && emblem.length > 1 ? emblem.slice(1) : emblem;
  const outlineVb = computeSquareViewBoxFromElements(outlineEmblem, '110 110 804 804', 0.11);
  const vbSide = Number(outlineVb.split(' ')[2]) || 800;
  // 按 22px 渲染约 1.15px 视觉线宽精确归一化
  const outlineStrokeWidth = Math.max(20, Math.round(vbSide * 0.044));

  return {
    color: {
      viewBox: colorVb,
      elements: emblem,
      outlineStrategy: 'stroke-contour',
      outlineStrokeWidth,
      outlineViewBox: outlineVb,
    },
    ...(isColorPlate && emblem.length > 1
      ? {
          outline: {
            viewBox: outlineVb,
            elements: outlineEmblem,
            outlineStrategy: 'stroke-contour',
            outlineStrokeWidth,
            outlineViewBox: outlineVb,
          },
        }
      : {}),
    colorPlateBg: isColorPlate ? emblem[0].fill : '#FFFFFF',
    colorPlateBorder: !isColorPlate,
    colorPlatePadding: 0.12,
  };
}

/**
 * 提取 @icongo/si/* 单色官方品牌图标：
 * - 全彩模式：以官方品牌底色方章 + 高对比前景矢量路径渲染；
 * - 线框模式：透明无底，扩展 viewBox (-1.5 -1.5 27 27) 防边缘描边裁切。
 */
function extractSimpleIcon(exportName, colorPlateBg, glyphColor = '#FFFFFF', extra = {}) {
  const tree = loadIcongoSvgTree('@icongo/si', exportName);
  const rawElements = flattenElements(tree);
  if (rawElements.length === 0) {
    throw new Error(`SI 图标无路径: ${exportName}`);
  }
  const colorElements = rawElements.map((el) => ({
    ...el,
    fill: glyphColor,
  }));

  let outlineGraphic;
  if (extra.outlineCcp) {
    outlineGraphic = extractCcpOutline(extra.outlineCcp);
  }

  return {
    color: {
      viewBox: tree.props?.viewBox || '0 0 24 24',
      elements: colorElements,
      outlineStrategy: 'stroke-contour',
      outlineStrokeWidth: extra.outlineStrokeWidth ?? 1.25,
      outlineViewBox: extra.outlineViewBox ?? '-1.5 -1.5 27 27',
    },
    colorPlateBg,
    colorPlateBorder: extra.colorPlateBorder ?? false,
    colorPlatePadding: extra.colorPlatePadding ?? 0.18,
    ...(outlineGraphic ? { outline: outlineGraphic } : {}),
  };
}

/**
 * 提取 @icongo/ccp/*Outline 原生卡面线框图标（将 #393939 / #000 统一映射为语义前景色）。
 */
function extractCcpOutline(exportName) {
  const tree = loadIcongoSvgTree('@icongo/ccp', exportName);
  const rawElements = flattenElements(tree);
  if (rawElements.length === 0) {
    throw new Error(`CCP Outline 图标无路径: ${exportName}`);
  }
  // 把原本 780x500 的扁卡居中嵌进 780x780 正方形区域，避免在圆形/方形徽章里被压扁
  return {
    viewBox: '0 -140 780 780',
    elements: rawElements,
    outlineStrategy: 'native-outline',
  };
}

/**
 * 提取 @icongo/lg/* 多色官方品牌图标 + 可选 @icongo/si 或 @icongo/ccp/*Outline 线框版本。
 */
function extractLogoIcon(exportName, colorPlateBg, options = {}) {
  const tree = loadIcongoSvgTree('@icongo/lg', exportName);
  const rawElements = flattenElements(tree);
  if (rawElements.length === 0) {
    throw new Error(`LG 图标无路径: ${exportName}`);
  }
  const elements = rawElements.map((el) => ({
    ...el,
    fill: el.fill ?? options.defaultFill ?? '#111827',
  }));
  const rawVb = (tree.props?.viewBox || '0 0 256 256').split(/\s+/).map(Number);
  const [vx = 0, vy = 0, vw = 256, vh = 256] = rawVb;
  const side = Math.max(vw, vh);
  const sqX = Math.round(vx - (side - vw) / 2);
  const sqY = Math.round(vy - (side - vh) / 2);
  const colorViewBox = `${sqX} ${sqY} ${Math.round(side)} ${Math.round(side)}`;

  let outlineGraphic;
  if (options.outlineCcp) {
    outlineGraphic = extractCcpOutline(options.outlineCcp);
  } else if (options.outlineSi) {
    const siTree = loadIcongoSvgTree('@icongo/si', options.outlineSi);
    const siEls = flattenElements(siTree);
    outlineGraphic = {
      viewBox: '-1.5 -1.5 27 27',
      elements: siEls,
      outlineStrategy: 'stroke-contour',
      outlineStrokeWidth: options.outlineStrokeWidth ?? 1.25,
      outlineViewBox: '-1.5 -1.5 27 27',
    };
  }

  return {
    color: {
      viewBox: colorViewBox,
      elements,
      outlineStrategy: 'stroke-contour',
      outlineStrokeWidth: Math.max(8, Math.round(side * 0.045)),
      outlineViewBox: colorViewBox,
    },
    colorPlateBg,
    colorPlateBorder: options.colorPlateBorder ?? (colorPlateBg.toUpperCase() === '#FFFFFF'),
    colorPlatePadding: options.colorPlatePadding ?? 0.14,
    ...(outlineGraphic ? { outline: outlineGraphic } : {}),
  };
}

/**
 * 构建 24x24 双模式原生几何矢量图标（用于 icongo 未收录的本土消费/专户图标，零文字替代）。
 */
function createCustomDualVector(colorPlateBg, colorElements, outlineElements, options = {}) {
  return {
    color: {
      viewBox: '0 0 24 24',
      elements: colorElements,
      outlineStrategy: 'native-outline',
    },
    colorPlateBg,
    colorPlateBorder: options.colorPlateBorder ?? (colorPlateBg.toUpperCase() === '#FFFFFF'),
    colorPlatePadding: options.colorPlatePadding ?? 0.14,
    outline: {
      viewBox: '0 0 24 24',
      elements: outlineElements.map((el) => ({
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.75,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        ...el,
      })),
      outlineStrategy: 'native-outline',
    },
  };
}

// ============================================================================
// 全量精选品牌 / 银行 / 国际卡 / 消费 App / 专户矢量映射表
// ============================================================================
const ASSETS = {
  // -------------------- 通用账户（28 项 24x24 原生双模式矢量，全彩与线框一一对应） --------------------
  'general-wallet': createCustomDualVector(
    '#0D9488',
    [
      { tag: 'rect', x: 3.5, y: 6.2, width: 17, height: 12.6, rx: 2.8, fill: '#FFFFFF' },
      { tag: 'path', d: 'M5.5 6.2V5C5.5 4.2 6.2 3.6 7 3.7L17.4 5C18.1 5.1 18.6 5.6 18.6 6.2H5.5Z', fill: '#99F6E4' },
      { tag: 'rect', x: 14.2, y: 10.6, width: 6.3, height: 4, rx: 1.4, fill: '#0D9488' },
      { tag: 'circle', cx: 16.4, cy: 12.6, r: 1, fill: '#FFFFFF' },
    ],
    [
      { tag: 'rect', x: 3.5, y: 6.5, width: 17, height: 12.2, rx: 2.5 },
      { tag: 'path', d: 'M6 6.5V5.2C6 4.4 6.6 3.9 7.4 4L17 5.2C17.6 5.3 18 5.8 18 6.5' },
      { tag: 'path', d: 'M20.5 10.6H15.8C14.8 10.6 14 11.4 14 12.4V12.8C14 13.8 14.8 14.6 15.8 14.6H20.5' },
      { tag: 'circle', cx: 16.5, cy: 12.6, r: 0.7, fill: 'currentColor', stroke: 'none' },
    ]
  ),
  'general-cash': createCustomDualVector(
    '#059669',
    [
      { tag: 'rect', x: 3, y: 6.2, width: 18, height: 11.6, rx: 2.4, fill: '#FFFFFF' },
      { tag: 'circle', cx: 12, cy: 12, r: 3.1, fill: '#059669' },
      { tag: 'circle', cx: 6.2, cy: 9.2, r: 1, fill: '#A7F3D0' },
      { tag: 'circle', cx: 17.8, cy: 14.8, r: 1, fill: '#A7F3D0' },
    ],
    [
      { tag: 'rect', x: 3.2, y: 6.4, width: 17.6, height: 11.2, rx: 2.2 },
      { tag: 'circle', cx: 12, cy: 12, r: 2.8 },
      { tag: 'path', d: 'M6.4 9.2H6.5M17.5 14.8H17.6' },
    ]
  ),
  'general-card': createCustomDualVector(
    '#0284C7',
    [
      { tag: 'rect', x: 3, y: 5.8, width: 18, height: 12.4, rx: 2.6, fill: '#FFFFFF' },
      { tag: 'rect', x: 3, y: 9, width: 18, height: 2.8, fill: '#7DD3FC' },
      { tag: 'rect', x: 5.5, y: 13.8, width: 4.5, height: 2, rx: 0.9, fill: '#0284C7' },
      { tag: 'rect', x: 14.5, y: 13.8, width: 3.8, height: 2, rx: 0.9, fill: '#BAE6FD' },
    ],
    [
      { tag: 'rect', x: 3.2, y: 6, width: 17.6, height: 12, rx: 2.4 },
      { tag: 'path', d: 'M3.2 10H20.8' },
      { tag: 'path', d: 'M6.2 14.5H10.4M15.2 14.5H17.8' },
    ]
  ),
  'general-mobile-pay': createCustomDualVector(
    '#2563EB',
    [
      { tag: 'rect', x: 6.2, y: 3.2, width: 11.6, height: 17.6, rx: 2.4, fill: '#FFFFFF' },
      { tag: 'rect', x: 8, y: 5.6, width: 8, height: 11.2, rx: 1, fill: '#DBEAFE' },
      { tag: 'path', d: 'M10 11.2L11.4 12.6L14.2 9.6', fill: 'none', stroke: '#2563EB', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' },
      { tag: 'circle', cx: 12, cy: 18.6, r: 0.9, fill: '#2563EB' },
    ],
    [
      { tag: 'rect', x: 6.4, y: 3.4, width: 11.2, height: 17.2, rx: 2.2 },
      { tag: 'path', d: 'M10.2 11.2L11.5 12.5L14 9.8' },
      { tag: 'path', d: 'M10.5 17.8H13.5' },
    ]
  ),
  'general-invest': createCustomDualVector(
    '#D97706',
    [
      { tag: 'path', d: 'M4.5 17.8H19.5', fill: 'none', stroke: '#FDE68A', strokeWidth: 1.8, strokeLinecap: 'round' },
      { tag: 'path', d: 'M4.8 14.8L9.2 10.4L12.6 13.4L18.8 6.8', fill: 'none', stroke: '#FFFFFF', strokeWidth: 2.3, strokeLinecap: 'round', strokeLinejoin: 'round' },
      { tag: 'path', d: 'M14.6 6.8H18.8V11', fill: 'none', stroke: '#FFFFFF', strokeWidth: 2.3, strokeLinecap: 'round', strokeLinejoin: 'round' },
    ],
    [
      { tag: 'path', d: 'M4.5 18H19.5' },
      { tag: 'path', d: 'M4.8 14.8L9.2 10.4L12.6 13.4L18.6 7' },
      { tag: 'path', d: 'M14.8 7H18.6V10.8' },
    ]
  ),
  'general-institution': createCustomDualVector(
    '#475569',
    [
      { tag: 'rect', x: 4.5, y: 4.2, width: 10.2, height: 15.8, rx: 1.6, fill: '#FFFFFF' },
      { tag: 'path', d: 'M14.7 9.5H18.5C19.1 9.5 19.6 10 19.6 10.6V20H14.7V9.5Z', fill: '#CBD5E1' },
      { tag: 'rect', x: 6.7, y: 6.8, width: 2, height: 2, rx: 0.4, fill: '#475569' },
      { tag: 'rect', x: 10.5, y: 6.8, width: 2, height: 2, rx: 0.4, fill: '#475569' },
      { tag: 'rect', x: 6.7, y: 10.8, width: 2, height: 2, rx: 0.4, fill: '#475569' },
      { tag: 'rect', x: 10.5, y: 10.8, width: 2, height: 2, rx: 0.4, fill: '#475569' },
      { tag: 'rect', x: 8.4, y: 15.2, width: 2.6, height: 4.8, rx: 0.5, fill: '#475569' },
    ],
    [
      { tag: 'path', d: 'M4.8 19.8V5.2C4.8 4.6 5.3 4.2 5.9 4.2H13.5C14.1 4.2 14.6 4.6 14.6 5.2V19.8' },
      { tag: 'path', d: 'M14.6 9.6H18.4C19 9.6 19.4 10 19.4 10.6V19.8' },
      { tag: 'path', d: 'M3.5 19.8H20.5' },
      { tag: 'path', d: 'M7.8 7.8H8M11.4 7.8H11.6M7.8 11.4H8M11.4 11.4H11.6M9.6 19.8V16' },
    ]
  ),
  'general-bill': createCustomDualVector(
    '#EA580C',
    [
      { tag: 'path', d: 'M5.5 4.2C5.5 3.6 6 3.2 6.6 3.2H17.4C18 3.2 18.5 3.6 18.5 4.2V20.2L16.2 18.6L14.1 20.2L12 18.6L9.9 20.2L7.8 18.6L5.5 20.2V4.2Z', fill: '#FFFFFF' },
      { tag: 'path', d: 'M8.2 8H15.8M8.2 11.4H15.8M8.2 14.8H12.8', fill: 'none', stroke: '#EA580C', strokeWidth: 1.7, strokeLinecap: 'round' },
    ],
    [
      { tag: 'path', d: 'M5.8 4.2C5.8 3.7 6.2 3.4 6.8 3.4H17.2C17.8 3.4 18.2 3.7 18.2 4.2V20L16.1 18.6L14 20L12 18.6L10 20L7.9 18.6L5.8 20V4.2Z' },
      { tag: 'path', d: 'M8.5 8.2H15.5M8.5 11.6H15.5M8.5 15H12.5' },
    ]
  ),
  'general-multi': createCustomDualVector(
    '#6366F1',
    [
      { tag: 'polygon', points: '12,4.2 20,8.4 12,12.6 4,8.4', fill: '#FFFFFF' },
      { tag: 'path', d: 'M4.5 12.2L12 16.1L19.5 12.2', fill: 'none', stroke: '#C7D2FE', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' },
      { tag: 'path', d: 'M4.5 15.8L12 19.7L19.5 15.8', fill: 'none', stroke: '#E0E7FF', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' },
    ],
    [
      { tag: 'polygon', points: '12,4.4 19.6,8.4 12,12.4 4.4,8.4' },
      { tag: 'path', d: 'M4.4 12.2L12 16.2L19.6 12.2' },
      { tag: 'path', d: 'M4.4 15.8L12 19.8L19.6 15.8' },
    ]
  ),
  'general-piggy': createCustomDualVector(
    '#EC4899',
    [
      { tag: 'ellipse', cx: 11.6, cy: 13, rx: 6.6, ry: 5.1, fill: '#FFFFFF' },
      { tag: 'rect', x: 16.8, y: 11.2, width: 3.4, height: 3.4, rx: 1.2, fill: '#FBCFE8' },
      { tag: 'path', d: 'M8.2 8.2L7 5.6L10.4 7.4Z', fill: '#FFFFFF' },
      { tag: 'path', d: 'M8.2 17.5V19.6M14.8 17.5V19.6', fill: 'none', stroke: '#FFFFFF', strokeWidth: 2.1, strokeLinecap: 'round' },
      { tag: 'path', d: 'M10.2 10.6H13.4', fill: 'none', stroke: '#EC4899', strokeWidth: 1.6, strokeLinecap: 'round' },
      { tag: 'circle', cx: 15, cy: 11.6, r: 0.9, fill: '#EC4899' },
      { tag: 'circle', cx: 11.8, cy: 5.5, r: 1.7, fill: '#FDE047' },
    ],
    [
      { tag: 'path', d: 'M17.5 11.4H19.4C19.8 11.4 20.2 11.8 20.2 12.2V13.8C20.2 14.2 19.8 14.6 19.4 14.6H17.6C17.1 16.4 15.8 17.4 14.6 17.8V19.6H12.8V18.1H9.8V19.6H8V17.6C6.1 16.8 4.8 15 4.8 12.9C4.8 10.2 7.1 8 10.4 7.8L8 5.6L11.4 7.8C14.8 7.8 16.9 9.4 17.5 11.4Z' },
      { tag: 'path', d: 'M10.4 10.6H13.2' },
      { tag: 'circle', cx: 15, cy: 11.8, r: 0.7, fill: 'currentColor', stroke: 'none' },
    ]
  ),
  'general-bank': createCustomDualVector(
    '#1D4ED8',
    [
      { tag: 'polygon', points: '12,4 20.2,8.8 3.8,8.8', fill: '#FFFFFF' },
      { tag: 'rect', x: 5.4, y: 10.4, width: 2.3, height: 6.4, rx: 0.6, fill: '#DBEAFE' },
      { tag: 'rect', x: 10.85, y: 10.4, width: 2.3, height: 6.4, rx: 0.6, fill: '#DBEAFE' },
      { tag: 'rect', x: 16.3, y: 10.4, width: 2.3, height: 6.4, rx: 0.6, fill: '#DBEAFE' },
      { tag: 'rect', x: 3.6, y: 17.8, width: 16.8, height: 2.4, rx: 0.9, fill: '#FFFFFF' },
    ],
    [
      { tag: 'polygon', points: '12,4.2 19.8,8.8 4.2,8.8' },
      { tag: 'path', d: 'M6.5 9V17.6M12 9V17.6M17.5 9V17.6' },
      { tag: 'path', d: 'M3.8 17.8H20.2M3.2 20H20.8' },
    ]
  ),
  'general-safe': createCustomDualVector(
    '#334155',
    [
      { tag: 'rect', x: 4, y: 4.4, width: 16, height: 15.2, rx: 2.6, fill: '#FFFFFF' },
      { tag: 'circle', cx: 12.6, cy: 12, r: 4.1, fill: '#CBD5E1' },
      { tag: 'circle', cx: 12.6, cy: 12, r: 1.9, fill: '#334155' },
      { tag: 'path', d: 'M12.6 8.3V9.8M12.6 14.2V15.7M8.9 12H10.4M14.8 12H16.3', fill: 'none', stroke: '#334155', strokeWidth: 1.5, strokeLinecap: 'round' },
      { tag: 'rect', x: 3.2, y: 7.4, width: 2, height: 2.6, rx: 0.7, fill: '#94A3B8' },
      { tag: 'rect', x: 3.2, y: 14, width: 2, height: 2.6, rx: 0.7, fill: '#94A3B8' },
    ],
    [
      { tag: 'rect', x: 4.2, y: 4.6, width: 15.6, height: 14.8, rx: 2.4 },
      { tag: 'circle', cx: 12.4, cy: 12, r: 3.6 },
      { tag: 'circle', cx: 12.4, cy: 12, r: 1.2 },
      { tag: 'path', d: 'M3.2 8.2H4.2M3.2 15.8H4.2' },
    ]
  ),
  'general-banknotes': createCustomDualVector(
    '#10B981',
    [
      { tag: 'rect', x: 5, y: 4.8, width: 16, height: 10, rx: 2, fill: '#A7F3D0' },
      { tag: 'rect', x: 3, y: 8.6, width: 16, height: 10.6, rx: 2.2, fill: '#FFFFFF' },
      { tag: 'circle', cx: 11, cy: 13.9, r: 2.7, fill: '#10B981' },
    ],
    [
      { tag: 'path', d: 'M5.6 8.8V6.6C5.6 5.6 6.4 4.8 7.4 4.8H19C20 4.8 20.8 5.6 20.8 6.6V13.4C20.8 14.4 20 15.2 19 15.2H18.2' },
      { tag: 'rect', x: 3.2, y: 8.8, width: 15, height: 10.2, rx: 2 },
      { tag: 'circle', cx: 10.7, cy: 13.9, r: 2.4 },
    ]
  ),
  'general-chip-card': createCustomDualVector(
    '#0369A1',
    [
      { tag: 'rect', x: 3, y: 5.8, width: 18, height: 12.4, rx: 2.6, fill: '#FFFFFF' },
      { tag: 'rect', x: 5.4, y: 9.4, width: 5.4, height: 4.4, rx: 1, fill: '#F59E0B' },
      { tag: 'path', d: 'M8.1 9.4V13.8M5.4 11.6H10.8', fill: 'none', stroke: '#FEF3C7', strokeWidth: 1 },
      { tag: 'path', d: 'M14.2 10.2C15.2 11 15.2 12.8 14.2 13.6M16.5 9C18.1 10.4 18.1 13.4 16.5 14.8', fill: 'none', stroke: '#0369A1', strokeWidth: 1.6, strokeLinecap: 'round' },
    ],
    [
      { tag: 'rect', x: 3.2, y: 6, width: 17.6, height: 12, rx: 2.4 },
      { tag: 'rect', x: 5.6, y: 9.6, width: 4.8, height: 4, rx: 0.8 },
      { tag: 'path', d: 'M14 10.3C15 11.1 15 12.7 14 13.5M16.4 9.1C18 10.5 18 13.3 16.4 14.7' },
    ]
  ),
  'general-member-card': createCustomDualVector(
    '#7C3AED',
    [
      { tag: 'rect', x: 3, y: 5.6, width: 18, height: 12.8, rx: 2.6, fill: '#FFFFFF' },
      { tag: 'polygon', points: '7.5,14 6.5,9.6 9.3,11.4 12,8.5 14.7,11.4 17.5,9.6 16.5,14', fill: '#F59E0B' },
      { tag: 'rect', x: 7.4, y: 15, width: 9.2, height: 1.5, rx: 0.75, fill: '#7C3AED' },
    ],
    [
      { tag: 'rect', x: 3.2, y: 5.8, width: 17.6, height: 12.4, rx: 2.4 },
      { tag: 'path', d: 'M7.5 14.4L6.6 9.8L9.4 11.6L12 8.8L14.6 11.6L17.4 9.8L16.5 14.4H7.5Z' },
    ]
  ),
  'general-gift-card': createCustomDualVector(
    '#E11D48',
    [
      { tag: 'rect', x: 3.4, y: 7.4, width: 17.2, height: 11.4, rx: 2.4, fill: '#FFFFFF' },
      { tag: 'rect', x: 10.8, y: 7.4, width: 2.4, height: 11.4, fill: '#FDA4AF' },
      { tag: 'rect', x: 3.4, y: 11.8, width: 17.2, height: 2.4, fill: '#FDA4AF' },
      { tag: 'path', d: 'M12 7.4C10.2 5 7.4 5 7.8 7.2C8 8 10.1 7.6 12 7.4ZM12 7.4C13.8 5 16.6 5 16.2 7.2C16 8 13.9 7.6 12 7.4Z', fill: '#FEF08A' },
    ],
    [
      { tag: 'rect', x: 3.5, y: 7.6, width: 17, height: 11, rx: 2.2 },
      { tag: 'path', d: 'M12 7.6V18.6M3.5 12.4H20.5' },
      { tag: 'path', d: 'M12 7.6C10.8 5.2 8.2 5 8.2 6.8C8.2 7.5 9.8 7.6 12 7.6C14.2 7.6 15.8 7.5 15.8 6.8C15.8 5 13.2 5.2 12 7.6Z' },
    ]
  ),
  'general-loan': createCustomDualVector(
    '#B45309',
    [
      { tag: 'circle', cx: 14.2, cy: 7.4, r: 3.4, fill: '#FDE047' },
      { tag: 'path', d: 'M13.2 6.4L14.2 7.5L15.2 6.4M14.2 7.5V9M13.2 8.1H15.2', fill: 'none', stroke: '#B45309', strokeWidth: 1.2, strokeLinecap: 'round', strokeLinejoin: 'round' },
      { tag: 'path', d: 'M3.5 14.2H8.4L11.2 12.8H16.2C17.1 12.8 17.8 13.5 17.8 14.3C17.8 15.1 17.2 15.7 16.4 15.8L19.4 14.8C20.2 14.5 21 15.1 20.9 16C20.8 16.6 20.4 17 19.8 17.3L13.4 19.4C12.2 19.8 10.9 19.8 9.7 19.4L6.8 18.4H3.5V14.2Z', fill: '#FFFFFF' },
    ],
    [
      { tag: 'circle', cx: 14.2, cy: 7.4, r: 3.1 },
      { tag: 'path', d: 'M3.5 14.4H8.4L11.2 13H15.8C16.7 13 17.4 13.7 17.4 14.5C17.4 15.3 16.7 16 15.8 16H12' },
      { tag: 'path', d: 'M16.2 15.8L19.2 14.9C20 14.6 20.7 15.2 20.5 16C20.4 16.5 20 16.9 19.5 17.1L13.2 19.2C12 19.6 10.8 19.6 9.6 19.2L6.6 18.2H3.5' },
      { tag: 'path', d: 'M3.5 14.4V18.2' },
    ]
  ),
  'general-cny': createCustomDualVector(
    '#DC2626',
    [
      { tag: 'path', d: 'M7.2 5.2L12 11.4L16.8 5.2M12 11.4V19M7.2 12.4H16.8M7.2 15.8H16.8', fill: 'none', stroke: '#FFFFFF', strokeWidth: 2.3, strokeLinecap: 'round', strokeLinejoin: 'round' },
    ],
    [
      { tag: 'path', d: 'M7.2 5.2L12 11.4L16.8 5.2M12 11.4V19M7.2 12.4H16.8M7.2 15.8H16.8' },
    ]
  ),
  'general-usd': createCustomDualVector(
    '#16A34A',
    [
      { tag: 'path', d: 'M12 4.2V19.8', fill: 'none', stroke: '#BBF7D0', strokeWidth: 2, strokeLinecap: 'round' },
      { tag: 'path', d: 'M15.8 8.2C15.5 6.6 13.9 5.8 12 5.8C9.8 5.8 8.2 7 8.2 8.7C8.2 10.6 9.9 11.3 12.1 11.8C14.5 12.4 16 13.2 16 15.2C16 17.1 14.3 18.3 11.9 18.3C9.8 18.3 8.2 17.3 7.8 15.7', fill: 'none', stroke: '#FFFFFF', strokeWidth: 2.3, strokeLinecap: 'round' },
    ],
    [
      { tag: 'path', d: 'M12 4.2V19.8' },
      { tag: 'path', d: 'M15.8 8.2C15.5 6.6 13.9 5.8 12 5.8C9.8 5.8 8.2 7 8.2 8.7C8.2 10.6 9.9 11.3 12.1 11.8C14.5 12.4 16 13.2 16 15.2C16 17.1 14.3 18.3 11.9 18.3C9.8 18.3 8.2 17.3 7.8 15.7' },
    ]
  ),
  'general-eur': createCustomDualVector(
    '#2563EB',
    [
      { tag: 'path', d: 'M17.2 7.2C16 5.9 14.4 5.2 12.5 5.2C8.9 5.2 6.5 8.1 6.5 12C6.5 15.9 8.9 18.8 12.5 18.8C14.4 18.8 16 18.1 17.2 16.8', fill: 'none', stroke: '#FFFFFF', strokeWidth: 2.3, strokeLinecap: 'round' },
      { tag: 'path', d: 'M5.2 10.3H14.2M5.2 13.7H13.4', fill: 'none', stroke: '#BAE6FD', strokeWidth: 2.1, strokeLinecap: 'round' },
    ],
    [
      { tag: 'path', d: 'M17.2 7.2C16 5.9 14.4 5.2 12.5 5.2C8.9 5.2 6.5 8.1 6.5 12C6.5 15.9 8.9 18.8 12.5 18.8C14.4 18.8 16 18.1 17.2 16.8' },
      { tag: 'path', d: 'M5.2 10.3H14.2M5.2 13.7H13.4' },
    ]
  ),
  'general-jpy': createCustomDualVector(
    '#EA580C',
    [
      { tag: 'circle', cx: 12, cy: 12, r: 8.6, fill: '#FFFFFF' },
      { tag: 'path', d: 'M8.6 7.4L12 11.8L15.4 7.4M12 11.8V17M8.8 12.6H15.2M8.8 15H15.2', fill: 'none', stroke: '#EA580C', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' },
    ],
    [
      { tag: 'circle', cx: 12, cy: 12, r: 8.4 },
      { tag: 'path', d: 'M8.8 7.8L12 11.8L15.2 7.8M12 11.8V16.8M9 12.6H15M9 14.9H15' },
    ]
  ),
  'general-gbp': createCustomDualVector(
    '#7C3AED',
    [
      { tag: 'path', d: 'M16.2 7.8C15.7 6.1 14.3 5.2 12.5 5.2C10.1 5.2 8.8 6.8 8.8 9.2V14.4C8.8 16.2 8.2 17.4 7 18.5H16.8', fill: 'none', stroke: '#FFFFFF', strokeWidth: 2.3, strokeLinecap: 'round', strokeLinejoin: 'round' },
      { tag: 'path', d: 'M6.8 12.4H14.2', fill: 'none', stroke: '#DDD6FE', strokeWidth: 2.1, strokeLinecap: 'round' },
    ],
    [
      { tag: 'path', d: 'M16.2 7.8C15.7 6.1 14.3 5.2 12.5 5.2C10.1 5.2 8.8 6.8 8.8 9.2V14.4C8.8 16.2 8.2 17.4 7 18.5H16.8' },
      { tag: 'path', d: 'M6.8 12.4H14.2' },
    ]
  ),
  'general-gold': createCustomDualVector(
    '#CA8A04',
    [
      { tag: 'polygon', points: '8.2,7.2 15.8,7.2 17.2,11.4 6.8,11.4', fill: '#FEF08A' },
      { tag: 'polygon', points: '4.6,13 11.2,13 12.4,17.8 3.4,17.8', fill: '#FFFFFF' },
      { tag: 'polygon', points: '12.8,13 19.4,13 20.6,17.8 11.6,17.8', fill: '#FDE047' },
    ],
    [
      { tag: 'polygon', points: '8.4,7.4 15.6,7.4 16.8,11.4 7.2,11.4' },
      { tag: 'polygon', points: '4.8,13.2 11,13.2 12,17.6 3.8,17.6' },
      { tag: 'polygon', points: '13,13.2 19.2,13.2 20.2,17.6 12,17.6' },
    ]
  ),
  'general-stock': createCustomDualVector(
    '#E11D48',
    [
      { tag: 'rect', x: 4.5, y: 13, width: 3.2, height: 6.2, rx: 0.9, fill: '#FECDD3' },
      { tag: 'rect', x: 10.4, y: 9.8, width: 3.2, height: 9.4, rx: 0.9, fill: '#FFFFFF' },
      { tag: 'rect', x: 16.3, y: 6.4, width: 3.2, height: 12.8, rx: 0.9, fill: '#FFFFFF' },
      { tag: 'path', d: 'M5.2 9.4L10.8 6.4L13.4 7.8L18.4 4.2', fill: 'none', stroke: '#FEF08A', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' },
    ],
    [
      { tag: 'rect', x: 4.6, y: 13.2, width: 3, height: 6, rx: 0.7 },
      { tag: 'rect', x: 10.5, y: 10, width: 3, height: 9.2, rx: 0.7 },
      { tag: 'rect', x: 16.4, y: 6.6, width: 3, height: 12.6, rx: 0.7 },
      { tag: 'path', d: 'M5 9.2L10.8 6.2L13.4 7.6L18.4 4.2' },
    ]
  ),
  'general-fund': createCustomDualVector(
    '#0891B2',
    [
      { tag: 'path', d: 'M11.4 12.6V4.6C7 4.9 3.6 8.6 3.6 13C3.6 17.5 7.2 21 11.6 21C16 21 19.6 17.5 19.8 13.2H11.4V12.6Z', fill: '#FFFFFF' },
      { tag: 'path', d: 'M13.4 4.2V11H20.2C19.8 7.3 17.1 4.6 13.4 4.2Z', fill: '#A5F3FC' },
    ],
    [
      { tag: 'path', d: 'M11.4 4.6C7.1 4.9 3.8 8.5 3.8 12.8C3.8 17.3 7.4 20.6 11.8 20.6C16.1 20.6 19.5 17.3 19.8 13H11.4V4.6Z' },
      { tag: 'path', d: 'M13.6 4.4V10.8H20C19.6 7.4 17 4.8 13.6 4.4Z' },
    ]
  ),
  'general-insurance': createCustomDualVector(
    '#059669',
    [
      { tag: 'path', d: 'M12 3.2L19.4 6.2V11.8C19.4 16.3 16.3 19.7 12 21C7.7 19.7 4.6 16.3 4.6 11.8V6.2L12 3.2Z', fill: '#FFFFFF' },
      { tag: 'path', d: 'M8.8 12.2L11 14.4L15.6 9.6', fill: 'none', stroke: '#059669', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' },
    ],
    [
      { tag: 'path', d: 'M12 3.4L19.2 6.3V11.8C19.2 16.2 16.2 19.5 12 20.8C7.8 19.5 4.8 16.2 4.8 11.8V6.3L12 3.4Z' },
      { tag: 'path', d: 'M8.8 12.2L11 14.4L15.4 9.8' },
    ]
  ),
  'general-property': createCustomDualVector(
    '#0F766E',
    [
      { tag: 'path', d: 'M3.6 11.4L12 4.4L20.4 11.4H18.4V19.2C18.4 19.7 18 20.1 17.4 20.1H6.6C6 20.1 5.6 19.7 5.6 19.2V11.4H3.6Z', fill: '#FFFFFF' },
      { tag: 'rect', x: 9.8, y: 13.4, width: 4.4, height: 6.7, rx: 1, fill: '#0F766E' },
      { tag: 'circle', cx: 12, cy: 9.6, r: 1.5, fill: '#99F6E4' },
    ],
    [
      { tag: 'path', d: 'M3.8 11.2L12 4.5L20.2 11.2' },
      { tag: 'path', d: 'M6 9.8V19.4H18V9.8' },
      { tag: 'path', d: 'M9.8 19.4V14.2C9.8 13.6 10.3 13.2 10.8 13.2H13.2C13.7 13.2 14.2 13.6 14.2 14.2V19.4' },
    ]
  ),
  'general-trend': createCustomDualVector(
    '#4F46E5',
    [
      { tag: 'path', d: 'M4.2 18.4V14.2C6.4 13.6 8 11.4 10.2 11.4C12.4 11.4 13.6 13.2 15.6 11.8C17.4 10.5 18.4 7.6 19.8 6.4V18.4H4.2Z', fill: '#C7D2FE' },
      { tag: 'path', d: 'M4.2 14.2C6.4 13.6 8 11.4 10.2 11.4C12.4 11.4 13.6 13.2 15.6 11.8C17.4 10.5 18.4 7.6 19.8 6.4', fill: 'none', stroke: '#FFFFFF', strokeWidth: 2.2, strokeLinecap: 'round' },
      { tag: 'circle', cx: 19.4, cy: 6.8, r: 1.6, fill: '#FFFFFF' },
    ],
    [
      { tag: 'path', d: 'M4 18.6H20' },
      { tag: 'path', d: 'M4.4 14.4C6.5 13.8 8.1 11.4 10.2 11.4C12.3 11.4 13.5 13.2 15.5 11.8C17.3 10.5 18.3 7.8 19.6 6.6' },
      { tag: 'circle', cx: 19.4, cy: 6.8, r: 1.2 },
    ]
  ),
  'general-salary': createCustomDualVector(
    '#3B82F6',
    [
      { tag: 'path', d: 'M9 7.6V5.8C9 5 9.6 4.4 10.4 4.4H13.6C14.4 4.4 15 5 15 5.8V7.6', fill: 'none', stroke: '#DBEAFE', strokeWidth: 2, strokeLinecap: 'round' },
      { tag: 'rect', x: 3.4, y: 7.6, width: 17.2, height: 11.8, rx: 2.4, fill: '#FFFFFF' },
      { tag: 'path', d: 'M3.4 12.2H20.6', fill: 'none', stroke: '#93C5FD', strokeWidth: 1.8 },
      { tag: 'rect', x: 10.4, y: 10.8, width: 3.2, height: 2.8, rx: 0.9, fill: '#3B82F6' },
    ],
    [
      { tag: 'path', d: 'M9.2 7.6V5.8C9.2 5.1 9.8 4.6 10.4 4.6H13.6C14.2 4.6 14.8 5.1 14.8 5.8V7.6' },
      { tag: 'rect', x: 3.6, y: 7.6, width: 16.8, height: 11.6, rx: 2.2 },
      { tag: 'path', d: 'M3.6 12.2H20.4M10.8 12.2V13.8H13.2V12.2' },
    ]
  ),

  // -------------------- 电子支付与金融 App --------------------
  'wechat-pay': extractSimpleIcon('SIWechat', '#07C160', '#FFFFFF'),
  'wechat-lqt': createCustomDualVector(
    '#06AD56',
    [
      { tag: 'circle', cx: 12, cy: 12, r: 8.5, fill: '#FFFFFF' },
      { tag: 'circle', cx: 12, cy: 12, r: 5.5, fill: '#06AD56' },
      { tag: 'path', d: 'M9 13.5L11.2 11L13 12.6L15.4 9.6', fill: 'none', stroke: '#FDE047', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' },
      { tag: 'path', d: 'M13.5 9.6H15.4V11.5', fill: 'none', stroke: '#FDE047', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' },
    ],
    [
      { tag: 'circle', cx: 12, cy: 12, r: 8.5 },
      { tag: 'path', d: 'M8.5 14L11 11.2L13 13L15.8 9.8' },
      { tag: 'path', d: 'M13.6 9.8H15.8V12' },
    ]
  ),
  alipay: extractSimpleIcon('SIAlipay', '#1677FF', '#FFFFFF'),
  yuebao: createCustomDualVector(
    '#FF6A00',
    [
      { tag: 'circle', cx: 12, cy: 13, r: 7.5, fill: '#FFFFFF' },
      { tag: 'rect', x: 9.8, y: 10.8, width: 4.4, height: 4.4, rx: 0.9, fill: '#FF6A00' },
      { tag: 'path', d: 'M12 2.5L14.2 5.2H9.8Z', fill: '#FFE082' },
    ],
    [
      { tag: 'circle', cx: 12, cy: 13.2, r: 7.3 },
      { tag: 'rect', x: 9.8, y: 11, width: 4.4, height: 4.4, rx: 0.8 },
      { tag: 'path', d: 'M12 2.8V5.6M9.6 4.6L12 2.5L14.4 4.6' },
    ]
  ),
  huabei: createCustomDualVector(
    '#1677FF',
    [
      { tag: 'circle', cx: 12, cy: 7.2, r: 3.4, fill: '#FFFFFF' },
      { tag: 'circle', cx: 16.8, cy: 12, r: 3.4, fill: '#BAE6FD' },
      { tag: 'circle', cx: 12, cy: 16.8, r: 3.4, fill: '#FFFFFF' },
      { tag: 'circle', cx: 7.2, cy: 12, r: 3.4, fill: '#BAE6FD' },
      { tag: 'circle', cx: 12, cy: 12, r: 2.3, fill: '#1677FF' },
    ],
    [
      { tag: 'path', d: 'M12 4.2C14.1 4.2 15.2 6.4 13.8 8.3C15.8 7 18.8 8.1 18.8 10.6C18.8 12.6 16.9 13.8 15 13C16.4 14.8 15.3 18.2 12.8 18.6C10.9 19 9.5 17.3 10.2 15.4C8.4 16.8 5.2 15.6 5.2 13C5.2 11 7.1 9.8 9 10.6C7.6 8.8 8.7 4.2 12 4.2Z' },
      { tag: 'circle', cx: 12, cy: 11.6, r: 1.8 },
    ]
  ),
  jiebei: createCustomDualVector(
    '#2563EB',
    [
      { tag: 'path', d: 'M12 3L19.5 6.2V11.8C19.5 16.4 16.3 19.8 12 21.2C7.7 19.8 4.5 16.4 4.5 11.8V6.2L12 3Z', fill: '#FFFFFF' },
      { tag: 'path', d: 'M13.2 7.2L8.8 12.8H12L10.8 17.2L15.4 11.4H12.2L13.2 7.2Z', fill: '#2563EB' },
    ],
    [
      { tag: 'path', d: 'M12 3.2L19.2 6.2V11.8C19.2 16.1 16.1 19.4 12 20.8C7.9 19.4 4.8 16.1 4.8 11.8V6.2L12 3.2Z' },
      { tag: 'path', d: 'M13 7.8L9.5 12.4H12.2L11 16.4L14.5 11.8H11.8L13 7.8Z' },
    ]
  ),
  unionpay: extractLogoIcon('LGUnionpay', '#FFFFFF', {
    outlineCcp: 'CCPUnionpayOutline',
    colorPlateBorder: true,
    colorPlatePadding: 0.1,
  }),
  ecny: extractBankRect('BLPbcRect'),
  jd: createCustomDualVector(
    '#E1251B',
    [
      { tag: 'path', d: 'M7.2 7.5C5.2 8.2 4.2 10.5 4.8 12.8C5.2 14.3 6.5 14.5 7.4 13.4V7.5Z', fill: '#FECACA' },
      { tag: 'path', d: 'M16.8 7.5C18.8 8.2 19.8 10.5 19.2 12.8C18.8 14.3 17.5 14.5 16.6 13.4V7.5Z', fill: '#FECACA' },
      { tag: 'path', d: 'M7 9.5C7 6.5 9.2 4.8 12 4.8C14.8 4.8 17 6.5 17 9.5V14.2C17 17.2 14.8 19.2 12 19.2C9.2 19.2 7 17.2 7 14.2V9.5Z', fill: '#FFFFFF' },
      { tag: 'circle', cx: 10, cy: 11.3, r: 1.05, fill: '#E1251B' },
      { tag: 'circle', cx: 14, cy: 11.3, r: 1.05, fill: '#E1251B' },
      { tag: 'ellipse', cx: 12, cy: 14.2, rx: 1.6, ry: 1.1, fill: '#E1251B' },
      { tag: 'path', d: 'M10.4 16.2C11.3 17 12.7 17 13.6 16.2', fill: 'none', stroke: '#E1251B', strokeWidth: 1.3, strokeLinecap: 'round' },
    ],
    [
      { tag: 'path', d: 'M7.2 9.4C7.2 6.6 9.3 5 12 5C14.7 5 16.8 6.6 16.8 9.4V14.2C16.8 17 14.7 19 12 19C9.3 19 7.2 17 7.2 14.2V9.4Z' },
      { tag: 'path', d: 'M7.2 8.2C5.2 9 4.5 11.3 5.2 13.3C5.6 14.3 6.5 14.3 7.2 13.6' },
      { tag: 'path', d: 'M16.8 8.2C18.8 9 19.5 11.3 18.8 13.3C18.4 14.3 17.5 14.3 16.8 13.6' },
      { tag: 'circle', cx: 10, cy: 11.2, r: 0.7, fill: 'currentColor', stroke: 'none' },
      { tag: 'circle', cx: 14, cy: 11.2, r: 0.7, fill: 'currentColor', stroke: 'none' },
      { tag: 'path', d: 'M10.5 14.8C11.3 15.6 12.7 15.6 13.5 14.8' },
    ]
  ),
  'jd-baitiao': createCustomDualVector(
    '#C81623',
    [
      { tag: 'rect', x: 3.5, y: 6, width: 17, height: 12, rx: 2.6, fill: '#FFFFFF' },
      { tag: 'path', d: 'M3.5 10H20.5V12.6H3.5Z', fill: '#FCA5A5' },
      { tag: 'path', d: 'M13.5 14.8H17.5', fill: 'none', stroke: '#C81623', strokeWidth: 1.8, strokeLinecap: 'round' },
      { tag: 'circle', cx: 7.5, cy: 14.8, r: 1.3, fill: '#C81623' },
    ],
    [
      { tag: 'rect', x: 3.5, y: 6, width: 17, height: 12, rx: 2.4 },
      { tag: 'path', d: 'M3.5 10.2H20.5' },
      { tag: 'path', d: 'M7 14.5H10.5M14.5 14.5H17' },
    ]
  ),
  meituan: createCustomDualVector(
    '#FFC300',
    [
      { tag: 'path', d: 'M6.8 4.4C8.4 4.2 10.2 6.8 10.8 9.2H8.2C6.8 7.6 5.8 4.6 6.8 4.4Z', fill: '#1F2937' },
      { tag: 'path', d: 'M17.2 4.4C15.6 4.2 13.8 6.8 13.2 9.2H15.8C17.2 7.6 18.2 4.6 17.2 4.4Z', fill: '#1F2937' },
      { tag: 'ellipse', cx: 12, cy: 13.8, rx: 6.4, ry: 5.2, fill: '#1F2937' },
      { tag: 'circle', cx: 9.7, cy: 13.1, r: 1, fill: '#FFC300' },
      { tag: 'circle', cx: 14.3, cy: 13.1, r: 1, fill: '#FFC300' },
      { tag: 'path', d: 'M9.8 15.6C11 16.6 13 16.6 14.2 15.6', fill: 'none', stroke: '#FFC300', strokeWidth: 1.4, strokeLinecap: 'round' },
    ],
    [
      { tag: 'path', d: 'M9.4 9.4C8.8 6.8 7.5 4.4 6.5 4.7C5.6 5 6.4 8 7.8 10' },
      { tag: 'path', d: 'M14.6 9.4C15.2 6.8 16.5 4.4 17.5 4.7C18.4 5 17.6 8 16.2 10' },
      { tag: 'ellipse', cx: 12, cy: 14, rx: 6.2, ry: 5 },
      { tag: 'circle', cx: 9.8, cy: 13.4, r: 0.7, fill: 'currentColor', stroke: 'none' },
      { tag: 'circle', cx: 14.2, cy: 13.4, r: 0.7, fill: 'currentColor', stroke: 'none' },
      { tag: 'path', d: 'M10 15.8C11.1 16.7 12.9 16.7 14 15.8' },
    ]
  ),
  'meituan-pay': createCustomDualVector(
    '#FF9800',
    [
      { tag: 'path', d: 'M14.8 4.8C10.5 5 7.2 8.6 7.5 12.9C7.8 17 11.4 20 15.6 19.6C17.1 19.5 18.4 18.9 19.4 18C16.2 18.3 13.2 16 12.8 12.7C12.4 9.7 14.2 6.8 16.9 5.5C16.2 5 15.5 4.8 14.8 4.8Z', fill: '#FFFFFF' },
      { tag: 'path', d: 'M17.5 7.2L18.2 9L20 9.7L18.2 10.4L17.5 12.2L16.8 10.4L15 9.7L16.8 9Z', fill: '#FEF08A' },
    ],
    [
      { tag: 'path', d: 'M15.6 5.2C11.2 4.8 7.4 8.2 7.4 12.5C7.4 16.6 10.8 19.8 15 19.8C16.7 19.8 18.3 19.1 19.4 18C15.9 18.2 12.8 15.6 12.6 12.1C12.4 9.2 14.1 6.6 16.6 5.4' },
      { tag: 'path', d: 'M17.5 7.2V10.8M15.7 9H19.3' },
    ]
  ),
  douyin: extractLogoIcon('LGTiktokIcon', '#161823', {
    outlineSi: 'SITiktok',
    colorPlateBorder: false,
    colorPlatePadding: 0.16,
  }),
  kuaishou: extractSimpleIcon('SIKuaishou', '#FF4906', '#FFFFFF'),
  pdd: createCustomDualVector(
    '#E02E24',
    [
      { tag: 'path', d: 'M12 19.6C12 19.6 4.8 15 4.8 9.8C4.8 7.1 6.9 5.2 9.3 5.2C10.8 5.2 11.7 6 12 6.8C12.3 6 13.2 5.2 14.7 5.2C17.1 5.2 19.2 7.1 19.2 9.8C19.2 15 12 19.6 12 19.6Z', fill: '#FFFFFF' },
      { tag: 'circle', cx: 9.8, cy: 10.5, r: 2, fill: '#E02E24' },
      { tag: 'circle', cx: 14.2, cy: 10.5, r: 2, fill: '#FCA5A5' },
    ],
    [
      { tag: 'path', d: 'M12 19.2C12 19.2 5 14.8 5 9.8C5 7.3 7 5.4 9.3 5.4C10.7 5.4 11.6 6.2 12 7.1C12.4 6.2 13.3 5.4 14.7 5.4C17 5.4 19 7.3 19 9.8C19 14.8 12 19.2 12 19.2Z' },
      { tag: 'path', d: 'M9.5 11.2H14.5M12 8.7V13.7' },
    ]
  ),
  taobao: extractSimpleIcon('SITaobao', '#FF5000', '#FFFFFF'),
  'qq-pay': extractSimpleIcon('SITencentqq', '#12B7F5', '#FFFFFF'),
  'apple-pay': extractSimpleIcon('SIApplepay', '#18181B', '#FFFFFF'),
  'huawei-pay': extractSimpleIcon('SIHuawei', '#CF0A2C', '#FFFFFF'),
  'mi-pay': extractSimpleIcon('SIXiaomi', '#FF6900', '#FFFFFF'),
  bestpay: createCustomDualVector(
    '#E60012',
    [
      { tag: 'path', d: 'M4.5 14.8C7.2 8.2 13.8 5.4 19.5 6.8C15.8 9.2 13.2 11.8 11.2 15.8C8.8 15.5 6.4 15.2 4.5 14.8Z', fill: '#FFFFFF' },
      { tag: 'path', d: 'M8.8 17.8C11.4 13.6 15.4 11.4 19.5 11.8C16.8 14.6 14.2 17.2 11.4 19.2C10.2 18.8 9.4 18.3 8.8 17.8Z', fill: '#FDBA74' },
    ],
    [
      { tag: 'path', d: 'M4.5 14.6C7.2 8.4 13.6 5.6 19.4 6.8C15.8 9.2 13.2 11.8 11.2 15.4C8.8 15.2 6.5 15 4.5 14.6Z' },
      { tag: 'path', d: 'M9.2 18C12 14.4 15.6 12.2 19.4 12.4C16.8 15.2 14.2 17.6 11.5 19.2' },
    ]
  ),
  'google-pay': extractSimpleIcon('SIGooglepay', '#1A73E8', '#FFFFFF'),
  'amazon-pay': extractSimpleIcon('SIAmazonpay', '#232F3E', '#FF9900'),
  paypal: extractLogoIcon('LGPaypal', '#FFFFFF', {
    outlineSi: 'SIPaypal',
    colorPlateBorder: true,
    colorPlatePadding: 0.16,
  }),
  stripe: extractSimpleIcon('SIStripe', '#635BFF', '#FFFFFF'),
  wise: extractSimpleIcon('SIWise', '#9FE870', '#163300'),
  revolut: extractSimpleIcon('SIRevolut', '#191C1F', '#FFFFFF'),

  // -------------------- 国内商业银行（统一由底部 iconfont-23316 219 家银行写入；仅保留微众/网商原生双模式矢量） --------------------
  'bank-webank': createCustomDualVector(
    '#0052D9',
    [
      { tag: 'path', d: 'M4.4 7.5L7.8 16.8L10.8 10.6L13.8 16.8L17.2 7.5', fill: 'none', stroke: '#FFFFFF', strokeWidth: 2.3, strokeLinecap: 'round', strokeLinejoin: 'round' },
      { tag: 'circle', cx: 18.8, cy: 15.8, r: 2, fill: '#38BDF8' },
    ],
    [
      { tag: 'path', d: 'M4.5 7.5L7.9 16.8L11.2 10.4L14.5 16.8L17.9 7.5' },
      { tag: 'circle', cx: 19.2, cy: 15.8, r: 1.4 },
    ]
  ),
  'bank-mybank': createCustomDualVector(
    '#00A6A0',
    [
      { tag: 'polygon', points: '12,3.5 19.2,7.8 19.2,16.2 12,20.5 4.8,16.2 4.8,7.8', fill: '#FFFFFF' },
      { tag: 'polygon', points: '12,7.4 15.8,9.6 15.8,14.4 12,16.6 8.2,14.4 8.2,9.6', fill: '#00A6A0' },
      { tag: 'circle', cx: 12, cy: 12, r: 1.6, fill: '#99F6E4' },
    ],
    [
      { tag: 'polygon', points: '12,3.8 19,7.9 19,16.1 12,20.2 5,16.1 5,7.9' },
      { tag: 'polygon', points: '12,8.2 15.2,10.1 15.2,13.9 12,15.8 8.8,13.9 8.8,10.1' },
    ]
  ),

  // -------------------- 国际卡组织与外资银行 --------------------
  visa: extractSimpleIcon('SIVisa', '#1A1F71', '#FFFFFF', {
    outlineCcp: 'CCPVisaOutline',
  }),
  mastercard: extractLogoIcon('LGMastercard', '#FFFFFF', {
    outlineCcp: 'CCPMastercardOutline',
    colorPlateBorder: true,
    colorPlatePadding: 0.12,
  }),
  amex: extractSimpleIcon('SIAmericanexpress', '#006FCF', '#FFFFFF', {
    outlineCcp: 'CCPAmexOutline',
  }),
  jcb: extractSimpleIcon('SIJcb', '#0E4C96', '#FFFFFF', {
    outlineCcp: 'CCPJcbOutline',
  }),
  discover: extractSimpleIcon('SIDiscover', '#EA580C', '#FFFFFF', {
    outlineCcp: 'CCPDiscoverOutline',
  }),
  'bank-hsbc': extractBankRect('BLHsbcRect'),
  'bank-sc': extractBankRect('BLScRect'),
  'bank-citi': extractBankRect('BLCitibankRect'),
  'bank-dbs': extractBankRect('BLDbsRect'),
  'bank-hangseng': extractBankRect('BLHangsengRect'),
  'bank-boa': extractBankRect('BLBankofamericaRect'),
  'bank-jpmorgan': extractSimpleIcon('SIChase', '#117ACA', '#FFFFFF'),
  'bank-ubs': extractBankRect('BLUbsRect'),
  bitcoin: extractSimpleIcon('SIBitcoin', '#F7931A', '#FFFFFF'),
  ethereum: extractLogoIcon('LGEthereumColor', '#FFFFFF', {
    outlineSi: 'SIEthereum',
    colorPlateBorder: true,
    colorPlatePadding: 0.14,
  }),

  // -------------------- 民生专户与投资专户（24x24 原生双模式矢量，零文字） --------------------
  medicare: createCustomDualVector(
    '#0284C7',
    [
      { tag: 'path', d: 'M12 3.2L19.2 6.2V11.8C19.2 16.2 16.1 19.5 12 20.9C7.9 19.5 4.8 16.2 4.8 11.8V6.2L12 3.2Z', fill: '#FFFFFF' },
      { tag: 'path', d: 'M10.7 8.4H13.3V10.7H15.6V13.3H13.3V15.6H10.7V13.3H8.4V10.7H10.7V8.4Z', fill: '#0284C7' },
    ],
    [
      { tag: 'path', d: 'M12 3.2L19.2 6.2V11.8C19.2 16.2 16.1 19.5 12 20.9C7.9 19.5 4.8 16.2 4.8 11.8V6.2L12 3.2Z' },
      { tag: 'path', d: 'M12 8.8V15.2M8.8 12H15.2' },
    ]
  ),
  'social-security': createCustomDualVector(
    '#0369A1',
    [
      { tag: 'rect', x: 3.2, y: 5.5, width: 17.6, height: 13, rx: 2.5, fill: '#FFFFFF' },
      { tag: 'circle', cx: 8.6, cy: 10.6, r: 2, fill: '#0369A1' },
      { tag: 'path', d: 'M5.8 15.6C6.2 13.8 7.3 13 8.6 13C9.9 13 11 13.8 11.4 15.6', fill: '#0369A1' },
      { tag: 'path', d: 'M13.4 9.8H18M13.4 12.8H17.2M13.4 15.4H16', fill: 'none', stroke: '#0284C7', strokeWidth: 1.5, strokeLinecap: 'round' },
    ],
    [
      { tag: 'rect', x: 3.2, y: 5.5, width: 17.6, height: 13, rx: 2.4 },
      { tag: 'circle', cx: 8.6, cy: 10.5, r: 1.8 },
      { tag: 'path', d: 'M6 15.4C6.5 14 7.5 13.3 8.6 13.3C9.7 13.3 10.7 14 11.2 15.4' },
      { tag: 'path', d: 'M13.8 10H17.8M13.8 13.2H17' },
    ]
  ),
  'housing-fund': createCustomDualVector(
    '#0D9488',
    [
      { tag: 'path', d: 'M4 11.5L12 4.5L20 11.5V19C20 19.6 19.5 20 19 20H5C4.5 20 4 19.6 4 19V11.5Z', fill: '#FFFFFF' },
      { tag: 'circle', cx: 12, cy: 14.2, r: 3.2, fill: '#0D9488' },
      { tag: 'rect', x: 11, y: 13.2, width: 2, height: 2, rx: 0.4, fill: '#99F6E4' },
    ],
    [
      { tag: 'path', d: 'M4 11.2L12 4.5L20 11.2' },
      { tag: 'path', d: 'M6 10V19H18V10' },
      { tag: 'circle', cx: 12, cy: 14.2, r: 2.4 },
    ]
  ),
  securities: createCustomDualVector(
    '#FFFFFF',
    [
      { tag: 'path', d: 'M7 5.5V18.5', fill: 'none', stroke: '#DC2626', strokeWidth: 1.6, strokeLinecap: 'round' },
      { tag: 'rect', x: 5.2, y: 8.5, width: 3.6, height: 7, rx: 0.9, fill: '#DC2626' },
      { tag: 'path', d: 'M12.5 8V19', fill: 'none', stroke: '#16A34A', strokeWidth: 1.6, strokeLinecap: 'round' },
      { tag: 'rect', x: 10.7, y: 11, width: 3.6, height: 5.2, rx: 0.9, fill: '#16A34A' },
      { tag: 'path', d: 'M18 4.5V15.5', fill: 'none', stroke: '#DC2626', strokeWidth: 1.6, strokeLinecap: 'round' },
      { tag: 'rect', x: 16.2, y: 6.8, width: 3.6, height: 6.2, rx: 0.9, fill: '#DC2626' },
    ],
    [
      { tag: 'path', d: 'M7 5V8.5M7 15.5V19' },
      { tag: 'rect', x: 5.4, y: 8.5, width: 3.2, height: 7, rx: 0.7 },
      { tag: 'path', d: 'M12.5 7.5V11M12.5 16V19' },
      { tag: 'rect', x: 10.9, y: 11, width: 3.2, height: 5, rx: 0.7 },
      { tag: 'path', d: 'M18 4.5V7M18 13V16.5' },
      { tag: 'rect', x: 16.4, y: 7, width: 3.2, height: 6, rx: 0.7 },
    ],
    { colorPlateBorder: true }
  ),
  'fund-account': createCustomDualVector(
    '#D97706',
    [
      { tag: 'ellipse', cx: 9.5, cy: 16.5, rx: 4.8, ry: 2.1, fill: '#FDE68A' },
      { tag: 'ellipse', cx: 9.5, cy: 13.5, rx: 4.8, ry: 2.1, fill: '#FFFFFF' },
      { tag: 'ellipse', cx: 9.5, cy: 10.5, rx: 4.8, ry: 2.1, fill: '#FEF3C7' },
      { tag: 'path', d: 'M14 14L19.5 7.5M16.2 7.5H19.5V10.8', fill: 'none', stroke: '#FFFFFF', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' },
    ],
    [
      { tag: 'ellipse', cx: 9.5, cy: 10.5, rx: 4.5, ry: 2 },
      { tag: 'path', d: 'M5 10.5V16.5C5 17.6 7 18.5 9.5 18.5C12 18.5 14 17.6 14 16.5V10.5' },
      { tag: 'path', d: 'M5 13.5C5 14.6 7 15.5 9.5 15.5C12 15.5 14 14.6 14 13.5' },
      { tag: 'path', d: 'M15.5 12.2L19.5 7.5M16.5 7.5H19.5V10.5' },
    ]
  ),
  'campus-card': createCustomDualVector(
    '#2563EB',
    [
      { tag: 'polygon', points: '12,5.5 21,10 12,14.5 3,10', fill: '#FFFFFF' },
      { tag: 'path', d: 'M7 12.6V16.5C7 17.6 9.2 18.8 12 18.8C14.8 18.8 17 17.6 17 16.5V12.6L12 15.1L7 12.6Z', fill: '#BFDBFE' },
      { tag: 'path', d: 'M19.5 10.8V16.2', fill: 'none', stroke: '#FFFFFF', strokeWidth: 1.6, strokeLinecap: 'round' },
    ],
    [
      { tag: 'polygon', points: '12,5.5 20.5,9.8 12,14.2 3.5,9.8' },
      { tag: 'path', d: 'M7 11.8V16.2C7 17.4 9.2 18.5 12 18.5C14.8 18.5 17 17.4 17 16.2V11.8' },
      { tag: 'path', d: 'M19.5 10.5V15.8' },
    ]
  ),
  'transit-card': createCustomDualVector(
    '#059669',
    [
      { tag: 'rect', x: 3.5, y: 6, width: 17, height: 12, rx: 2.6, fill: '#FFFFFF' },
      { tag: 'path', d: 'M9 9.2C10.8 10.8 10.8 13.2 9 14.8', fill: 'none', stroke: '#059669', strokeWidth: 1.8, strokeLinecap: 'round' },
      { tag: 'path', d: 'M12 8C14.5 10.3 14.5 13.7 12 16', fill: 'none', stroke: '#059669', strokeWidth: 1.8, strokeLinecap: 'round' },
      { tag: 'path', d: 'M15 6.9C18.2 9.8 18.2 14.2 15 17.1', fill: 'none', stroke: '#34D399', strokeWidth: 1.8, strokeLinecap: 'round' },
    ],
    [
      { tag: 'rect', x: 3.5, y: 6, width: 17, height: 12, rx: 2.4 },
      { tag: 'path', d: 'M9.2 9.8C10.6 11 10.6 13 9.2 14.2' },
      { tag: 'path', d: 'M12.2 8.6C14.3 10.5 14.3 13.5 12.2 15.4' },
      { tag: 'path', d: 'M15.2 7.6C17.8 10 17.8 14 15.2 16.4' },
    ]
  ),

  // -------------------- 商业消费、内容与数字服务 App --------------------
  eleme: createCustomDualVector(
    '#0097FF',
    [
      { tag: 'circle', cx: 12, cy: 12, r: 8.2, fill: 'none', stroke: '#FFFFFF', strokeWidth: 2.3 },
      { tag: 'path', d: 'M7.6 12.2L15.4 9.5C15.9 11.4 15 14.6 12 15.2C9.8 15.6 8.2 14.3 7.6 12.2Z', fill: '#FFFFFF' },
    ],
    [
      { tag: 'circle', cx: 12, cy: 12, r: 8.2 },
      { tag: 'path', d: 'M7.5 12.8L15.6 9.8C15.1 7.8 13.2 7 11.2 7.4C8.8 7.9 7.2 10.2 7.5 12.8C7.9 15.3 10.2 16.7 12.8 16.2C14.1 15.9 15.1 15.2 15.7 14.3' },
    ]
  ),
  didi: createCustomDualVector(
    '#FF7700',
    [
      { tag: 'path', d: 'M5.2 8.2H15.5V10.6H8.2V12.2C8.2 14.5 10 16.2 12.2 16.2C14.5 16.2 16.2 14.5 16.2 12.2V11.8H19V12.2C19 16.1 16 19 12.2 19C8.3 19 5.2 16.1 5.2 12.2V8.2Z', fill: '#FFFFFF' },
    ],
    [
      { tag: 'path', d: 'M5.5 8.5H15.5M5.5 8.5V12.2C5.5 15.9 8.5 18.8 12.2 18.8C15.9 18.8 18.8 15.9 18.8 12.2V11.5' },
      { tag: 'path', d: 'M8.8 11.8C8.8 14 10.3 15.5 12.2 15.5C14.1 15.5 15.5 14 15.5 11.8' },
    ]
  ),
  xiaohongshu: createCustomDualVector(
    '#FF2442',
    [
      { tag: 'path', d: 'M4.5 7.2C6.8 6.4 9.8 6.8 12 8.2C14.2 6.8 17.2 6.4 19.5 7.2V17.8C17.2 17 14.2 17.4 12 18.8C9.8 17.4 6.8 17 4.5 17.8V7.2Z', fill: '#FFFFFF' },
      { tag: 'path', d: 'M12 8.2V18.8', fill: 'none', stroke: '#FF2442', strokeWidth: 1.5 },
      { tag: 'path', d: 'M16.2 4.2L16.7 5.5L18 6L16.7 6.5L16.2 7.8L15.7 6.5L14.4 6L15.7 5.5Z', fill: '#FECDD3' },
    ],
    [
      { tag: 'path', d: 'M4.5 7.2C6.8 6.4 9.8 6.8 12 8.2C14.2 6.8 17.2 6.4 19.5 7.2V17.6C17.2 16.8 14.2 17.2 12 18.6C9.8 17.2 6.8 16.8 4.5 17.6V7.2Z' },
      { tag: 'path', d: 'M12 8.2V18.6' },
      { tag: 'path', d: 'M16.2 3.8V6.2M15 5H17.4' },
    ]
  ),
  bilibili: extractSimpleIcon('SIBilibili', '#FB7299', '#FFFFFF'),
  weibo: extractSimpleIcon('SISinaweibo', '#E6162D', '#FFFFFF'),
  zhihu: extractSimpleIcon('SIZhihu', '#0066FF', '#FFFFFF'),
  baidu: extractSimpleIcon('SIBaidu', '#2932E1', '#FFFFFF'),
  dingtalk: createCustomDualVector(
    '#007FFF',
    [
      { tag: 'path', d: 'M5.5 6.8L18.5 10.6C17.6 12.6 15.8 13.7 13.6 13.8L15.2 15L11.2 19.6L11.8 15.6L9.4 15.4C7.2 14.4 5.8 11.4 5.5 6.8Z', fill: '#FFFFFF' },
    ],
    [
      { tag: 'path', d: 'M5.5 6.8L18.5 10.4C17.6 12.3 15.9 13.4 13.8 13.6L15.2 14.8L11.3 19.4L11.9 15.5L9.5 15.2C7.3 14.2 5.9 11.3 5.5 6.8Z' },
    ]
  ),
  luckin: createCustomDualVector(
    '#0022AB',
    [
      { tag: 'path', d: 'M9 9.5L7.4 5.2L10.3 7.4M15 9.5L16.6 5.2L13.7 7.4M6.5 6.8L8.4 8.2M17.5 6.8L15.6 8.2', fill: 'none', stroke: '#FFFFFF', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' },
      { tag: 'path', d: 'M8.4 10.2C8.4 9.2 10 8.5 12 8.5C14 8.5 15.6 9.2 15.6 10.2L14.4 16.5C14 18 13.1 19 12 19C10.9 19 10 18 9.6 16.5L8.4 10.2Z', fill: '#FFFFFF' },
      { tag: 'circle', cx: 12, cy: 16.6, r: 1, fill: '#0022AB' },
    ],
    [
      { tag: 'path', d: 'M9.2 9.2L7.4 5L10.2 7.2M14.8 9.2L16.6 5L13.8 7.2' },
      { tag: 'path', d: 'M8.5 10.2C8.5 9.2 10.1 8.6 12 8.6C13.9 8.6 15.5 9.2 15.5 10.2L14.3 16.4C13.9 17.9 13 18.8 12 18.8C11 18.8 10.1 17.9 9.7 16.4L8.5 10.2Z' },
    ]
  ),
  hema: createCustomDualVector(
    '#00A8FF',
    [
      { tag: 'circle', cx: 7.4, cy: 7.2, r: 2.1, fill: '#FFFFFF' },
      { tag: 'circle', cx: 16.6, cy: 7.2, r: 2.1, fill: '#FFFFFF' },
      { tag: 'rect', x: 4.8, y: 7.6, width: 14.4, height: 11.4, rx: 5.2, fill: '#FFFFFF' },
      { tag: 'circle', cx: 9.4, cy: 11.2, r: 1, fill: '#00A8FF' },
      { tag: 'circle', cx: 14.6, cy: 11.2, r: 1, fill: '#00A8FF' },
      { tag: 'rect', x: 7.4, y: 13.6, width: 9.2, height: 4, rx: 2, fill: '#BAE6FD' },
      { tag: 'circle', cx: 10.2, cy: 15.6, r: 0.85, fill: '#00A8FF' },
      { tag: 'circle', cx: 13.8, cy: 15.6, r: 0.85, fill: '#00A8FF' },
    ],
    [
      { tag: 'circle', cx: 7.4, cy: 7.4, r: 1.8 },
      { tag: 'circle', cx: 16.6, cy: 7.4, r: 1.8 },
      { tag: 'rect', x: 5, y: 8, width: 14, height: 10.8, rx: 4.8 },
      { tag: 'rect', x: 7.6, y: 13.6, width: 8.8, height: 3.6, rx: 1.8 },
      { tag: 'circle', cx: 9.5, cy: 11.2, r: 0.7, fill: 'currentColor', stroke: 'none' },
      { tag: 'circle', cx: 14.5, cy: 11.2, r: 0.7, fill: 'currentColor', stroke: 'none' },
    ]
  ),
  'netease-music': createCustomDualVector(
    '#C20C0C',
    [
      { tag: 'path', d: 'M13.2 5.2V14.4C13.2 16 11.8 17.2 10.2 17C8.8 16.8 7.8 15.6 8 14.2C8.2 12.8 9.6 12 11 12.2', fill: 'none', stroke: '#FFFFFF', strokeWidth: 2, strokeLinecap: 'round' },
      { tag: 'path', d: 'M13.2 5.6C15.8 5.6 18 7.8 18 10.6C18 14.4 15.2 18.6 11 19C7.4 19.3 4.8 16.8 4.8 13.4C4.8 10.6 6.8 8.4 9.6 8', fill: 'none', stroke: '#FFFFFF', strokeWidth: 1.9, strokeLinecap: 'round' },
    ],
    [
      { tag: 'path', d: 'M13.2 5.2V14.4C13.2 15.9 11.8 17 10.3 16.8C8.9 16.6 8 15.5 8.2 14.2C8.4 13 9.7 12.2 11 12.4' },
      { tag: 'path', d: 'M13.2 5.6C15.8 5.6 18 7.8 18 10.6C18 14.4 15.2 18.4 11 18.8C7.4 19.1 4.8 16.7 4.8 13.4C4.8 10.6 6.8 8.5 9.6 8.1' },
    ]
  ),
  'ai-service': extractSimpleIcon('SIOpenai', '#10A37F', '#FFFFFF'),
  trip: extractSimpleIcon('SITripdotcom', '#287DFA', '#FFFFFF'),
  starbucks: extractSimpleIcon('SIStarbucks', '#00704A', '#FFFFFF'),
  mcdonalds: extractSimpleIcon('SIMcdonalds', '#DA291C', '#FFC72C'),
  kfc: extractSimpleIcon('SIKfc', '#E4002B', '#FFFFFF'),
  apple: extractSimpleIcon('SIApple', '#1F2937', '#FFFFFF'),
  google: extractLogoIcon('LGGoogleIcon', '#FFFFFF', {
    outlineSi: 'SIGoogle',
    colorPlateBorder: true,
    colorPlatePadding: 0.16,
  }),
  microsoft: extractSimpleIcon('SIMicrosoft', '#0078D4', '#FFFFFF'),
  amazon: extractSimpleIcon('SIAmazon', '#FF9900', '#111827'),
  netflix: extractSimpleIcon('SINetflix', '#E50914', '#FFFFFF'),
  spotify: extractLogoIcon('LGSpotifyIcon', '#FFFFFF', {
    outlineSi: 'SISpotify',
    colorPlateBorder: true,
    colorPlatePadding: 0.14,
  }),
  youtube: extractLogoIcon('LGYoutubeIcon', '#FFFFFF', {
    outlineSi: 'SIYoutube',
    colorPlateBorder: true,
    colorPlatePadding: 0.14,
  }),
  steam: extractSimpleIcon('SISteam', '#1B2838', '#FFFFFF'),
  playstation: extractSimpleIcon('SIPlaystation', '#003791', '#FFFFFF'),
  xbox: extractSimpleIcon('SIXbox', '#107C10', '#FFFFFF'),
  switch: extractSimpleIcon('SINintendoswitch', '#E60012', '#FFFFFF'),
  discord: extractLogoIcon('LGDiscordIcon', '#FFFFFF', {
    outlineSi: 'SIDiscord',
    colorPlateBorder: true,
    colorPlatePadding: 0.14,
  }),
  github: extractSimpleIcon('SIGithub', '#24292F', '#FFFFFF'),
  dropbox: extractLogoIcon('LGDropbox', '#FFFFFF', {
    outlineSi: 'SIDropbox',
    colorPlateBorder: true,
    colorPlatePadding: 0.14,
  }),
  uber: extractSimpleIcon('SIUber', '#111827', '#FFFFFF'),
  airbnb: extractLogoIcon('LGAirbnbIcon', '#FFFFFF', {
    outlineSi: 'SIAirbnb',
    colorPlateBorder: true,
    colorPlatePadding: 0.16,
  }),
  notion: extractSimpleIcon('SINotion', '#18181B', '#FFFFFF'),
  figma: extractLogoIcon('LGFigma', '#1E1E1E', {
    outlineSi: 'SIFigma',
    colorPlateBorder: false,
    colorPlatePadding: 0.16,
  }),
  tesla: extractSimpleIcon('SITesla', '#CC0000', '#FFFFFF'),
};

for (const bank of IFONT_BANKS) {
  ASSETS[bank.id] = extractIconfontBank(bank);
}

const totalIcons = Object.keys(ASSETS).length;
const header = `/**
 * 自动生成的离线矢量图标注册表（由 scripts/extract-icongo-vectors.mjs 生成）。
 * 数据来源：
 * - jaywcjlove/icongo（@icongo/bl 银行行徽、@icongo/lg 多色品牌标、@icongo/ccp 卡面线框、@icongo/si Simple Icons）
 * - iconfont 合集 23316（境内银行全彩 logo）
 * - 本土高频金融/民生服务 24x24 原生双模式几何矢量（全彩 + 线框）
 *
 * 请勿手工编辑本文件；如需新增图标，请更新 scripts/extract-icongo-vectors.mjs 并重新运行。
 */

export interface SvgVectorElement {
  tag: 'path' | 'circle' | 'rect' | 'ellipse' | 'polygon';
  d?: string;
  cx?: number;
  cy?: number;
  r?: number;
  rx?: number;
  ry?: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  points?: string;
  fill?: string;
  fillRule?: 'evenodd' | 'nonzero';
  stroke?: string;
  strokeWidth?: number;
  strokeLinecap?: 'butt' | 'round' | 'square';
  strokeLinejoin?: 'miter' | 'round' | 'bevel';
}

export interface SvgIconGraphic {
  viewBox: string;
  elements: readonly SvgVectorElement[];
  /**
   * 线框模式渲染策略：
   * - stroke-contour：将轮廓路径以 fill="none" + stroke={color} 描画为极简线框；
   * - native-outline：保留原生线框结构（如 @icongo/ccp/*Outline 或 24x24 线框路径），将基准色替换为语义前景色。
   */
  outlineStrategy: 'stroke-contour' | 'native-outline';
  outlineStrokeWidth?: number;
  outlineViewBox?: string;
}

export interface BrandVectorAsset {
  color: SvgIconGraphic;
  colorPlateBg: string;
  colorPlatePadding?: number;
  colorPlateBorder?: boolean;
  outline?: SvgIconGraphic;
}

export interface IfontBankSeed {
  id: string;
  label: string;
  group: 'national' | 'city' | 'rural';
  aliases: readonly string[];
}

export const BRAND_VECTOR_ASSETS: Readonly<Record<string, BrandVectorAsset>> = {
${Object.entries(ASSETS)
  .map(([id, asset]) => `  ${JSON.stringify(id)}: ${JSON.stringify(asset)},`)
  .join('\n')}
};

/** iconfont 合集 23316 的境内银行目录（展示名、分组与同图别名） */
export const IFONT_BANK_SEEDS: readonly IfontBankSeed[] = ${JSON.stringify(
  IFONT_BANKS.map(({ id, label, group, aliases }) => ({ id, label, group, aliases: aliases ?? [] })),
  null,
  2
)};
`;

fs.writeFileSync(OUTPUT_FILE, header, 'utf8');
const sizeKb = (fs.statSync(OUTPUT_FILE).size / 1024).toFixed(1);
console.log(`已生成 ${OUTPUT_FILE}：共 ${totalIcons} 项真实双模式矢量图标（${sizeKb} KB）`);
