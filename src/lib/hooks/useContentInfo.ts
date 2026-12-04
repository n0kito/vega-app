import {useQuery} from '@tanstack/react-query';
import {useRef} from 'react';
import {providerManager} from '../services/ProviderManager';
import {cacheStorage} from '../storage';
import i18n from '../../i18n';
import {fetchAnimeMetadata} from '../services/animeMeta';
import {firstTrailerUrl} from '../utils/trailerUrl';
import {
  buildProviderCacheKey,
  getProviderCacheScope,
} from '../utils/providerCacheScope';
import {readPersistedCache, writePersistedCache} from '../utils/persistedCache';
import {shouldFetchAniListBanner} from '../services/animeArtwork';
import {perfTrace} from '../utils/perfTrace';
import {
  markMetadataChecked,
  readMetadata,
  removeMetadata,
  writeMetadata,
} from '../storage/MetadataDatabase';
import type {ContentInventory, Info} from '../providers/types';
import {extensionManager} from '../services/ExtensionManager';
import {
  getMetadataCheckInterval,
  hasContentInventoryChanged,
} from '../services/metadataRefreshPolicy';
import {
  getMetadataSourceProvider,
  streamCenterMetaOrigin,
  unwrapStreamCenterInfo,
  wrapStreamCenterInfo,
} from '../services/streamCenterMetadata';
import {
  markSharedAnimeInfoChecked,
  readSharedAnimeInfo,
  writeSharedAnimeInfo,
} from '../services/animeMetadataSharing';

const CONTENT_INFO_STALE_MS = 24 * 60 * 60 * 1000;
const ANIME_META_STALE_MS = 24 * 60 * 60 * 1000;
type AnimeMetadata = Awaited<ReturnType<typeof fetchAnimeMetadata>>;

const buildContentInfoCacheKey = (link: string, providerValue: string) => {
  if (!link) {
    return '';
  }
  return buildProviderCacheKey('contentInfo', providerValue, link);
};

