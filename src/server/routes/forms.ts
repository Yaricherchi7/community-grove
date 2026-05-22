import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { context, reddit } from '@devvit/web/server';
import type { CommunityMissionId } from '../../shared/api';
import { COMMUNITY_MISSIONS } from '../../shared/api';
import { updateCommunityMissionTargets } from '../core/communityMissions';

export const forms = new Hono();

forms.post('/community-missions-submit', async (c) => {
  const communityName = context.subredditName?.toLowerCase();
  const username = await reddit.getCurrentUsername();

  if (!communityName || !username) {
    return c.json<UiResponse>(
      {
        showToast: 'Could not identify this community.',
      },
      400
    );
  }

  if (!(await canManageCommunityMissions(communityName, username))) {
    return c.json<UiResponse>(
      {
        showToast: 'Only mods can configure community missions.',
      },
      403
    );
  }

  const body: unknown = await c.req.json();
  const targets = COMMUNITY_MISSIONS.map((mission) => ({
    missionId: mission.id,
    target: getTargetFromFormBody(body, mission.id, mission.target),
  }));
  const updatedSettings = await updateCommunityMissionTargets(
    communityName,
    targets,
    username
  );

  return c.json<UiResponse>({
    showToast: {
      appearance: 'success',
      text: `Mission limits saved. Progress reset v${updatedSettings.resetVersion}.`,
    },
  });
});

async function canManageCommunityMissions(
  communityName: string,
  username: string
): Promise<boolean> {
  try {
    const moderators = await reddit
      .getModerators({
        subredditName: communityName,
        username,
        limit: 1,
        pageSize: 1,
      })
      .get(1);

    return moderators.some(
      (moderator) => moderator.username.toLowerCase() === username.toLowerCase()
    );
  } catch (error) {
    console.error(`Could not verify moderator access for ${username}:`, error);
    return false;
  }
}

function getTargetFromFormBody(
  body: unknown,
  missionId: CommunityMissionId,
  fallback: number
): number {
  if (!isRecord(body)) {
    return fallback;
  }

  const value = body[missionId];

  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  return fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}
