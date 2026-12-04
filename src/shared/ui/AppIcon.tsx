import AntDesign from '@expo/vector-icons/AntDesign';
import Entypo from '@expo/vector-icons/Entypo';
import EvilIcons from '@expo/vector-icons/EvilIcons';
import Feather from '@expo/vector-icons/Feather';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import FontAwesome5 from '@expo/vector-icons/FontAwesome5';
import FontAwesome6 from '@expo/vector-icons/FontAwesome6';
import Fontisto from '@expo/vector-icons/Fontisto';
import Foundation from '@expo/vector-icons/Foundation';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import Octicons from '@expo/vector-icons/Octicons';
import SimpleLineIcons from '@expo/vector-icons/SimpleLineIcons';
import Zocial from '@expo/vector-icons/Zocial';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Ellipse, Path, Polygon, Rect } from 'react-native-svg';
import {
  BRAND_ICON_PREFIX,
  BRAND_LINE_ICON_PREFIX,
  getBrandIconSpec,
  getBrandVectorAsset,
  isBrandIconName,
  isBrandLineIconName,
  type BrandIconRenderMode,
} from './brand-icons';
import type { SvgIconGraphic, SvgVectorElement } from './icongo-vectors';

export type IoniconName = keyof typeof Ionicons.glyphMap;
export type MciIconName = keyof typeof MaterialCommunityIcons.glyphMap;
export type FeatherIconName = keyof typeof Feather.glyphMap;
export type AntDesignIconName = keyof typeof AntDesign.glyphMap;
export type MaterialIconName = keyof typeof MaterialIcons.glyphMap;
export type FontistoIconName = keyof typeof Fontisto.glyphMap;

export const MCI_ICON_PREFIX = 'mci:';
export const FEATHER_ICON_PREFIX = 'feather:';
export const ANT_ICON_PREFIX = 'ant:';
export const FA5_ICON_PREFIX = 'fa5:';
export const FA6_ICON_PREFIX = 'fa6:';
export const MI_ICON_PREFIX = 'mi:';
export const FI_ICON_PREFIX = 'fi:';
export const OCT_ICON_PREFIX = 'oct:';
export const SL_ICON_PREFIX = 'sl:';
export const ENT_ICON_PREFIX = 'ent:';
export const EVIL_ICON_PREFIX = 'evil:';
export const FOUND_ICON_PREFIX = 'found:';
export const FA4_ICON_PREFIX = 'fa:';
export const ZOC_ICON_PREFIX = 'zoc:';

interface AppIconProps {
  name: string;
  size?: number;
  color: string;
  /** 仅用于选择器预览：显式覆盖全彩/线框展示模式 */
  styleOverride?: BrandIconRenderMode;
}

function hasFa5Glyph(raw: string): boolean {
  // FontAwesome5 同为多字重图标集，组件无静态 glyphMap，需走 getRawGlyphMap()
  const glyphMap = (FontAwesome5.glyphMap ??
    FontAwesome5.getRawGlyphMap?.()) as Record<string, number> | undefined;
  return Boolean(glyphMap && raw in glyphMap);
}

function hasFa6Glyph(raw: string): boolean {
  // FontAwesome6 为多字重图标集，组件未挂静态 glyphMap，需走 getRawGlyphMap()（否则所有 fa6 图标回退为圆圈占位）
  const glyphMap = (FontAwesome6.glyphMap ??
    FontAwesome6.getRawGlyphMap?.()) as Record<string, number> | undefined;
  return Boolean(glyphMap && raw in glyphMap);
}

/** 粗略判断给定十六进制前景色偏亮还是偏暗，用于线框挖空文字（如银联反白字）自动取反高对比色 */
function isLightHexColor(hex: string): boolean {
  const clean = hex.trim().replace('#', '');
  if (clean.length !== 3 && clean.length !== 6) {
    return false;
  }
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean;
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) {
    return false;
  }
  return (r * 299 + g * 587 + b * 114) / 1000 > 145;
}

function resolveNativeOutlineColor(
  rawColor: string | undefined,
  semanticColor: string
): { color: string | undefined; opacity?: number } {
  if (!rawColor || rawColor === 'none') {
    return { color: rawColor };
  }
  const lower = rawColor.toLowerCase();
  if (lower === 'currentcolor' || lower === '#393939' || lower === '#000' || lower === '#000000' || lower === '#979797') {
    return { color: semanticColor };
  }
  if (lower === '#7e7e7e') {
    return { color: semanticColor, opacity: 0.55 };
  }
  if (lower === '#fefefe' || lower === '#fff' || lower === '#ffffff') {
    return { color: isLightHexColor(semanticColor) ? '#0F172A' : '#FFFFFF' };
  }
  return { color: semanticColor };
}

