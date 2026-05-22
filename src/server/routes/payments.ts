import { Hono } from 'hono';
import { redis } from '@devvit/web/server';
import type { PaymentHandlerResponse } from '@devvit/web/server';
import type { TreeAuraId, TreeVariantId } from '../../shared/api';
import { TREE_AURAS, TREE_VARIANTS } from '../../shared/api';

export const paymentsRoutes = new Hono();

const WATER_BOOST_SKU = 'water_boost_5x';
const FAST_WATERING_SKU = 'fast_watering_3d';
const WATER_BOOST_CREDITS = 5;
const FAST_WATERING_DURATION_MS = 3 * 24 * 60 * 60 * 1000;
const PAID_ORDER_STATUS = 3;
const PAID_ORDER_STATUS_NAME = 'PAID';

type PaymentOrderProduct = {
  sku?: string;
};

type PaymentOrder = {
  id: string;
  metadata?: Record<string, string>;
  products: PaymentOrderProduct[];
  status: number | string;
};

paymentsRoutes.post('/fulfill', async (c) => {
  const order = await c.req.json<PaymentOrder>();
  const purchasedSku = order.products[0]?.sku;
  const treeVariantId = getTreeVariantIdFromOrder(order);
  const treeAuraId = getTreeAuraIdFromOrder(order);
  const username = order.metadata?.username;
  const communityName = order.metadata?.communityName;

  if (!isPaidOrderStatus(order.status)) {
    return c.json<PaymentHandlerResponse>(
      { success: false, reason: 'Order has not been paid.' },
      400
    );
  }

  if (!username) {
    return c.json<PaymentHandlerResponse>(
      { success: false, reason: 'Could not identify this buyer.' },
      400
    );
  }

  if (purchasedSku === WATER_BOOST_SKU || purchasedSku === FAST_WATERING_SKU) {
    if (!communityName) {
      return c.json<PaymentHandlerResponse>(
        { success: false, reason: 'Could not apply this boost here.' },
        400
      );
    }

    await fulfillBoostOrder(purchasedSku, username, communityName, order.id);
    return c.json<PaymentHandlerResponse>({ success: true });
  }

  if (treeAuraId) {
    await redis.hSet(getPremiumCosmeticsKey(username), {
      [treeAuraId]: order.id,
    });

    return c.json<PaymentHandlerResponse>({ success: true });
  }

  if (!treeVariantId) {
    return c.json<PaymentHandlerResponse>(
      { success: false, reason: 'Could not unlock this purchase.' },
      400
    );
  }

  await redis.hSet(getPremiumTreesKey(username), {
    [treeVariantId]: order.id,
  });

  return c.json<PaymentHandlerResponse>({ success: true });
});

paymentsRoutes.post('/refund', async (c) => {
  const order = await c.req.json<PaymentOrder>();
  const purchasedSku = order.products[0]?.sku;
  const treeVariantId = getTreeVariantIdFromOrder(order);
  const treeAuraId = getTreeAuraIdFromOrder(order);
  const username = order.metadata?.username;
  const communityName = order.metadata?.communityName;

  if (username && communityName) {
    await refundBoostOrder(purchasedSku, username, communityName, order.id);
  }

  if (username && treeVariantId) {
    await redis.hDel(getPremiumTreesKey(username), [treeVariantId]);
  }

  if (username && treeAuraId) {
    await redis.hDel(getPremiumCosmeticsKey(username), [treeAuraId]);
  }

  return c.json<PaymentHandlerResponse>({ success: true });
});

async function fulfillBoostOrder(
  sku: string | undefined,
  username: string,
  communityName: string,
  orderId: string
): Promise<void> {
  const boostKey = getBoostsKey(communityName, username);

  if (sku === WATER_BOOST_SKU) {
    await redis.hIncrBy(boostKey, 'waterBoostCredits', WATER_BOOST_CREDITS);
    return;
  }

  if (sku === FAST_WATERING_SKU) {
    const existingUntil = await redis.hGet(boostKey, 'fastWaterUntil');
    const currentUntil = parseFiniteStoredNumber(existingUntil, Date.now());
    const nextUntil = Math.max(currentUntil, Date.now()) + FAST_WATERING_DURATION_MS;
    await redis.hSet(boostKey, {
      fastWaterUntil: nextUntil.toString(),
      fastWaterOrderId: orderId,
    });
  }
}

async function refundBoostOrder(
  sku: string | undefined,
  username: string,
  communityName: string,
  orderId: string
): Promise<void> {
  const boostKey = getBoostsKey(communityName, username);

  if (sku === WATER_BOOST_SKU) {
    const currentCredits = parseFiniteStoredNumber(
      await redis.hGet(boostKey, 'waterBoostCredits'),
      0
    );
    await redis.hSet(boostKey, {
      waterBoostCredits: Math.max(0, currentCredits - WATER_BOOST_CREDITS).toString(),
    });
    return;
  }

  if (sku === FAST_WATERING_SKU) {
    const orderIdForBoost = await redis.hGet(boostKey, 'fastWaterOrderId');

    if (orderIdForBoost === orderId) {
      await redis.hDel(boostKey, ['fastWaterUntil', 'fastWaterOrderId']);
    }
  }
}

function getTreeVariantIdFromOrder(order: PaymentOrder): TreeVariantId | null {
  const metadataTree = order.metadata?.treeVariantId;

  if (isPremiumTreeVariantId(metadataTree)) {
    return metadataTree;
  }

  const purchasedSku = order.products[0]?.sku;
  const treeVariant = TREE_VARIANTS.find((variant) => variant.sku === purchasedSku);

  return treeVariant?.isPremium ? treeVariant.id : null;
}

function getTreeAuraIdFromOrder(order: PaymentOrder): TreeAuraId | null {
  const metadataAura = order.metadata?.treeAuraId;

  if (isPremiumTreeAuraId(metadataAura)) {
    return metadataAura;
  }

  const purchasedSku = order.products[0]?.sku;
  const treeAura = TREE_AURAS.find((aura) => aura.sku === purchasedSku);

  return treeAura?.isPremium ? treeAura.id : null;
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

function isPaidOrderStatus(status: number | string): boolean {
  return status === PAID_ORDER_STATUS || status === PAID_ORDER_STATUS_NAME;
}

function isPremiumTreeVariantId(value: unknown): value is TreeVariantId {
  return (
    typeof value === 'string' &&
    TREE_VARIANTS.some((variant) => variant.id === value && variant.isPremium)
  );
}

function isPremiumTreeAuraId(value: unknown): value is TreeAuraId {
  return (
    typeof value === 'string' &&
    TREE_AURAS.some((aura) => aura.id === value && aura.isPremium)
  );
}
