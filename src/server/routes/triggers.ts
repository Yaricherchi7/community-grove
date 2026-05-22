import { Hono } from 'hono';
import type {
  OnAppInstallRequest,
  OnCommentCreateRequest,
  OnPostCreateRequest,
  TriggerResponse,
} from '@devvit/web/shared';
import { context, redis } from '@devvit/web/server';
import type {
  CommunityMissionId,
  GroveCell,
  GroveTree,
  TreeAuraId,
  TreeVariantId,
} from '../../shared/api';
import { TREE_AURAS, TREE_VARIANTS } from '../../shared/api';
import {
  getRainBonusGrowth,
  incrementCommunityMission,
} from '../core/communityMissions';
import { createPost } from '../core/post';

export const triggers = new Hono();

const COMMENT_GROWTH = 0.25;
const POST_GROWTH = 1.5;
const CELL_SIZE = 34;
const ACTIVITY_DEDUPE_TTL_SECONDS = 60 * 60 * 24 * 30;
const WEEKLY_GROWTH_TTL_SECONDS = 60 * 60 * 24 * 70;
const DEFAULT_TREE_VARIANT_ID: TreeVariantId = 'oak';
const DEFAULT_TREE_AURA_ID: TreeAuraId = 'none';

triggers.post('/on-app-install', async (c) => {
  try {
    const post = await createPost();
    const input = await c.req.json<OnAppInstallRequest>();

    return c.json<TriggerResponse>(
      {
        status: 'success',
        message: `Post created in subreddit ${context.subredditName} with id ${post.id} (trigger: ${input.type})`,
      },
      200
    );
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<TriggerResponse>(
      {
        status: 'error',
        message: 'Failed to create post',
      },
      400
    );
  }
});

triggers.post('/on-comment-create', async (c) => {
  try {
    const input = await c.req.json<OnCommentCreateRequest>();
    const authorName = input.author?.name ?? input.comment?.author ?? null;
    const communityName = input.subreddit?.name.toLowerCase();
    const eventId = input.comment?.id;

    if (!authorName || !communityName || !eventId) {
      return c.json<TriggerResponse>({}, 200);
    }

    await growTreeFromActivity({
      amount: COMMENT_GROWTH,
      communityName,
      eventId: `comment:${eventId}`,
      missionId: 'weekly-comments',
      username: authorName,
    });

    return c.json<TriggerResponse>({}, 200);
  } catch (error) {
    console.error(`Error growing tree from comment: ${error}`);
    return c.json<TriggerResponse>({}, 200);
  }
});

triggers.post('/on-post-create', async (c) => {
  try {
    const input = await c.req.json<OnPostCreateRequest>();
    const authorName = input.author?.name ?? null;
    const communityName = input.subreddit?.name.toLowerCase();
    const eventId = input.post?.id;

    if (!authorName || !communityName || !eventId) {
      return c.json<TriggerResponse>({}, 200);
    }

    await growTreeFromActivity({
      amount: POST_GROWTH,
      communityName,
      eventId: `post:${eventId}`,
      missionId: 'weekly-posts',
      username: authorName,
    });

    return c.json<TriggerResponse>({}, 200);
  } catch (error) {
    console.error(`Error growing tree from post: ${error}`);
    return c.json<TriggerResponse>({}, 200);
  }
});

type ActivityGrowth = {
  amount: number;
  communityName: string;
  eventId: string;
  missionId: CommunityMissionId;
  username: string;
};

async function growTreeFromActivity(growth: ActivityGrowth): Promise<void> {
  const now = Date.now();
  const activityKey = getActivityKey(growth.communityName);
  const didClaimEvent = await redis.hSetNX(activityKey, growth.eventId, '1');

  if (didClaimEvent === 0) {
    return;
  }

  await redis.expire(activityKey, ACTIVITY_DEDUPE_TTL_SECONDS);
  await incrementCommunityMission(growth.communityName, growth.missionId, 1, now);

  const treeKey = getTreesKey(growth.communityName);
  const rawTree = await redis.hGet(treeKey, growth.username);
  const tree = rawTree ? parseTree(rawTree) : null;

  if (!tree) {
    return;
  }

  const growthAmount =
    growth.amount + (await getRainBonusGrowth(growth.communityName, now));
  const grownTree = {
    ...tree,
    growthScore: tree.growthScore + growthAmount,
    lastActivityAt: now,
  };
  const serializedTree = JSON.stringify(grownTree);

  await Promise.all([
    redis.hSet(treeKey, {
      [grownTree.owner]: serializedTree,
    }),
    redis.hSet(getCellKey(growth.communityName, getTreeCell(grownTree)), {
      [grownTree.owner]: serializedTree,
    }),
    redis.zAdd(getWateringsKey(growth.communityName), {
      member: grownTree.owner,
      score: grownTree.growthScore,
    }),
    recordWeeklyGrowth(
      getWeeklyGrowthKey(growth.communityName),
      grownTree.owner,
      growthAmount
    ),
  ]);
}