function renderSvgElement(
  el: SvgVectorElement,
  key: number,
  mode: BrandIconRenderMode,
  graphic: SvgIconGraphic,
  semanticColor: string
): React.JSX.Element | null {
  let fill: string | undefined = el.fill;
  let fillOpacity: number | undefined;
  let stroke: string | undefined = el.stroke;
  let strokeWidth: number | undefined = el.strokeWidth;
  let strokeLinecap = el.strokeLinecap;
  let strokeLinejoin = el.strokeLinejoin;

  if (mode === 'outline') {
    if (graphic.outlineStrategy === 'stroke-contour') {
      fill = 'none';
      stroke = semanticColor;
      strokeWidth = graphic.outlineStrokeWidth ?? 1.25;
      strokeLinecap = 'round';
      strokeLinejoin = 'round';
    } else {
      const mappedFill = resolveNativeOutlineColor(el.fill, semanticColor);
      const mappedStroke = resolveNativeOutlineColor(el.stroke, semanticColor);
      fill = mappedFill.color;
      fillOpacity = mappedFill.opacity;
      stroke = mappedStroke.color;
    }
  }

  const commonProps = {
    fill: fill ?? 'none',
    fillOpacity,
    fillRule: el.fillRule,
    stroke,
    strokeWidth,
    strokeLinecap,
    strokeLinejoin,
  };

  if (el.tag === 'path' && el.d) {
    return <Path key={key} d={el.d} {...commonProps} />;
  }
  if (el.tag === 'circle' && el.cx !== undefined && el.cy !== undefined && el.r !== undefined) {
    return <Circle key={key} cx={el.cx} cy={el.cy} r={el.r} {...commonProps} />;
  }
  if (
    el.tag === 'rect' &&
    el.x !== undefined &&
    el.y !== undefined &&
    el.width !== undefined &&
    el.height !== undefined
  ) {
    return (
      <Rect
        key={key}
        x={el.x}
        y={el.y}
        width={el.width}
        height={el.height}
        rx={el.rx}
        ry={el.ry}
        {...commonProps}
      />
    );
  }
  if (
    el.tag === 'ellipse' &&
    el.cx !== undefined &&
    el.cy !== undefined &&
    el.rx !== undefined &&
    el.ry !== undefined
  ) {
    return <Ellipse key={key} cx={el.cx} cy={el.cy} rx={el.rx} ry={el.ry} {...commonProps} />;
  }
  if (el.tag === 'polygon' && el.points) {
    return <Polygon key={key} points={el.points} {...commonProps} />;
  }
  return null;
}

