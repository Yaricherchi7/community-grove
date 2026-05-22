import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { context, reddit } from '@devvit/web/server';
import { COMMUNITY_MISSIONS } from '../../shared/api';
import { createPost } from '../core/post';
import { getCommunityMissionSettings } from '../core/communityMissions';

export const menu = new Hono();

menu.post('/post-create', async (c) => {
  try {
    const post = await createPost();

    return c.json<UiResponse>(
      {
        navigateTo: `https://reddit.com/r/${context.subredditName}/comments/${post.id}`,
      },
      200
    );
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<UiResponse>(
      {
        showToast: 'Failed to create post',
      },
      400
    );
  }
});

menu.post('/community-missions-form', async (c) => {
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

  const settings = await getCommunityMissionSettings(communityName);

  return c.json<UiResponse>({
    showForm: {
      name: 'communityMissionSettingsForm',
      form: {
        title: 'Community mission limits',
        description:
          'Set the targets for this community. Saving a changed value resets mission progress.',
        acceptLabel: 'Save limits',
        fields: COMMUNITY_MISSIONS.map((mission) => {
          const configuredMission =
            settings.missions.find(
              (candidate) => candidate.id === mission.id
            ) ?? mission;

          return {
            type: 'number',
            name: mission.id,
            label: mission.label,
            helpText: `${mission.description} Unit: ${mission.unit}.`,
            required: true,
            defaultValue: configuredMission.target,
            min: 1,
            max: 100000,
            step: 1,
          };
        }),
      },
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