// Hook for fetching content info/metadata
export const useContentInfo = (link: string, providerValue: string) => {
  const cacheKey = buildContentInfoCacheKey(link, providerValue);
  const providerCacheScope = getProviderCacheScope(providerValue);
  const providerVersion =
    extensionManager.getProviderModules(providerValue)?.version || '';
  const manualRefreshRef = useRef(false);
  const origin =
    providerValue === 'streamcenter' ? streamCenterMetaOrigin(link) : undefined;
  const readDurableInfo = () => {
    const shared = readSharedAnimeInfo(providerValue, link);
    if (!origin || origin.source === 'animeunity') {return shared;}
    const own = shared;
    const source = readMetadata<Info>(
      'contentInfo',
      origin.source,
      origin.data.url,
    );
    return source && (!own || source.updatedAt > own.updatedAt)
      ? {...source, value: wrapStreamCenterInfo(source.value, origin.source)}
      : own;
  };
  const initialRecord = readDurableInfo();
  const initialInfo = initialRecord?.value;
  const installedRecord = readMetadata<Info>('contentInfo', providerValue, link);
  const sourceRecord = origin?.source === 'animeunity'
    ? readMetadata<Info>('contentInfo', 'animeunity', origin.data.url)
    : undefined;
  const providerUpdated =
    (!!installedRecord && installedRecord.providerVersion !== providerVersion) ||
    (!!sourceRecord && sourceRecord.providerVersion !==
      (extensionManager.getProviderModules('animeunity')?.version || ''));
  const targetProvider =
    providerValue === 'animeunity' ||
    providerValue === 'streamingunity' ||
    !!origin;

  const query = useQuery({
    queryKey: ['contentInfo', link, providerValue, providerCacheScope],
    queryFn: async () => {
      console.log('Fetching content info for:', link);

      const stored = readDurableInfo();
      if (targetProvider && stored && !manualRefreshRef.current && !providerUpdated) {
        const inventory = await providerManager.getContentInventory({
          link,
          providerValue,
        });
        if (inventory?.complete) {
          const previous = readMetadata<ContentInventory>(
            'contentInventory',
            providerValue,
            link,
          );
          if (
            !hasContentInventoryChanged(
              stored.value,
              inventory,
              previous?.value,
            )
          ) {
            writeMetadata(
              'contentInventory',
              providerValue,
              link,
              inventory,
              providerVersion,
            );
            markSharedAnimeInfoChecked(providerValue, link, providerVersion);
            if (origin) {
              if (origin.source !== 'animeunity') {
                // StreamingUnity keeps its existing independent metadata cache.
                markMetadataChecked(
                  'contentInfo', origin.source, origin.data.url,
                  extensionManager.getProviderModules(origin.source)?.version || '',
                );
              }
              if (
                !readMetadata<Info>('contentInfo', providerValue, link) ||
                (origin.source === 'animeunity' &&
                  !readMetadata<Info>('contentInfo', 'animeunity', origin.data.url))
              ) {
                writeSharedAnimeInfo(providerValue, link, stored.value, providerVersion);
              }
            }
            return stored.value;
          }
        }
      }

      const data = await providerManager.getMetaData({
        link,
        provider: providerValue,
      });
      if (!data || (!data?.title && !data?.synopsis && !data?.image)) {
        throw new Error(i18n.t('Error: No data returned from provider'));
      }
      if (cacheKey) {
        writePersistedCache(cacheStorage, cacheKey, data);
        writeSharedAnimeInfo(providerValue, link, data, providerVersion);
        if (origin?.source === 'streamingunity') {
          writeMetadata(
            'contentInfo',
            origin.source,
            origin.data.url,
            unwrapStreamCenterInfo(data),
            extensionManager.getProviderModules(origin.source)?.version || '',
          );
        }
        // A changed full snapshot supersedes the previous inventory baseline.
        // The next cheap check compares against the newly fetched Info.
        removeMetadata('contentInventory', providerValue, link);
      }
      return data;
    },
    enabled: !!link && !!providerValue,
    staleTime: targetProvider
      ? providerUpdated
        ? 0
        : getMetadataCheckInterval(origin?.source || providerValue, initialInfo)
      : CONTENT_INFO_STALE_MS,
    gcTime: 60 * 60 * 1000, // 1 hour
    retry: 2,
    // Use cached data as initial data
    initialData: () => {
      if (!cacheKey) {
        return undefined;
      }
      const durable = readDurableInfo();
      const cached = durable
        ? undefined
        : readPersistedCache<any>(cacheStorage, cacheKey);
      perfTrace('content_info_cache', {
        provider: providerValue,
        hit: !!durable || !!cached,
        ageMs: durable
          ? Math.round(Date.now() - durable.updatedAt)
          : cached
            ? Math.round(cached.ageMs)
            : undefined,
      });
      return durable?.value || cached?.value;
    },
    initialDataUpdatedAt: () =>
      cacheKey
        ? (() => {
            const durable = readDurableInfo();
            if (durable) {
              return !providerUpdated && (origin || durable.providerVersion === providerVersion)
                ? durable.checkedAt
                : 0;
            }
            return readPersistedCache<any>(cacheStorage, cacheKey)
              ?.updatedAt;
          })()
        : undefined,
  });
  return {
    ...query,
    check: () => query.refetch(),
    refetch: async () => {
      manualRefreshRef.current = true;
      try {
        return await query.refetch();
      } finally {
        manualRefreshRef.current = false;
      }
    },
  };
};