async function recordWeeklyGrowth(
  weeklyGrowthKey: string,
  owner: string,
  growthDelta: number
): Promise<void> {
  await redis.zIncrBy(weeklyGrowthKey, owner, growthDelta);
  await redis.expire(weeklyGrowthKey, WEEKLY_GROWTH_TTL_SECONDS);
}

function getTreesKey(communityName: string): string {
  return `grove:${communityName}:trees`;
}

function getCellKey(communityName: string, cell: GroveCell): string {
  return `grove:${communityName}:cell:${cell.x}:${cell.z}`;
}

function getWateringsKey(communityName: string): string {
  return `grove:${communityName}:waterings`;
}

function getWeeklyGrowthKey(communityName: string, now = Date.now()): string {
  const weekKey = getWeekStart(now).toISOString().slice(0, 10);

  return `grove:${communityName}:weekly-growth:${weekKey}`;
}

function getActivityKey(communityName: string): string {
  return `grove:${communityName}:activity-events`;
}

function getTreeCell(tree: GroveTree): GroveCell {
  if (Number.isFinite(tree.cellX) && Number.isFinite(tree.cellZ)) {
    return {
      x: tree.cellX,
      z: tree.cellZ,
    };
  }

  return getCellFromPosition(tree.x, tree.z);
}

function getCellFromPosition(x: number, z: number): GroveCell {
  return {
    x: Math.floor(x / CELL_SIZE),
    z: Math.floor(z / CELL_SIZE),
  };
}

function parseTree(rawTree: string): GroveTree | null {
  try {
    const value: unknown = JSON.parse(rawTree);

    if (!isGroveTree(value)) {
      return null;
    }

    return normalizeTree(value);
  } catch {
    return null;
  }
}

function normalizeTree(tree: GroveTree): GroveTree {
  const normalizedTree = {
    ...tree,
    treeVariantId: isTreeVariantId(tree.treeVariantId)
      ? tree.treeVariantId
      : DEFAULT_TREE_VARIANT_ID,
    equippedAuraId: isTreeAuraId(tree.equippedAuraId)
      ? tree.equippedAuraId
      : DEFAULT_TREE_AURA_ID,
    growthScore: Number.isFinite(tree.growthScore)
      ? tree.growthScore
      : tree.waterCount,
    wateringStreak: Number.isFinite(tree.wateringStreak)
      ? tree.wateringStreak
      : Math.max(1, tree.waterCount),
    bestWateringStreak: Number.isFinite(tree.bestWateringStreak)
      ? tree.bestWateringStreak
      : Math.max(1, tree.waterCount),
    lastActivityAt: tree.lastActivityAt ?? null,
  };

  if (Number.isFinite(tree.cellX) && Number.isFinite(tree.cellZ)) {
    return normalizedTree;
  }

  const cell = getCellFromPosition(tree.x, tree.z);

  return {
    ...normalizedTree,
    cellX: cell.x,
    cellZ: cell.z,
  };
}

function isGroveTree(value: unknown): value is GroveTree {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.id === 'string' &&
    typeof value.owner === 'string' &&
    (isTreeVariantId(value.treeVariantId) || value.treeVariantId === undefined) &&
    (isTreeAuraId(value.equippedAuraId) || value.equippedAuraId === undefined) &&
    typeof value.waterCount === 'number' &&
    (typeof value.wateringStreak === 'number' ||
      value.wateringStreak === undefined) &&
    (typeof value.bestWateringStreak === 'number' ||
      value.bestWateringStreak === undefined) &&
    (typeof value.growthScore === 'number' || value.growthScore === undefined) &&
    typeof value.createdAt === 'number' &&
    typeof value.lastWateredAt === 'number' &&
    (typeof value.lastActivityAt === 'number' ||
      value.lastActivityAt === null ||
      value.lastActivityAt === undefined) &&
    typeof value.x === 'number' &&
    typeof value.z === 'number' &&
    (typeof value.cellX === 'number' || value.cellX === undefined) &&
    (typeof value.cellZ === 'number' || value.cellZ === undefined) &&
    typeof value.variant === 'number'
  );
}

function isTreeVariantId(value: unknown): value is TreeVariantId {
  return (
    typeof value === 'string' &&
    TREE_VARIANTS.some((treeVariant) => treeVariant.id === value)
  );
}

function isTreeAuraId(value: unknown): value is TreeAuraId {
  return (
    typeof value === 'string' &&
    TREE_AURAS.some((treeAura) => treeAura.id === value)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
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
