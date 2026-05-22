export type TreeVariantId =
  | 'oak'
  | 'pine'
  | 'maple'
  | 'blossom'
  | 'premium-golden'
  | 'premium-snow';

export type TreeAuraId = 'none' | 'fireflies' | 'petal-glow' | 'moonlight';

export type TreeVariantOption = {
  id: TreeVariantId;
  label: string;
  description: string;
  isPremium: boolean;
  sku: string | null;
  priceGold: number | null;
};

export type TreeAuraOption = {
  id: TreeAuraId;
  label: string;
  description: string;
  isPremium: boolean;
  sku: string | null;
  priceGold: number | null;
};

export type TreeTitleId =
  | 'seedling'
  | 'young-tree'
  | 'great-tree'
  | 'ancient-tree'
  | 'giant-tree'
  | 'world-tree';

export type TreeTitleOption = {
  id: TreeTitleId;
  label: string;
  minGrowthScore: number;
};

export type CommunityMissionId =
  | 'daily-water'
  | 'weekly-posts'
  | 'weekly-comments';

export type CommunityMissionWindow = 'daily' | 'weekly';

export type CommunityMissionOption = {
  id: CommunityMissionId;
  label: string;
  description: string;
  target: number;
  unit: string;
  window: CommunityMissionWindow;
};

export type CommunityMissionProgress = CommunityMissionOption & {
  completed: boolean;
  endsAt: number;
  progress: number;
  resetVersion: number;
};

export type CommunityRain = {
  isActive: boolean;
  startedAt: number | null;
  endsAt: number | null;
  bonusGrowth: number;
  sourceMissionLabel: string | null;
};

export type CommunityMissions = {
  missions: CommunityMissionProgress[];
  rain: CommunityRain;
};

export type GroveTree = {
  id: string;
  owner: string;
  treeVariantId: TreeVariantId;
  equippedAuraId: TreeAuraId;
  waterCount: number;
  wateringStreak: number;
  bestWateringStreak: number;
  growthScore: number;
  createdAt: number;
  lastWateredAt: number;
  lastActivityAt: number | null;
  x: number;
  z: number;
  cellX: number;
  cellZ: number;
  variant: number;
};

export type GroveStats = {
  treeCount: number;
  totalWaterings: number;
  tallestTreeOwner: string | null;
};

export type LeaderboardEntry = {
  rank: number;
  username: string;
  score: number;
  treeVariantId: TreeVariantId;
};

export type GroveLeaderboards = {
  tallest: LeaderboardEntry[];
  weeklyGrowth: LeaderboardEntry[];
  bestStreaks: LeaderboardEntry[];
  weekStartsAt: number;
};

export type PlayerState = {
  username: string;
  hasTree: boolean;
  canWater: boolean;
  activeCooldownMs: number;
  fastWaterUntil: number | null;
  waterBoostCredits: number;
  unlockedTreeVariantIds: TreeVariantId[];
  unlockedAuraIds: TreeAuraId[];
  nextWaterAt: number | null;
  msUntilWater: number;
};

export type GroveResponse = {
  type: 'grove';
  communityName: string;
  cooldownMs: number;
  cellSize: number;
  centerCell: GroveCell;
  loadedCells: GroveCell[];
  trees: GroveTree[];
  stats: GroveStats;
  leaderboards: GroveLeaderboards;
  missions: CommunityMissions;
  player: PlayerState;
};

export type WaterTreeResponse = GroveResponse & {
  type: 'grove';
  wateredTree: GroveTree;
  justPlanted: boolean;
};

export type WaterTreeRequest = {
  plantX: number;
  plantZ: number;
  treeVariantId: TreeVariantId;
};

export type GroveStoreProduct = {
  sku: string;
  label: string;
  description: string;
  priceGold: number;
};

export type ApplyWaterBoostResponse = GroveResponse & {
  type: 'grove';
  wateredTree: GroveTree;
  appliedWaterings: number;
};

export type UserActivityStats = {
  type: 'user-stats';
  username: string;
  communityName: string;
  postKarma: number;
  commentKarma: number;
  recentPosts: number;
  recentComments: number;
};

export type FlexCardResponse = {
  type: 'flex-card';
  username: string;
  communityName: string;
  title: string;
  treeVariantLabel: string;
  growthScore: number;
  waterCount: number;
  wateringStreak: number;
  bestWateringStreak: number;
  tallestRank: number | null;
  weeklyRank: number | null;
  auraLabel: string | null;
  shareText: string;
};

