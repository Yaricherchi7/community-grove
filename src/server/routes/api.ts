import { Hono } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import type {
  FlexCardResponse,
  GroveCell,
  GroveLeaderboards,
  GroveStoreProduct,
  GroveResponse,
  GroveStats,
  GroveTree,
  LeaderboardEntry,
  PlayerState,
  TreeVariantId,
  TreeAuraId,
  UserActivityStats,
  ApplyWaterBoostResponse,
  WaterTreeRequest,
  WaterTreeResponse,
} from '../../shared/api';
import { TREE_AURAS, TREE_VARIANTS, getTreeTitle } from '../../shared/api';
import {
  getCommunityMissions,
  getRainBonusGrowth,
  incrementCommunityMission,
} from '../core/communityMissions';

const WATER_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const FAST_WATER_COOLDOWN_MS = 2 * 60 * 60 * 1000;
const WATER_BOOST_PACK_SIZE = 5;
const CELL_SIZE = 34;
const LOAD_RADIUS_CELLS = 1;
const MAX_RENDERED_TREES = 220;
const MIN_TREE_SPACING = 4.8;
const DEFAULT_TREE_VARIANT_ID: TreeVariantId = 'oak';
const DEFAULT_TREE_AURA_ID: TreeAuraId = 'none';
const LEADERBOARD_LIMIT = 5;
const WEEKLY_GROWTH_TTL_SECONDS = 60 * 60 * 24 * 70;
const STREAK_GRACE_MS = WATER_COOLDOWN_MS * 2;
const STORE_PRODUCTS: GroveStoreProduct[] = [
  {
    sku: 'water_boost_5x',
    label: '5x Water Boost',
    description: 'Instantly water your tree 5 times.',
    priceGold: 250,
  },
  {
    sku: 'fast_watering_3d',
    label: 'Fast Watering',
    description: 'Water every 2 hours for 3 days.',
    priceGold: 500,
  },
];

type ErrorResponse = {
  status: 'error';
  message: string;
};

type GroveContext = {
  communityName: string;
  username: string;
};

type GroveViewport = {
  x: number;
  z: number;
  cell: GroveCell;
};

export const api = new Hono();

api.get('/grove', async (c) => {
  const groveContext = await getGroveContext();

  if (!groveContext) {
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'subredditName is required but missing from context',
      },
      400
    );
  }

  try {
    return c.json<GroveResponse>(
      await buildGroveResponse(groveContext, getViewportFromRequest(c.req.query()))
    );
  } catch (error) {
    console.error(
      `API Grove Error for community ${groveContext.communityName}:`,
      error
    );
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'Could not load this community grove',
      },
      400
    );
  }
});

api.post('/water', async (c) => {
  const groveContext = await getGroveContext();

  if (!groveContext) {
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'subredditName is required',
      },
      400
    );
  }

  try {
    const now = Date.now();
    const treeKey = getTreesKey(groveContext.communityName);
    const existingTree = await getPlayerTree(treeKey, groveContext.username);
    const waterRequest = await getWaterTreeRequest(c);
    const rainBonusGrowth = await getRainBonusGrowth(
      groveContext.communityName,
      now
    );
    const waterGrowth = 1 + rainBonusGrowth;
    const cooldownMs = await getActiveCooldownMs(groveContext, now);

    if (existingTree && now - existingTree.lastWateredAt < cooldownMs) {
      const response = await buildGroveResponse(
        groveContext,
        getViewportFromTree(existingTree),
        [existingTree]
      );
      const hoursLeft = Math.ceil(response.player.msUntilWater / (60 * 60 * 1000));

      return c.json<ErrorResponse>(
        {
          status: 'error',
          message: `Your tree needs time to drink. Try again in about ${hoursLeft}h.`,
        },
        429
      );
    }

    if (
      !existingTree &&
      !(await canUseTreeVariant(
        groveContext.username,
        waterRequest.treeVariantId
      ))
    ) {
      return c.json<ErrorResponse>(
        {
          status: 'error',
          message: 'Unlock this premium tree before planting it.',
        },
        403
      );
    }

    const wateredTree = existingTree
      ? growExistingTreeFromWater(existingTree, now, waterGrowth)
      : createTree(groveContext.username, now, waterRequest, waterGrowth);

    if (!existingTree) {
      const isPlantingSpotOpen = await canPlantTreeAt(
        groveContext.communityName,
        wateredTree
      );

      if (!isPlantingSpotOpen) {
        return c.json<ErrorResponse>(
          {
            status: 'error',
            message: 'You cannot plant here. Give the trees a little more room.',
          },
          409
        );
      }
    }

    await saveTree(
      groveContext.communityName,
      wateredTree,
      !existingTree,
      waterGrowth
    );
    await incrementCommunityMission(
      groveContext.communityName,
      'daily-water',
      1,
      now
    );

    const grove = await buildGroveResponse(
      groveContext,
      getViewportFromTree(wateredTree),
      [wateredTree]
    );

    return c.json<WaterTreeResponse>({
      ...grove,
      wateredTree,
      justPlanted: !existingTree,
    });
  } catch (error) {
    console.error(
      `API Water Error for community ${groveContext.communityName}:`,
      error
    );
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'Could not water this tree',
      },
      400
    );
  }
});