function renderVectorIcon(name: string, size: number, color: string): React.JSX.Element {
  if (name.startsWith(MCI_ICON_PREFIX)) {
    const raw = name.slice(MCI_ICON_PREFIX.length);
    if (raw in MaterialCommunityIcons.glyphMap) {
      return <MaterialCommunityIcons name={raw as MciIconName} size={size} color={color} />;
    }
  }
  if (name.startsWith(FEATHER_ICON_PREFIX)) {
    const raw = name.slice(FEATHER_ICON_PREFIX.length);
    if (raw in Feather.glyphMap) {
      return <Feather name={raw as FeatherIconName} size={size} color={color} />;
    }
  }
  if (name.startsWith(ANT_ICON_PREFIX)) {
    const raw = name.slice(ANT_ICON_PREFIX.length);
    if (raw in AntDesign.glyphMap) {
      return <AntDesign name={raw as AntDesignIconName} size={size} color={color} />;
    }
  }
  if (name.startsWith(FA5_ICON_PREFIX)) {
    const raw = name.slice(FA5_ICON_PREFIX.length);
    if (hasFa5Glyph(raw)) {
      return <FontAwesome5 name={raw} size={Math.round(size * 0.92)} color={color} />;
    }
  }
  if (name.startsWith(FA6_ICON_PREFIX)) {
    const raw = name.slice(FA6_ICON_PREFIX.length);
    if (hasFa6Glyph(raw)) {
      return <FontAwesome6 name={raw} size={Math.round(size * 0.92)} color={color} />;
    }
  }
  if (name.startsWith(MI_ICON_PREFIX)) {
    const raw = name.slice(MI_ICON_PREFIX.length);
    if (raw in MaterialIcons.glyphMap) {
      return <MaterialIcons name={raw as MaterialIconName} size={size} color={color} />;
    }
  }
  if (name.startsWith(FI_ICON_PREFIX)) {
    const raw = name.slice(FI_ICON_PREFIX.length);
    if (raw in Fontisto.glyphMap) {
      return <Fontisto name={raw as FontistoIconName} size={Math.round(size * 0.9)} color={color} />;
    }
  }
  if (name.startsWith(OCT_ICON_PREFIX)) {
    const raw = name.slice(OCT_ICON_PREFIX.length);
    if (raw in Octicons.glyphMap) {
      return <Octicons name={raw as keyof typeof Octicons.glyphMap} size={Math.round(size * 0.92)} color={color} />;
    }
  }
  if (name.startsWith(SL_ICON_PREFIX)) {
    const raw = name.slice(SL_ICON_PREFIX.length);
    if (raw in SimpleLineIcons.glyphMap) {
      return <SimpleLineIcons name={raw as keyof typeof SimpleLineIcons.glyphMap} size={Math.round(size * 0.92)} color={color} />;
    }
  }
  if (name.startsWith(ENT_ICON_PREFIX)) {
    const raw = name.slice(ENT_ICON_PREFIX.length);
    if (raw in Entypo.glyphMap) {
      return <Entypo name={raw as keyof typeof Entypo.glyphMap} size={Math.round(size * 0.94)} color={color} />;
    }
  }
  if (name.startsWith(EVIL_ICON_PREFIX)) {
    const raw = name.slice(EVIL_ICON_PREFIX.length);
    if (raw in EvilIcons.glyphMap) {
      return <EvilIcons name={raw as keyof typeof EvilIcons.glyphMap} size={Math.round(size * 1.05)} color={color} />;
    }
  }
  if (name.startsWith(FOUND_ICON_PREFIX)) {
    const raw = name.slice(FOUND_ICON_PREFIX.length);
    if (raw in Foundation.glyphMap) {
      return <Foundation name={raw as keyof typeof Foundation.glyphMap} size={Math.round(size * 0.92)} color={color} />;
    }
  }
  if (name.startsWith(FA4_ICON_PREFIX)) {
    const raw = name.slice(FA4_ICON_PREFIX.length);
    if (raw in FontAwesome.glyphMap) {
      return <FontAwesome name={raw as keyof typeof FontAwesome.glyphMap} size={Math.round(size * 0.92)} color={color} />;
    }
  }
  if (name.startsWith(ZOC_ICON_PREFIX)) {
    const raw = name.slice(ZOC_ICON_PREFIX.length);
    if (raw in Zocial.glyphMap) {
      return <Zocial name={raw as keyof typeof Zocial.glyphMap} size={Math.round(size * 0.92)} color={color} />;
    }
  }

  const ionName: IoniconName =
    name in Ionicons.glyphMap ? (name as IoniconName) : 'ellipse-outline';
  return <Ionicons name={ionName} size={size} color={color} />;
}

/**
 * 校验图标标识是否在已支持的 15 大内置矢量图库或双模式矢量品牌库（`brand:` / `brand-line:`）中有效。
 */