const useAnimeMetadata = (
  animeIds?: {malId?: number; anilistId?: number},
  providerValue?: string,
) => {
  const metaKey = animeIds?.anilistId
    ? `anilist:${animeIds.anilistId}`
    : animeIds?.malId
      ? `mal:${animeIds.malId}`
      : '';

  return useQuery({
    queryKey: ['enhancedMeta', metaKey],
    queryFn: async () => {
      if (!metaKey || !animeIds) {
        return {};
      }
      const data = await fetchAnimeMetadata(animeIds);
      writePersistedCache(cacheStorage, metaKey, data);
      writeMetadata('enhancedMeta', '', metaKey, data);
      return data;
    },
    enabled: !!metaKey,
    staleTime:
      providerValue === 'animeunity' ||
      providerValue === 'streamingunity' ||
      providerValue === 'streamcenter'
        ? Infinity
        : ANIME_META_STALE_MS,
    gcTime: 2 * 60 * 60 * 1000, // 2 hours
    retry: 1, // Don't retry too much for external API
    // Use cached data as initial data
    initialData: () => {
      if (!metaKey) {
        return undefined;
      }
      return (
        readMetadata<AnimeMetadata>('enhancedMeta', '', metaKey)?.value ||
        readPersistedCache<AnimeMetadata>(cacheStorage, metaKey)?.value
      );
    },
    initialDataUpdatedAt: () =>
      metaKey
        ? readMetadata<AnimeMetadata>('enhancedMeta', '', metaKey)?.updatedAt ||
          readPersistedCache<AnimeMetadata>(cacheStorage, metaKey)?.updatedAt
        : undefined,
  });
};

const useInfoTrailer = (link: string, provider: string, info: Info | undefined) => {
  const scope = getProviderCacheScope(provider);
  const lookup = info && link && provider ? providerManager.getTrailerLookup(provider, link) : undefined;
  const ids = info?.extra?.ids;
  const query = useQuery({
    queryKey: ['providerTrailer', scope, link, info?.type, info?.imdbId,
      ids?.anilistId, ids?.malId, ids?.anilistIds?.[0], ids?.malIds?.[0]],
    enabled: !!lookup && !!info,
    queryFn: async () => info && lookup ? firstTrailerUrl([await lookup(info)]) ?? null : null,
    staleTime: item => item.state.data ? 12 * 60 * 60 * 1000 : 60 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    retry: false,
  });
  return {url: query.data, pending: !!lookup && query.isPending};
};

// Combined hook for both info and metadata
export const useContentDetails = (link: string, providerValue: string) => {
  const metadataProvider = getMetadataSourceProvider(providerValue, link);
  // First, get the basic content info
  const {
    data: info,
    isLoading: infoLoading,
    error: infoError,
    refetch: refetchInfo,
    check: checkInfo,
  } = useContentInfo(link, providerValue);

  const animeIds = info?.extra?.ids;
  const externalAnimeIds =
    metadataProvider === 'animeunity' || !info?.imdbId || !info.type
      ? animeIds
      : undefined;

  // Then, get enhanced metadata if external IDs are available
  const {
    data: meta,
    isLoading: metaLoading,
    error: metaError,
    refetch: refetchMeta,
  } = useAnimeMetadata(externalAnimeIds, providerValue);
  const deferredTrailer = useInfoTrailer(link, providerValue, info);
  const trailerUrl = deferredTrailer.pending ? undefined :
    deferredTrailer.url || firstTrailerUrl(info?.trailers) ||
      firstTrailerUrl(meta?.trailers?.map(item => item.source));

  const artworkSources = info?.extra?.artworkSources;
  const animeArtworkNeedsFallback =
    metadataProvider === 'animeunity' &&
    !!info &&
    shouldFetchAniListBanner({
      anilistId: animeIds?.anilistId,
      backgroundSource: artworkSources?.background,
    });

  return {
    info,
    meta,
    trailerUrl,
    isLoading: infoLoading || (animeArtworkNeedsFallback && metaLoading),
    isMetaLoading: metaLoading,
    error: !info ? infoError || metaError : undefined,
    refetch: async () => {
      await Promise.all([refetchInfo(), refetchMeta()]);
    },
    repairInfo: refetchInfo,
    check: checkInfo,
  };
};