api.get('/user/:username/stats', async (c) => {
  const username = c.req.param('username');
  const communityName = context.subredditName ?? '';

  try {
    const [recentPosts, recentComments] = await Promise.all([
      reddit
        .getPostsByUser({
          username,
          sort: 'new',
          timeframe: 'all',
          limit: 100,
          pageSize: 25,
        })
        .get(100),
      reddit
        .getCommentsByUser({
          username,
          sort: 'new',
          timeframe: 'all',
          limit: 100,
          pageSize: 25,
        })
        .get(100),
    ]);
    const communityPosts = recentPosts.filter(
      (post) => post.subredditName.toLowerCase() === communityName.toLowerCase()
    );
    const communityComments = recentComments.filter(
      (comment) =>
        comment.subredditName.toLowerCase() === communityName.toLowerCase()
    );
    const communityKarma = await getCommunityKarma(username, communityPosts, communityComments);

    return c.json<UserActivityStats>({
      type: 'user-stats',
      username,
      communityName,
      postKarma: communityKarma.postKarma,
      commentKarma: communityKarma.commentKarma,
      recentPosts: communityPosts.length,
      recentComments: communityComments.length,
    });
  } catch (error) {
    console.error(`API User Stats Error for ${username}:`, error);
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'Could not load this user',
      },
      400
    );
  }
});

api.get('/store/products', (c) => {
  return c.json<GroveStoreProduct[]>(STORE_PRODUCTS);
});

api.post('/cosmetics/aura/equip', async (c) => {
  const groveContext = await getGroveContext();

  if (!groveContext) {
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'subredditName is required',
      },
      400
    );
  }

  try {
    const body: unknown = await c.req.json();
    const auraId = getAuraIdFromEquipRequest(body);

    if (!auraId) {
      return c.json<ErrorResponse>(
        {
          status: 'error',
          message: 'Choose a valid aura.',
        },
        400
      );
    }

    if (!(await canUseTreeAura(groveContext.username, auraId))) {
      return c.json<ErrorResponse>(
        {
          status: 'error',
          message: 'Unlock this aura before equipping it.',
        },
        403
      );
    }

    const treeKey = getTreesKey(groveContext.communityName);
    const existingTree = await getPlayerTree(treeKey, groveContext.username);

    if (!existingTree) {
      return c.json<ErrorResponse>(
        {
          status: 'error',
          message: 'Plant a tree before equipping cosmetics.',
        },
        409
      );
    }

    const equippedTree = {
      ...existingTree,
      equippedAuraId: auraId,
    };
    const serializedTree = JSON.stringify(equippedTree);

    await Promise.all([
      redis.hSet(treeKey, {
        [equippedTree.owner]: serializedTree,
      }),
      redis.hSet(getCellKey(groveContext.communityName, getTreeCell(equippedTree)), {
        [equippedTree.owner]: serializedTree,
      }),
    ]);

    return c.json<GroveResponse>(
      await buildGroveResponse(
        groveContext,
        getViewportFromTree(equippedTree),
        [equippedTree]
      )
    );
  } catch (error) {
    console.error(
      `API Equip Aura Error for community ${groveContext.communityName}:`,
      error
    );
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'Could not equip this aura',
      },
      400
    );
  }
});