export type GroveCell = {
  x: number;
  z: number;
};

export const TREE_VARIANTS: readonly TreeVariantOption[] = [
  {
    id: 'oak',
    label: 'Oak',
    description: 'A classic community tree with a broad green crown.',
    isPremium: false,
    sku: null,
    priceGold: null,
  },
  {
    id: 'pine',
    label: 'Pine',
    description: 'Tall, calm, and perfect for the deeper grove.',
    isPremium: false,
    sku: null,
    priceGold: null,
  },
  {
    id: 'maple',
    label: 'Maple',
    description: 'Warm red leaves that stand out from a distance.',
    isPremium: false,
    sku: null,
    priceGold: null,
  },
  {
    id: 'blossom',
    label: 'Blossom',
    description: 'A bright flowering tree for a softer corner.',
    isPremium: false,
    sku: null,
    priceGold: null,
  },
  {
    id: 'premium-golden',
    label: 'Golden Tree',
    description: 'A luminous premium tree with a polished gold canopy.',
    isPremium: true,
    sku: 'premium_golden_tree',
    priceGold: 250,
  },
  {
    id: 'premium-snow',
    label: 'Snowy Christmas Tree',
    description: 'A festive premium pine dusted with snow.',
    isPremium: true,
    sku: 'premium_snowy_christmas_tree',
    priceGold: 500,
  },
];

export const TREE_AURAS: readonly TreeAuraOption[] = [
  {
    id: 'none',
    label: 'No Aura',
    description: 'Keep your tree clean and natural.',
    isPremium: false,
    sku: null,
    priceGold: null,
  },
  {
    id: 'fireflies',
    label: 'Firefly Aura',
    description: 'Warm sparks orbit your tree at dusk.',
    isPremium: true,
    sku: 'aura_fireflies',
    priceGold: 250,
  },
  {
    id: 'petal-glow',
    label: 'Petal Glow',
    description: 'A soft pink bloom circles the roots.',
    isPremium: true,
    sku: 'aura_petal_glow',
    priceGold: 500,
  },
  {
    id: 'moonlight',
    label: 'Moonlight Ring',
    description: 'A cool silver ring marks your tree from afar.',
    isPremium: true,
    sku: 'aura_moonlight',
    priceGold: 1000,
  },
];

export const COMMUNITY_MISSIONS: readonly CommunityMissionOption[] = [
  {
    id: 'daily-water',
    label: 'Water 50 trees today',
    description: 'Every watering moves the whole grove closer to rain.',
    target: 50,
    unit: 'waterings',
    window: 'daily',
  },
  {
    id: 'weekly-posts',
    label: 'Create 20 posts this week',
    description: 'New posts help summon a community rainstorm.',
    target: 20,
    unit: 'posts',
    window: 'weekly',
  },
  {
    id: 'weekly-comments',
    label: 'Reach 500 comments this week',
    description: 'Conversation feeds the canopy.',
    target: 500,
    unit: 'comments',
    window: 'weekly',
  },
];

export const TREE_TITLES: readonly TreeTitleOption[] = [
  {
    id: 'seedling',
    label: 'Seedling',
    minGrowthScore: 0,
  },
  {
    id: 'young-tree',
    label: 'Young Tree',
    minGrowthScore: 5,
  },
  {
    id: 'great-tree',
    label: 'Great Tree',
    minGrowthScore: 25,
  },
  {
    id: 'ancient-tree',
    label: 'Ancient Tree',
    minGrowthScore: 100,
  },
  {
    id: 'giant-tree',
    label: 'Giant Tree',
    minGrowthScore: 250,
  },
  {
    id: 'world-tree',
    label: 'World Tree',
    minGrowthScore: 600,
  },
];

export function getTreeTitle(growthScore: number): TreeTitleOption {
  const firstTitle = TREE_TITLES.find((title) => title.id === 'seedling');

  if (!firstTitle) {
    throw new Error('Tree title catalog is empty.');
  }

  let currentTitle = firstTitle;

  for (const title of TREE_TITLES) {
    if (growthScore >= title.minGrowthScore) {
      currentTitle = title;
    }
  }

  return currentTitle;
}
