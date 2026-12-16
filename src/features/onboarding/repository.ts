import type { SqlExecutor } from '../../db/types';
import {
  CONTEXTUAL_TIPS_SETTING_KEY,
  getAppSetting,
  setAppSetting,
} from '../settings/repository';
import {
  ONBOARDING_TIPS_SETTING_KEY,
  parseContextualTipsSeen,
  shouldShowFirstLaunchGuide,
} from './rules';

export async function getShouldShowFirstLaunchGuide(db: SqlExecutor): Promise<boolean> {
  const raw = await getAppSetting(db, ONBOARDING_TIPS_SETTING_KEY);
  return shouldShowFirstLaunchGuide(raw);
}

export async function markFirstLaunchGuideSeen(db: SqlExecutor): Promise<void> {
  await setAppSetting(db, ONBOARDING_TIPS_SETTING_KEY, '1');
}

export async function getContextualTipsSeen(db: SqlExecutor): Promise<Record<string, boolean>> {
  return parseContextualTipsSeen(await getAppSetting(db, CONTEXTUAL_TIPS_SETTING_KEY));
}

export async function isContextualTipSeen(db: SqlExecutor, tipId: string): Promise<boolean> {
  const seen = await getContextualTipsSeen(db);
  return Boolean(seen[tipId]);
}

export async function markContextualTipSeen(db: SqlExecutor, tipId: string): Promise<void> {
  const seen = await getContextualTipsSeen(db);
  if (seen[tipId]) return;
  await setAppSetting(
    db,
    CONTEXTUAL_TIPS_SETTING_KEY,
    JSON.stringify({ ...seen, [tipId]: true }),
    undefined,
    {
      event: 'contextual_tip_seen',
      silent: true,
    }
  );
}