api.get('/flex-card', async (c) => {
  const groveContext = await getGroveContext();

  if (!groveContext) {
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'subredditName is required',
      },
      400
    );
  }

  try {
    const tree = await getPlayerTree(
      getTreesKey(groveContext.communityName),
      groveContext.username
    );

    if (!tree) {
      return c.json<ErrorResponse>(
        {
          status: 'error',
          message: 'Plant a tree before flexing it.',
        },
        409
      );
    }

    return c.json<FlexCardResponse>(
      await buildFlexCardResponse(groveContext, tree)
    );
  } catch (error) {
    console.error(
      `API Flex Card Error for community ${groveContext.communityName}:`,
      error
    );
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'Could not build your flex card',
      },
      400
    );
  }
});

api.post('/boosts/water/apply', async (c) => {
  const groveContext = await getGroveContext();

  if (!groveContext) {
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'subredditName is required',
      },
      400
    );
  }

  try {
    const now = Date.now();
    const boostKey = getBoostsKey(groveContext.communityName, groveContext.username);
    const waterBoostCredits = await getWaterBoostCredits(boostKey);

    if (waterBoostCredits < WATER_BOOST_PACK_SIZE) {
      return c.json<ErrorResponse>(
        {
          status: 'error',
          message: 'Buy a 5x Water Boost before using it.',
        },
        402
      );
    }

    const treeKey = getTreesKey(groveContext.communityName);
    const existingTree = await getPlayerTree(treeKey, groveContext.username);

    if (!existingTree) {
      return c.json<ErrorResponse>(
        {
          status: 'error',
          message: 'Plant a tree before using a Water Boost.',
        },
        409
      );
    }

    const rainBonusGrowth = await getRainBonusGrowth(
      groveContext.communityName,
      now
    );
    const waterGrowth = (1 + rainBonusGrowth) * WATER_BOOST_PACK_SIZE;
    const wateredTree = growExistingTreeFromWaterCount(
      existingTree,
      now,
      waterGrowth,
      WATER_BOOST_PACK_SIZE
    );

    await saveTree(
      groveContext.communityName,
      wateredTree,
      false,
      waterGrowth,
      WATER_BOOST_PACK_SIZE
    );
    await redis.hIncrBy(boostKey, 'waterBoostCredits', -WATER_BOOST_PACK_SIZE);
    await incrementCommunityMission(
      groveContext.communityName,
      'daily-water',
      WATER_BOOST_PACK_SIZE,
      now
    );

    const grove = await buildGroveResponse(
      groveContext,
      getViewportFromTree(wateredTree),
      [wateredTree]
    );

    return c.json<ApplyWaterBoostResponse>({
      ...grove,
      wateredTree,
      appliedWaterings: WATER_BOOST_PACK_SIZE,
    });
  } catch (error) {
    console.error(
      `API Water Boost Error for community ${groveContext.communityName}:`,
      error
    );
    return c.json<ErrorResponse>(
      {
        status: 'error',
        message: 'Could not apply this Water Boost',
      },
      400
    );
  }
});

async function buildFlexCardResponse(
  groveContext: GroveContext,
  tree: GroveTree
): Promise<FlexCardResponse> {
  const [tallestRank, weeklyRank] = await Promise.all([
    getReverseLeaderboardRank(getWateringsKey(groveContext.communityName), tree.owner),
    getReverseLeaderboardRank(
      getWeeklyGrowthKey(groveContext.communityName),
      tree.owner
    ),
  ]);
  const title = getTreeTitle(tree.growthScore).label;
  const treeVariantLabel = getTreeVariantLabel(tree.treeVariantId);
  const auraLabel = getTreeAuraLabel(tree.equippedAuraId);
  const shareText = [
    `u/${tree.owner}'s ${title}`,
    `${treeVariantLabel} in r/${groveContext.communityName}`,
    auraLabel ? `Cosmetic: ${auraLabel}` : null,
    `${formatFlexNumber(tree.growthScore)} growth - ${tree.waterCount} waterings - ${tree.wateringStreak}x streak`,
    tallestRank ? `Tallest rank: #${tallestRank}` : null,
    weeklyRank ? `Weekly growth rank: #${weeklyRank}` : null,
    'Come grow yours in Community Grove.',
  ]
    .filter((line) => line !== null)
    .join('\n');

  return {
    type: 'flex-card',
    username: tree.owner,
    communityName: groveContext.communityName,
    title,
    treeVariantLabel,
    growthScore: tree.growthScore,
    waterCount: tree.waterCount,
    wateringStreak: tree.wateringStreak,
    bestWateringStreak: tree.bestWateringStreak,
    tallestRank,
    weeklyRank,
    auraLabel,
    shareText,
  };
}

