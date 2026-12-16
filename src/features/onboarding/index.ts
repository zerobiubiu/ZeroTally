/**
 * 首启引导 Feature 公共 API。
 */
export * from './rules';
export {
  getContextualTipsSeen,
  getShouldShowFirstLaunchGuide,
  isContextualTipSeen,
  markContextualTipSeen,
  markFirstLaunchGuideSeen,
} from './repository';
