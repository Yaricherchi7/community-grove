import { redis } from '@devvit/web/server';
import type {
  CommunityMissionId,
  CommunityMissionOption,
  CommunityMissionProgress,
  CommunityMissions,
  CommunityRain,
} from '../../shared/api';
import { COMMUNITY_MISSIONS } from '../../shared/api';

const MISSION_PROGRESS_TTL_SECONDS = 60 * 60 * 24 * 70;
const RAIN_DURATION_MS = 6 * 60 * 60 * 1000;
const RAIN_BONUS_GROWTH = 0.5;
const DEFAULT_MISSION_RESET_VERSION = 1;
const MIN_MISSION_TARGET = 1;
const MAX_MISSION_TARGET = 100000;

export type CommunityMissionSettings = {
  missions: CommunityMissionOption[];
  resetVersion: number;
  updatedAt: number | null;
  updatedBy: string | null;
};

export type CommunityMissionTargetInput = {
  missionId: CommunityMissionId;
  target: number;
};

type StoredCommunityMission = CommunityMissionOption & {
  resetVersion: number;
};

export async function incrementCommunityMission(
  communityName: string,
  missionId: CommunityMissionId,
  amount: number,
  now = Date.now()
): Promise<void> {
  const mission = await getMission(communityName, missionId);

  if (!mission) {
    return;
  }

  const missionKey = getMissionProgressKey(communityName, mission, now);
  const progress = await redis.hIncrBy(missionKey, 'progress', amount);

  await redis.expire(missionKey, MISSION_PROGRESS_TTL_SECONDS);

  if (progress < mission.target) {
    return;
  }

  const didComplete = await redis.hSetNX(missionKey, 'completedAt', String(now));

  if (didComplete !== 0) {
    await startCommunityRain(communityName, mission, now);
  }
}

export async function getCommunityMissions(
  communityName: string,
  now = Date.now()
): Promise<CommunityMissions> {
  const settings = await getCommunityMissionSettings(communityName);
  const [missions, rain] = await Promise.all([
    Promise.all(
      settings.missions.map((mission) =>
        getMissionProgress(
          communityName,
          { ...mission, resetVersion: settings.resetVersion },
          now
        )
      )
    ),
    getCommunityRain(communityName, now),
  ]);

  return {
    missions,
    rain,
  };
}

export async function getRainBonusGrowth(
  communityName: string,
  now = Date.now()
): Promise<number> {
  const rain = await getCommunityRain(communityName, now);

  return rain.isActive ? rain.bonusGrowth : 0;
}

export async function getCommunityMissionSettings(
  communityName: string
): Promise<CommunityMissionSettings> {
  const settings = await redis.hGetAll(getMissionSettingsKey(communityName));
  const resetVersion = parseStoredNumber(settings?.resetVersion);
  const activeResetVersion =
    resetVersion > 0 ? resetVersion : DEFAULT_MISSION_RESET_VERSION;

  return {
    missions: COMMUNITY_MISSIONS.map((mission) => ({
      ...mission,
      target: getConfiguredMissionTarget(settings, mission),
    })),
    resetVersion: activeResetVersion,
    updatedAt: parseNullableStoredNumber(settings?.updatedAt),
    updatedBy: settings?.updatedBy ?? null,
  };
}

export async function updateCommunityMissionTargets(
  communityName: string,
  targets: CommunityMissionTargetInput[],
  updatedBy: string,
  now = Date.now()
): Promise<CommunityMissionSettings> {
  const currentSettings = await getCommunityMissionSettings(communityName);
  const targetMap = new Map(
    targets.map((target) => [target.missionId, normalizeMissionTarget(target.target)])
  );
  const nextMissions = currentSettings.missions.map((mission) => ({
    ...mission,
    target: targetMap.get(mission.id) ?? mission.target,
  }));
  const didChange = nextMissions.some(
    (mission, index) => mission.target !== currentSettings.missions[index]?.target
  );

  if (!didChange) {
    return currentSettings;
  }

  const settingsPatch = Object.fromEntries(
    nextMissions.map((mission) => [getMissionTargetField(mission.id), String(mission.target)])
  );

  const nextResetVersion = currentSettings.resetVersion + 1;

  await Promise.all([
    redis.hSet(getMissionSettingsKey(communityName), {
      ...settingsPatch,
      resetVersion: String(nextResetVersion),
      updatedAt: String(now),
      updatedBy,
    }),
    redis.del(getRainKey(communityName)),
  ]);

  return {
    missions: nextMissions,
    resetVersion: nextResetVersion,
    updatedAt: now,
    updatedBy,
  };
}