async function getCommunityKarma(
  username: string,
  communityPosts: { score: number }[],
  communityComments: { score: number }[]
): Promise<{ postKarma: number; commentKarma: number }> {
  try {
    const karma = await reddit.getUserKarmaFromCurrentSubreddit(username);

    return {
      postKarma: karma.fromPosts ?? 0,
      commentKarma: karma.fromComments ?? 0,
    };
  } catch {
    return {
      postKarma: communityPosts.reduce((total, post) => total + post.score, 0),
      commentKarma: communityComments.reduce(
        (total, comment) => total + comment.score,
        0
      ),
    };
  }
}

async function getGroveContext(): Promise<GroveContext | null> {
  const { subredditName } = context;

  if (!subredditName) {
    console.error('API Error: subredditName not found in devvit context');
    return null;
  }

  const username = (await reddit.getCurrentUsername()) ?? 'anonymous';

  return {
    communityName: subredditName.toLowerCase(),
    username,
  };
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

function getBestStreaksKey(communityName: string): string {
  return `grove:${communityName}:best-streaks`;
}

function getMetaKey(communityName: string): string {
  return `grove:${communityName}:meta`;
}

async function getPlayerTree(
  treeKey: string,
  username: string
): Promise<GroveTree | null> {
  const rawTree = await redis.hGet(treeKey, username);

  if (!rawTree) {
    return null;
  }

  return parseTree(rawTree);
}

async function buildGroveResponse(
  groveContext: GroveContext,
  viewport: GroveViewport,
  newestTrees: GroveTree[] = []
): Promise<GroveResponse> {
  const newestByOwner = new Map(newestTrees.map((tree) => [tree.owner, tree]));
  const loadedCells = getLoadedCells(viewport.cell);
  const cellTreeMaps = await Promise.all(
    loadedCells.map((cell) => redis.hGetAll(getCellKey(groveContext.communityName, cell)))
  );
  const visibleTrees = cellTreeMaps
    .flatMap((treeMap) => Object.entries(treeMap ?? {}))
    .map(([owner, rawTree]) => newestByOwner.get(owner) ?? parseTree(rawTree))
    .filter((tree) => tree !== null);

  const playerTree =
    newestByOwner.get(groveContext.username) ??
    visibleTrees.find((tree) => tree.owner === groveContext.username) ??
    (await getPlayerTree(getTreesKey(groveContext.communityName), groveContext.username)) ??
    null;
  const renderedTrees = getRenderedTrees(visibleTrees, playerTree, viewport);

  return {
    type: 'grove',
    communityName: groveContext.communityName,
    cooldownMs: await getActiveCooldownMs(groveContext),
    cellSize: CELL_SIZE,
    centerCell: viewport.cell,
    loadedCells,
    trees: renderedTrees,
    stats: await getStats(groveContext.communityName),
    leaderboards: await getLeaderboards(groveContext.communityName),
    missions: await getCommunityMissions(groveContext.communityName),
    player: await getPlayerState(groveContext, playerTree),
  };
}

function getRenderedTrees(
  visibleTrees: GroveTree[],
  playerTree: GroveTree | null,
  viewport: GroveViewport
): GroveTree[] {
  const uniqueTrees = new Map(visibleTrees.map((tree) => [tree.owner, tree]));

  if (playerTree) {
    uniqueTrees.set(playerTree.owner, playerTree);
  }

  const renderedTrees = [...uniqueTrees.values()]
    .sort((a, b) => getTreeDistance(a, viewport) - getTreeDistance(b, viewport))
    .slice(0, MAX_RENDERED_TREES);

  if (
    !playerTree ||
    renderedTrees.some((tree) => tree.owner === playerTree.owner) ||
    renderedTrees.length < MAX_RENDERED_TREES
  ) {
    return renderedTrees;
  }

  return [...renderedTrees.slice(0, MAX_RENDERED_TREES - 1), playerTree];
}

async function getStats(communityName: string): Promise<GroveStats> {
  const metaKey = getMetaKey(communityName);
  const [treeCountRaw, totalWateringsRaw, tallestTrees] = await Promise.all([
    redis.hGet(metaKey, 'treeCount'),
    redis.hGet(metaKey, 'totalWaterings'),
    redis.zRange(getWateringsKey(communityName), 0, 0, {
      by: 'rank',
      reverse: true,
    }),
  ]);

  return {
    treeCount: parseStoredNumber(treeCountRaw),
    totalWaterings: parseStoredNumber(totalWateringsRaw),
    tallestTreeOwner: tallestTrees[0]?.member ?? null,
  };
}

async function getLeaderboards(
  communityName: string
): Promise<GroveLeaderboards> {
  const weekStart = getWeekStart(Date.now());
  const [tallest, weeklyGrowth, bestStreaks] = await Promise.all([
    getLeaderboardEntries(communityName, getWateringsKey(communityName)),
    getLeaderboardEntries(communityName, getWeeklyGrowthKey(communityName)),
    getLeaderboardEntries(communityName, getBestStreaksKey(communityName)),
  ]);

  return {
    tallest,
    weeklyGrowth,
    bestStreaks,
    weekStartsAt: weekStart.getTime(),
  };
}

async function getLeaderboardEntries(
  communityName: string,
  key: string
): Promise<LeaderboardEntry[]> {
  const rankedMembers = await redis.zRange(key, 0, LEADERBOARD_LIMIT - 1, {
    by: 'rank',
    reverse: true,
  });
  const treeKey = getTreesKey(communityName);
  const rawTrees = await Promise.all(
    rankedMembers.map((member) => redis.hGet(treeKey, member.member))
  );

  return rankedMembers
    .map((member, index) => {
      const rawTree = rawTrees[index];
      const tree = rawTree ? parseTree(rawTree) : null;

      if (!tree) {
        return null;
      }

      return {
        rank: index + 1,
        username: member.member,
        score: parseFiniteStoredNumber(member.score, 0),
        treeVariantId: tree.treeVariantId,
      };
    })
    .filter((entry) => entry !== null);
}

async function getPlayerState(
  groveContext: GroveContext,
  tree: GroveTree | null
): Promise<PlayerState> {
  const now = Date.now();
  const [unlockedTreeVariantIds, boostState] = await Promise.all([
    getUnlockedTreeVariantIds(groveContext.username),
    getBoostState(groveContext),
  ]);
  const unlockedAuraIds = await getUnlockedTreeAuraIds(groveContext.username);
  const activeCooldownMs =
    boostState.fastWaterUntil !== null && boostState.fastWaterUntil > now
      ? FAST_WATER_COOLDOWN_MS
      : WATER_COOLDOWN_MS;

  if (!tree) {
    return {
      username: groveContext.username,
      hasTree: false,
      canWater: true,
      activeCooldownMs,
      fastWaterUntil: boostState.fastWaterUntil,
      waterBoostCredits: boostState.waterBoostCredits,
      unlockedTreeVariantIds,
      unlockedAuraIds,
      nextWaterAt: null,
      msUntilWater: 0,
    };
  }

  const nextWaterAt = tree.lastWateredAt + activeCooldownMs;
  const msUntilWater = Math.max(0, nextWaterAt - now);

  return {
    username: groveContext.username,
    hasTree: true,
    canWater: msUntilWater === 0,
    activeCooldownMs,
    fastWaterUntil: boostState.fastWaterUntil,
    waterBoostCredits: boostState.waterBoostCredits,
    unlockedTreeVariantIds,
    unlockedAuraIds,
    nextWaterAt,
    msUntilWater,
  };
}

async function saveTree(
  communityName: string,
  tree: GroveTree,
  isNewTree: boolean,
  growthDelta: number,
  wateringCount = 1
): Promise<void> {
  const serializedTree = JSON.stringify(tree);
  const metaKey = getMetaKey(communityName);
  const weeklyGrowthKey = getWeeklyGrowthKey(communityName);

  await Promise.all([
    redis.hSet(getTreesKey(communityName), {
      [tree.owner]: serializedTree,
    }),
    redis.hSet(getCellKey(communityName, getTreeCell(tree)), {
      [tree.owner]: serializedTree,
    }),
    redis.zAdd(getWateringsKey(communityName), {
      member: tree.owner,
      score: tree.growthScore,
    }),
    redis.zAdd(getBestStreaksKey(communityName), {
      member: tree.owner,
      score: tree.bestWateringStreak,
    }),
    recordWeeklyGrowth(weeklyGrowthKey, tree.owner, growthDelta),
    redis.hIncrBy(metaKey, 'totalWaterings', wateringCount),
    isNewTree ? redis.hIncrBy(metaKey, 'treeCount', 1) : Promise.resolve(0),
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

async function canPlantTreeAt(
  communityName: string,
  candidateTree: GroveTree
): Promise<boolean> {
  const nearbyCells = getLoadedCells(getTreeCell(candidateTree));
  const cellTreeMaps = await Promise.all(
    nearbyCells.map((cell) => redis.hGetAll(getCellKey(communityName, cell)))
  );
  const nearbyTrees = cellTreeMaps
    .flatMap((treeMap) => Object.values(treeMap ?? {}))
    .map(parseTree)
    .filter((tree) => tree !== null);

  return nearbyTrees.every(
    (tree) =>
      tree.owner === candidateTree.owner ||
      Math.hypot(tree.x - candidateTree.x, tree.z - candidateTree.z) >=
        MIN_TREE_SPACING
  );
}

function createTree(
  owner: string,
  now: number,
  waterRequest: WaterTreeRequest,
  growthScore: number
): GroveTree {
  const seed = hashText(owner);
  const x = waterRequest.plantX;
  const z = waterRequest.plantZ;
  const cell = getCellFromPosition(x, z);

  return {
    id: `tree-${seed.toString(36)}`,
    owner,
    treeVariantId: waterRequest.treeVariantId,
    equippedAuraId: DEFAULT_TREE_AURA_ID,
    waterCount: 1,
    wateringStreak: 1,
    bestWateringStreak: 1,
    growthScore,
    createdAt: now,
    lastWateredAt: now,
    lastActivityAt: null,
    x,
    z,
    cellX: cell.x,
    cellZ: cell.z,
    variant: Math.floor(seedToUnit(seed, 3) * 4),
  };
}

function growExistingTreeFromWater(
  tree: GroveTree,
  now: number,
  growthDelta: number
): GroveTree {
  return growExistingTreeFromWaterCount(tree, now, growthDelta, 1);
}

function growExistingTreeFromWaterCount(
  tree: GroveTree,
  now: number,
  growthDelta: number,
  wateringCount: number
): GroveTree {
  const wateringStreak = getNextWateringStreak(tree, now, wateringCount);

  return {
    ...tree,
    waterCount: tree.waterCount + wateringCount,
    wateringStreak,
    bestWateringStreak: Math.max(tree.bestWateringStreak, wateringStreak),
    growthScore: tree.growthScore + growthDelta,
    lastWateredAt: now,
  };
}

function getNextWateringStreak(
  tree: GroveTree,
  now: number,
  wateringCount: number
): number {
  const didKeepStreak = now - tree.lastWateredAt <= STREAK_GRACE_MS;

  return didKeepStreak
    ? tree.wateringStreak + wateringCount
    : wateringCount;
}

function parseTree(rawTree: string): GroveTree | null {
  try {
    const value: unknown = JSON.parse(rawTree);
    return normalizeTree(value);
  } catch {
    return null;
  }
}

function normalizeTree(value: unknown): GroveTree | null {
  if (!isRecord(value)) {
    return null;
  }

  if (typeof value.owner !== 'string') {
    return null;
  }

  const seed = hashText(value.owner);
  const waterCount = parseFiniteStoredNumber(value.waterCount, 1);
  const x = parseFiniteStoredNumber(value.x, seedToSignedRange(seed, 1, 8));
  const z = parseFiniteStoredNumber(value.z, seedToSignedRange(seed, 2, 8));
  const cell = getCellFromPosition(x, z);
  const createdAt = parseFiniteStoredNumber(value.createdAt, Date.now());
  const lastWateredAt = parseFiniteStoredNumber(value.lastWateredAt, createdAt);
  const lastActivityAt = parseNullableFiniteStoredNumber(value.lastActivityAt);

  return {
    id: typeof value.id === 'string' ? value.id : `tree-${seed.toString(36)}`,
    owner: value.owner,
    treeVariantId: isTreeVariantId(value.treeVariantId)
      ? value.treeVariantId
      : DEFAULT_TREE_VARIANT_ID,
    equippedAuraId: isTreeAuraId(value.equippedAuraId)
      ? value.equippedAuraId
      : DEFAULT_TREE_AURA_ID,
    waterCount,
    wateringStreak: parseFiniteStoredNumber(
      value.wateringStreak,
      Math.max(1, waterCount)
    ),
    bestWateringStreak: parseFiniteStoredNumber(
      value.bestWateringStreak,
      Math.max(1, waterCount)
    ),
    growthScore: parseFiniteStoredNumber(value.growthScore, waterCount),
    createdAt,
    lastWateredAt,
    lastActivityAt,
    x,
    z,
    cellX: parseFiniteStoredNumber(value.cellX, cell.x),
    cellZ: parseFiniteStoredNumber(value.cellZ, cell.z),
    variant: Math.floor(parseFiniteStoredNumber(value.variant, seedToUnit(seed, 3) * 4)),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function hashText(text: string): number {
  let hash = 2166136261;

  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return hash >>> 0;
}

function seedToUnit(seed: number, salt: number): number {
  const mixed = Math.imul(seed ^ Math.imul(salt, 2654435761), 2246822507);
  return ((mixed >>> 0) % 10000) / 10000;
}

function seedToSignedRange(seed: number, salt: number, radius: number): number {
  return (seedToUnit(seed, salt) - 0.5) * radius * 2;
}

function parseFiniteStoredNumber(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  return fallback;
}

function parseNullableFiniteStoredNumber(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }

  const parsed = parseFiniteStoredNumber(value, Number.NaN);
  return Number.isFinite(parsed) ? parsed : null;
}

async function getWaterTreeRequest(c: {
  req: { json: () => Promise<unknown> };
}): Promise<WaterTreeRequest> {
  try {
    const body: unknown = await c.req.json();

    if (isWaterTreeRequest(body)) {
      return body;
    }
  } catch {
    return { plantX: 0, plantZ: 0, treeVariantId: DEFAULT_TREE_VARIANT_ID };
  }

  return { plantX: 0, plantZ: 0, treeVariantId: DEFAULT_TREE_VARIANT_ID };
}

function isWaterTreeRequest(value: unknown): value is WaterTreeRequest {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.plantX === 'number' &&
    Number.isFinite(value.plantX) &&
    typeof value.plantZ === 'number' &&
    Number.isFinite(value.plantZ) &&
    isTreeVariantId(value.treeVariantId)
  );
}

async function canUseTreeVariant(
  username: string,
  treeVariantId: TreeVariantId
): Promise<boolean> {
  const treeVariant = TREE_VARIANTS.find((variant) => variant.id === treeVariantId);

  if (!treeVariant?.isPremium) {
    return true;
  }

  const unlockedTreeVariantIds = await getUnlockedTreeVariantIds(username);
  return unlockedTreeVariantIds.includes(treeVariantId);
}

async function getUnlockedTreeVariantIds(
  username: string
): Promise<TreeVariantId[]> {
  const unlockedPremiumTrees = await redis.hGetAll(getPremiumTreesKey(username));

  return TREE_VARIANTS.filter(
    (variant) => !variant.isPremium || unlockedPremiumTrees?.[variant.id]
  ).map((variant) => variant.id);
}

async function getUnlockedTreeAuraIds(username: string): Promise<TreeAuraId[]> {
  const unlockedPremiumAuras = await redis.hGetAll(getPremiumCosmeticsKey(username));

  return TREE_AURAS.filter(
    (aura) => !aura.isPremium || unlockedPremiumAuras?.[aura.id]
  ).map((aura) => aura.id);
}

async function canUseTreeAura(
  username: string,
  auraId: TreeAuraId
): Promise<boolean> {
  const aura = TREE_AURAS.find((candidate) => candidate.id === auraId);

  if (!aura?.isPremium) {
    return true;
  }

  const unlockedAuraIds = await getUnlockedTreeAuraIds(username);
  return unlockedAuraIds.includes(auraId);
}

type BoostState = {
  fastWaterUntil: number | null;
  waterBoostCredits: number;
};

async function getBoostState(groveContext: GroveContext): Promise<BoostState> {
  const boostKey = getBoostsKey(groveContext.communityName, groveContext.username);
  const rawBoosts = await redis.hGetAll(boostKey);
  const fastWaterUntil = parseNullableFiniteStoredNumber(rawBoosts?.fastWaterUntil);

  return {
    fastWaterUntil,
    waterBoostCredits: parseFiniteStoredNumber(rawBoosts?.waterBoostCredits, 0),
  };
}

async function getActiveCooldownMs(
  groveContext: GroveContext,
  now = Date.now()
): Promise<number> {
  const boostState = await getBoostState(groveContext);

  return boostState.fastWaterUntil !== null && boostState.fastWaterUntil > now
    ? FAST_WATER_COOLDOWN_MS
    : WATER_COOLDOWN_MS;
}

async function getWaterBoostCredits(boostKey: string): Promise<number> {
  const rawCredits = await redis.hGet(boostKey, 'waterBoostCredits');
  return parseFiniteStoredNumber(rawCredits, 0);
}

function getPremiumTreesKey(username: string): string {
  return `premium-trees:${username.toLowerCase()}`;
}

function getPremiumCosmeticsKey(username: string): string {
  return `premium-cosmetics:${username.toLowerCase()}`;
}

function getBoostsKey(communityName: string, username: string): string {
  return `boosts:${communityName.toLowerCase()}:${username.toLowerCase()}`;
}

async function getReverseLeaderboardRank(
  leaderboardKey: string,
  username: string
): Promise<number | null> {
  const [ascendingRank, memberCount] = await Promise.all([
    redis.zRank(leaderboardKey, username),
    redis.zCard(leaderboardKey),
  ]);

  if (ascendingRank === undefined || memberCount === 0) {
    return null;
  }

  return memberCount - ascendingRank;
}

function getTreeVariantLabel(treeVariantId: TreeVariantId): string {
  return (
    TREE_VARIANTS.find((variant) => variant.id === treeVariantId)?.label ?? 'Tree'
  );
}

function getTreeAuraLabel(treeAuraId: TreeAuraId): string | null {
  if (treeAuraId === 'none') {
    return null;
  }

  return TREE_AURAS.find((aura) => aura.id === treeAuraId)?.label ?? null;
}

function formatFlexNumber(value: number): string {
  if (Number.isInteger(value)) {
    return value.toString();
  }

  return value.toFixed(1);
}

function isTreeVariantId(value: unknown): value is TreeVariantId {
  return (
    typeof value === 'string' &&
    TREE_VARIANTS.some((variant) => variant.id === value)
  );
}

function isTreeAuraId(value: unknown): value is TreeAuraId {
  return (
    typeof value === 'string' &&
    TREE_AURAS.some((aura) => aura.id === value)
  );
}

function getAuraIdFromEquipRequest(value: unknown): TreeAuraId | null {
  if (!isRecord(value)) {
    return null;
  }

  return isTreeAuraId(value.auraId) ? value.auraId : null;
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

function getViewportFromRequest(query: Record<string, string>): GroveViewport {
  const x = parseFiniteQueryNumber(query.x);
  const z = parseFiniteQueryNumber(query.z);

  return {
    x,
    z,
    cell: getCellFromPosition(x, z),
  };
}

function getViewportFromTree(tree: GroveTree): GroveViewport {
  return {
    x: tree.x,
    z: tree.z,
    cell: getTreeCell(tree),
  };
}

function getLoadedCells(centerCell: GroveCell): GroveCell[] {
  const cells: GroveCell[] = [];

  for (
    let cellZ = centerCell.z - LOAD_RADIUS_CELLS;
    cellZ <= centerCell.z + LOAD_RADIUS_CELLS;
    cellZ += 1
  ) {
    for (
      let cellX = centerCell.x - LOAD_RADIUS_CELLS;
      cellX <= centerCell.x + LOAD_RADIUS_CELLS;
      cellX += 1
    ) {
      cells.push({ x: cellX, z: cellZ });
    }
  }

  return cells;
}

function getTreeDistance(tree: GroveTree, viewport: GroveViewport): number {
  const distance = Math.hypot(tree.x - viewport.x, tree.z - viewport.z);
  return distance - Math.min(tree.growthScore, 60) * 0.18;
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

function parseFiniteQueryNumber(value: string | undefined): number {
  if (!value) {
    return 0;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseStoredNumber(value: string | undefined): number {
  if (!value) {
    return 0;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