export function isValidAppIconName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) {
    return false;
  }
  if (trimmed.startsWith(BRAND_ICON_PREFIX) || trimmed.startsWith(BRAND_LINE_ICON_PREFIX)) {
    return Boolean(getBrandIconSpec(trimmed) && getBrandVectorAsset(trimmed));
  }
  if (trimmed.startsWith(MCI_ICON_PREFIX)) {
    return trimmed.slice(MCI_ICON_PREFIX.length) in MaterialCommunityIcons.glyphMap;
  }
  if (trimmed.startsWith(FEATHER_ICON_PREFIX)) {
    return trimmed.slice(FEATHER_ICON_PREFIX.length) in Feather.glyphMap;
  }
  if (trimmed.startsWith(ANT_ICON_PREFIX)) {
    return trimmed.slice(ANT_ICON_PREFIX.length) in AntDesign.glyphMap;
  }
  if (trimmed.startsWith(FA5_ICON_PREFIX)) {
    return hasFa5Glyph(trimmed.slice(FA5_ICON_PREFIX.length));
  }
  if (trimmed.startsWith(FA6_ICON_PREFIX)) {
    return hasFa6Glyph(trimmed.slice(FA6_ICON_PREFIX.length));
  }
  if (trimmed.startsWith(MI_ICON_PREFIX)) {
    return trimmed.slice(MI_ICON_PREFIX.length) in MaterialIcons.glyphMap;
  }
  if (trimmed.startsWith(FI_ICON_PREFIX)) {
    return trimmed.slice(FI_ICON_PREFIX.length) in Fontisto.glyphMap;
  }
  if (trimmed.startsWith(OCT_ICON_PREFIX)) {
    return trimmed.slice(OCT_ICON_PREFIX.length) in Octicons.glyphMap;
  }
  if (trimmed.startsWith(SL_ICON_PREFIX)) {
    return trimmed.slice(SL_ICON_PREFIX.length) in SimpleLineIcons.glyphMap;
  }
  if (trimmed.startsWith(ENT_ICON_PREFIX)) {
    return trimmed.slice(ENT_ICON_PREFIX.length) in Entypo.glyphMap;
  }
  if (trimmed.startsWith(EVIL_ICON_PREFIX)) {
    return trimmed.slice(EVIL_ICON_PREFIX.length) in EvilIcons.glyphMap;
  }
  if (trimmed.startsWith(FOUND_ICON_PREFIX)) {
    return trimmed.slice(FOUND_ICON_PREFIX.length) in Foundation.glyphMap;
  }
  if (trimmed.startsWith(FA4_ICON_PREFIX)) {
    return trimmed.slice(FA4_ICON_PREFIX.length) in FontAwesome.glyphMap;
  }
  if (trimmed.startsWith(ZOC_ICON_PREFIX)) {
    return trimmed.slice(ZOC_ICON_PREFIX.length) in Zocial.glyphMap;
  }
  return trimmed in Ionicons.glyphMap;
}

export function AppIcon({
  name,
  size = 20,
  color,
  styleOverride,
}: AppIconProps): React.JSX.Element {
  if (isBrandIconName(name)) {
    const asset = getBrandVectorAsset(name);
    if (asset) {
      const resolvedMode: BrandIconRenderMode =
        styleOverride ?? (isBrandLineIconName(name) ? 'outline' : 'color');

      if (resolvedMode === 'outline') {
        const graphic = asset.outline ?? asset.color;
        const viewBox =
          graphic.outlineStrategy === 'stroke-contour'
            ? (graphic.outlineViewBox ?? graphic.viewBox)
            : graphic.viewBox;
        const svgSize = Math.max(14, Math.round(size * 1.06));
        return (
          <View style={[styles.outlineWrap, { width: svgSize, height: svgSize }]}>
            <Svg width={svgSize} height={svgSize} viewBox={viewBox}>
              {graphic.elements.map((el, idx) =>
                renderSvgElement(el, idx, 'outline', graphic, color)
              )}
            </Svg>
          </View>
        );
      }

      // 全彩官方矢量徽标模式：外层圆角底板撑满展示位（size），内部按矢量元数据留安全呼吸边避免前景贴边切角
      const boxSize = size;
      const boxRadius = Math.round(boxSize * 0.28);
      const graphic = asset.color;
      const isFullBleedColorBank =
        asset.colorPlateBg !== '#FFFFFF' && graphic.viewBox === '0 0 1024 1024';
      const padRatio = isFullBleedColorBank
        ? 0
        : asset.colorPlateBg === '#FFFFFF'
          ? 0.06
          : Math.min(asset.colorPlatePadding ?? 0.14, 0.14);
      const inset = Math.round(boxSize * padRatio);
      const innerSize = Math.max(12, boxSize - inset * 2);

      return (
        <View
          style={[
            styles.colorPlate,
            {
              width: boxSize,
              height: boxSize,
              borderRadius: boxRadius,
              backgroundColor: asset.colorPlateBg,
              borderWidth: asset.colorPlateBorder ? StyleSheet.hairlineWidth : 0,
              borderColor: asset.colorPlateBorder ? 'rgba(15, 23, 42, 0.10)' : 'transparent',
            },
          ]}
        >
          <Svg width={innerSize} height={innerSize} viewBox={graphic.viewBox}>
            {graphic.elements.map((el, idx) =>
              renderSvgElement(el, idx, 'color', graphic, color)
            )}
          </Svg>
        </View>
      );
    }
  }

  return renderVectorIcon(name, size, color);
}

const styles = StyleSheet.create({
  colorPlate: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  outlineWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