async function getMissionProgress(
  communityName: string,
  mission: StoredCommunityMission,
  now: number
): Promise<CommunityMissionProgress> {
  const missionState = await redis.hGetAll(
    getMissionProgressKey(communityName, mission, now)
  );
  const progress = parseStoredNumber(missionState?.progress);

  return {
    ...mission,
    completed: missionState?.completedAt !== undefined,
    endsAt: getMissionPeriodEndsAt(mission, now),
    progress,
    resetVersion: mission.resetVersion,
  };
}

async function startCommunityRain(
  communityName: string,
  mission: CommunityMissionOption,
  now: number
): Promise<void> {
  const currentRain = await getCommunityRain(communityName, now);
  const startedAt =
    currentRain.isActive && currentRain.startedAt ? currentRain.startedAt : now;
  const baseEndsAt =
    currentRain.isActive && currentRain.endsAt ? currentRain.endsAt : now;
  const endsAt = baseEndsAt + RAIN_DURATION_MS;
  const rainKey = getRainKey(communityName);

  await redis.hSet(rainKey, {
    bonusGrowth: String(RAIN_BONUS_GROWTH),
    endsAt: String(endsAt),
    sourceMissionId: mission.id,
    sourceMissionLabel: mission.label,
    startedAt: String(startedAt),
  });
  await redis.expire(rainKey, Math.ceil((endsAt - now) / 1000) + 60 * 60 * 24);
}

async function getCommunityRain(
  communityName: string,
  now: number
): Promise<CommunityRain> {
  const rainState = await redis.hGetAll(getRainKey(communityName));
  const endsAt = parseNullableStoredNumber(rainState?.endsAt);
  const startedAt = parseNullableStoredNumber(rainState?.startedAt);
  const isActive = endsAt !== null && endsAt > now;

  if (!isActive) {
    return {
      isActive: false,
      startedAt: null,
      endsAt: null,
      bonusGrowth: 0,
      sourceMissionLabel: null,
    };
  }

  return {
    isActive: true,
    startedAt,
    endsAt,
    bonusGrowth: parseStoredNumber(rainState?.bonusGrowth),
    sourceMissionLabel: rainState?.sourceMissionLabel ?? null,
  };
}

async function getMission(
  communityName: string,
  missionId: CommunityMissionId
): Promise<StoredCommunityMission | null> {
  const settings = await getCommunityMissionSettings(communityName);
  const mission = settings.missions.find((candidate) => candidate.id === missionId);

  if (!mission) {
    return null;
  }

  return {
    ...mission,
    resetVersion: settings.resetVersion,
  };
}

function getMissionProgressKey(
  communityName: string,
  mission: StoredCommunityMission,
  now: number
): string {
  return `grove:${communityName}:mission:${mission.id}:v${mission.resetVersion}:${getMissionPeriodKey(
    mission,
    now
  )}`;
}

function getMissionPeriodKey(
  mission: CommunityMissionOption,
  now: number
): string {
  if (mission.window === 'daily') {
    return new Date(now).toISOString().slice(0, 10);
  }

  return getWeekStart(now).toISOString().slice(0, 10);
}

function getMissionPeriodEndsAt(
  mission: CommunityMissionOption,
  now: number
): number {
  if (mission.window === 'daily') {
    const date = new Date(now);
    const nextDay = new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 1)
    );

    return nextDay.getTime();
  }

  return getWeekStart(now).getTime() + 7 * 24 * 60 * 60 * 1000;
}

function getRainKey(communityName: string): string {
  return `grove:${communityName}:rain`;
}

function getMissionSettingsKey(communityName: string): string {
  return `grove:${communityName}:mission-settings`;
}

function getMissionTargetField(missionId: CommunityMissionId): string {
  return `${missionId}:target`;
}

function getConfiguredMissionTarget(
  settings: Record<string, string> | undefined,
  mission: CommunityMissionOption
): number {
  return normalizeMissionTarget(
    parseStoredNumber(settings?.[getMissionTargetField(mission.id)]) || mission.target
  );
}

function normalizeMissionTarget(target: number): number {
  if (!Number.isFinite(target)) {
    return MIN_MISSION_TARGET;
  }

  return Math.max(
    MIN_MISSION_TARGET,
    Math.min(MAX_MISSION_TARGET, Math.round(target))
  );
}

function getWeekStart(timestamp: number): Date {
  const date = new Date(timestamp);
  const daysSinceMonday = (date.getUTCDay() + 6) % 7;
  const weekStart = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );

  weekStart.setUTCDate(weekStart.getUTCDate() - daysSinceMonday);
  return weekStart;
}

function parseStoredNumber(value: string | undefined): number {
  if (!value) {
    return 0;
  }

  const parsed = Number(value);

  return Number.isFinite(parsed) ? parsed : 0;
}

function parseNullableStoredNumber(value: string | undefined): number | null {
  if (!value) {
    return null;
  }

  const parsed = Number(value);

  return Number.isFinite(parsed) ? parsed : null;
}
