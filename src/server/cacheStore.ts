import { Redis } from 'ioredis';

interface MemoryCacheEntry {
  value: string;
  expiresAt: number;
}

const MAX_MEMORY_ENTRIES = 500;
const memoryCache = new Map<string, MemoryCacheEntry>();
const localCorpusVersions = new Map<string, number>();

let redisClient: Redis | null = null;
let redisHealthy = false;

function getRedisClient(): Redis | null {
  const url = process.env.REDIS_URL?.trim();
  if (!url) return null;

  if (!redisClient) {
    redisClient = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    });
    redisClient.on('ready', () => {
      redisHealthy = true;
    });
    redisClient.on('error', () => {
      redisHealthy = false;
    });
    redisClient.connect().catch(() => {
      redisHealthy = false;
    });
  }
  return redisHealthy ? redisClient : null;
}

function pruneMemoryCache() {
  const now = Date.now();
  for (const [k, entry] of memoryCache.entries()) {
    if (entry.expiresAt <= now) {
      memoryCache.delete(k);
    }
  }
  while (memoryCache.size > MAX_MEMORY_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (!oldestKey) break;
    memoryCache.delete(oldestKey);
  }
}

export async function getCachedJson<T>(key: string): Promise<T | null> {
  const redis = getRedisClient();
  if (redis) {
    try {
      const raw = await redis.get(key);
      if (raw) return JSON.parse(raw) as T;
    } catch {
      // Fallback to memory cache
    }
  }

  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    memoryCache.delete(key);
    return null;
  }
  return JSON.parse(entry.value) as T;
}

export async function setCachedJson(
  key: string,
  value: unknown,
  ttlSeconds = 300
): Promise<void> {
  const serialized = JSON.stringify(value);
  const redis = getRedisClient();
  if (redis) {
    try {
      await redis.set(key, serialized, 'EX', ttlSeconds);
    } catch {
      // Ignore Redis transient errors
    }
  }

  pruneMemoryCache();
  memoryCache.set(key, {
    value: serialized,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
}

export async function getCorpusVersion(orgId: string): Promise<number> {
  const key = `corpus_ver:${orgId}`;
  const redis = getRedisClient();
  if (redis) {
    try {
      const val = await redis.get(key);
      if (val) return Number(val) || 1;
    } catch {
      // Fallback
    }
  }
  return localCorpusVersions.get(orgId) ?? 1;
}

export async function bumpCorpusVersion(orgId: string): Promise<number> {
  const nextLocal = (localCorpusVersions.get(orgId) ?? 1) + 1;
  localCorpusVersions.set(orgId, nextLocal);

  const key = `corpus_ver:${orgId}`;
  const redis = getRedisClient();
  if (redis) {
    try {
      const next = await redis.incr(key);
      return next;
    } catch {
      // Fallback
    }
  }
  return nextLocal;
}
