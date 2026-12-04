import {buildHeroArtworkOrigins} from '../utils/animeHeroEligibility';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useQueries, useQuery} from '@tanstack/react-query';
import {AppState, type AppStateStatus} from 'react-native';
import {Content} from '../zustand/contentStore';
import {cacheStorage} from '../storage';
import {providerManager} from '../services/ProviderManager';
import {queryClient} from '../client';
import {Post} from '../providers/types';
import {
  buildProviderCacheKey,
  getProviderCacheScope,
} from '../utils/providerCacheScope';
import {readPersistedCache, writePersistedCache} from '../utils/persistedCache';
import {
  shouldFetchAniListBanner,
} from '../services/animeArtwork';
import {fetchAniListBanner} from '../services/animeMeta';
import {selectArtworkCandidates} from '../services/artworkSelection';
import {getMetadataSourceProvider} from '../services/streamCenterMetadata';
import {resolveAnimeExternalIds} from '../providers/externalIds';
import {measurePerfSync, traceAsync} from '../utils/perfTrace';
import {readMetadata, writeMetadata} from '../storage/MetadataDatabase';
import {reconcileHomeSections} from '../utils/reconcileHomeSections';
import i18n from '../../i18n';
import {hasHeroLogo, isPresentableHero, wouldDegradeHero} from '../utils/heroPolicy';

export interface HomePageData {
  title: string;
  titleKey?: string;
  titleParams?: Record<string, string | number>;
  Posts: Post[];
  filter: string;
  isLoading?: boolean;
  error?: string;
}

interface UseHomePageDataOptions {
  provider: Content['provider'];
  enabled?: boolean;
  isScreenActive?: boolean;
}

const STREAMINGUNITY_PROVIDER = 'streamingunity';
const HERO_METADATA_STALE_MS = 24 * 60 * 60 * 1000;
const HOME_SECTION_PARALLEL_LIMIT = 4;
const HOME_INITIAL_SECTION_COUNT = 4;
const HOME_STALE_CHECK_INTERVAL_MS = 60 * 60 * 1000;
const HIDDEN_STREAMINGUNITY_TYPES = new Set(['movie', 'tv']);
const HOME_CATEGORY_MAX_ITEMS = 30;
const EMPTY_HOME_POSTS: Post[] = [];

const shouldHideHomeCategory = (
  providerValue: string,
  filter: string,
): boolean => {
  if (providerValue !== STREAMINGUNITY_PROVIDER) {
    return false;
  }

  const [pathPart, queryPart = ''] = String(filter || '').split('?', 2);
  if (pathPart.trim().toLowerCase() !== 'archive') {
    return false;
  }

  const params = new URLSearchParams(queryPart);
  const type = (params.get('type') || '').trim().toLowerCase();
  return HIDDEN_STREAMINGUNITY_TYPES.has(type);
};

const sortCategoryIndexesByPriority = (
  indexes: number[],
  _categories: Array<{filter: string}>,
): number[] => [...indexes].sort((left, right) => left - right);

export const useHomePageData = ({
  provider,
  enabled = true,
  isScreenActive = true,
}: UseHomePageDataOptions) => {
  const providerValue = provider?.value || '';
  const providerCacheScope = getProviderCacheScope(providerValue);
  const [staleCheckTick, setStaleCheckTick] = useState(0);
  const [activatedCategoryFilters, setActivatedCategoryFilters] = useState<
    Set<string>
  >(() => new Set());
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const categories = useMemo(
    () =>
      providerValue
        ? (providerManager.getCatalog({providerValue}) || []).filter(
            category => !shouldHideHomeCategory(providerValue, category.filter),
          )
        : [],
    [providerCacheScope, providerValue],
  );

  const triggerStaleCheck = useCallback(() => {
    setStaleCheckTick(value => value + 1);
  }, []);

  const activateCategories = useCallback((filters: string[]) => {
    setActivatedCategoryFilters(previous => {
      const next = new Set(previous);
      filters.filter(Boolean).forEach(filter => next.add(filter));
      return next.size === previous.size ? previous : next;
    });
  }, []);

  useEffect(() => {
    setActivatedCategoryFilters(new Set());
  }, [providerCacheScope]);

  type CategoryQueryData = {
    Posts: Post[];
    signature: string;
    updatedAt: number;
  };

  const buildCategoryCacheKey = (filter: string) =>
    buildProviderCacheKey('homeCategoryData', providerValue, filter);

  const readCategoryCache = (filter: string): CategoryQueryData | undefined => {
    return measurePerfSync('home_category_cache', {provider: providerValue}, () => {
      const durable = readMetadata<CategoryQueryData>(
        'homeCategoryData',
        providerValue,
        filter,
      );
      const raw = cacheStorage.getString(buildCategoryCacheKey(filter));
      if (!raw) {
        return durable?.value;
      }
      try {
        const parsed = JSON.parse(raw) as CategoryQueryData;
        if (!Array.isArray(parsed?.Posts)) {
          return undefined;
        }
        const cached = {
          Posts: parsed.Posts.slice(0, HOME_CATEGORY_MAX_ITEMS),
          signature: typeof parsed.signature === 'string' ? parsed.signature : '',
          updatedAt:
            typeof parsed.updatedAt === 'number' &&
            Number.isFinite(parsed.updatedAt)
              ? parsed.updatedAt
              : Date.now(),
        };
        return durable && durable.updatedAt > cached.updatedAt
          ? durable.value
          : cached;
      } catch {
        return durable?.value;
      }
    });
  };

  const writeCategoryCache = (filter: string, data: CategoryQueryData) => {
    cacheStorage.setString(buildCategoryCacheKey(filter), JSON.stringify(data));
    writeMetadata('homeCategoryData', providerValue, filter, data);
  };

  // Persisted sections are a mount/scope snapshot. Query results own subsequent
  // updates, so rendering cards does not deserialize the same sections again.
  const persistedCategories = useMemo(
    () => categories.map(category => readCategoryCache(category.filter)),
    [categories, providerCacheScope],
  );

  const getCategoryStaleTime = (
    filter: string,
    catalogStaleTimeMs?: number,
  ) => {
    if (
      typeof catalogStaleTimeMs === 'number' &&
      Number.isFinite(catalogStaleTimeMs) &&
      catalogStaleTimeMs >= 0
    ) {
      return catalogStaleTimeMs;
    }

    const normalized = filter.toLowerCase();

    if (
      normalized.includes('latest') ||
      normalized.includes('recent') ||
      normalized.includes('calendar') ||
      normalized.includes('top10') ||
      normalized.includes('trending')
    ) {
      return 10 * 60 * 1000;
    }

    if (
      normalized.includes('popular') ||
      normalized.includes('favorites') ||
      normalized.includes('most_viewed') ||
      normalized.includes('upcoming') ||
      normalized.includes('ongoing')
    ) {
      return 30 * 60 * 1000;
    }

    if (normalized.includes('archive') || normalized.includes('catalog/all')) {
      return 6 * 60 * 60 * 1000;
    }

    return 60 * 60 * 1000;
  };

  const buildPostsSignature = (posts: Post[]) => {
    if (!Array.isArray(posts) || posts.length === 0) {
      return 'empty';
    }

    return posts
      .map(post =>
        [
          post?.link || '',
          post?.episodeId ?? '',
          post?.episodeLabel ?? '',
          post?.title ?? '',
          post?.image ?? '',
          post?.rating ?? '',
          post?.dubStatus ?? '',
          JSON.stringify(post?.variants || []),
        ].join('|'),
      )
      .join('||');
  };

  const queryResults = useQueries({
    queries: categories.map((category, index) => {
      const queryKey = [
        'homeCategoryData',
        providerValue,
        providerCacheScope,
        category.filter,
      ] as const;
      const cached = persistedCategories[index];
      const staleTime = getCategoryStaleTime(
        category.filter,
        category.staleTimeMs,
      );
      return {
        queryKey,
        enabled: false,
        staleTime,
        gcTime: 30 * 60 * 1000,
        refetchOnMount: false,
        refetchOnReconnect: false,
        refetchOnWindowFocus: false,
        queryFn: async ({signal}: {signal: AbortSignal}) => {
          const posts = await traceAsync(
            'home.category',
            {provider: providerValue, slot: index},
            () =>
              providerManager.getPosts({
                filter: category.filter,
                page: 1,
                providerValue,
                signal,
                limit: HOME_CATEGORY_MAX_ITEMS,
              }),
          );
          if (!Array.isArray(posts)) {
            throw new Error(i18n.t('Error: No data returned from provider'));
          }
          const nextPosts = posts.slice(0, HOME_CATEGORY_MAX_ITEMS);
          const nextSignature = buildPostsSignature(nextPosts);
          const previous =
            queryClient.getQueryData<CategoryQueryData>(queryKey);

          if (previous && previous.signature === nextSignature) {
            const sameData = {
              ...previous,
              updatedAt: Date.now(),
            };
            writeCategoryCache(category.filter, sameData);
            return sameData;
          }

          const payload = {
            Posts: nextPosts,
            signature: nextSignature,
            updatedAt: Date.now(),
          };
          writeCategoryCache(category.filter, payload);
          return payload;
        },
        initialData: cached,
        initialDataUpdatedAt: cached?.updatedAt,
        retry: (failureCount: number, error: Error) => {
          if (error.name === 'AbortError') {
            return false;
          }
          return failureCount < 3;
        },
        retryDelay: (attemptIndex: number) =>
          Math.min(1000 * 2 ** attemptIndex, 30000),
      };
    }),
  });
  const queryResultsRef = useRef(queryResults);

  useEffect(() => {
    queryResultsRef.current = queryResults;
  }, [queryResults]);

  const categoryDataFingerprint = queryResults
    .map(
      result => (result.data as CategoryQueryData | undefined)?.updatedAt || 0,
    )
    .join(',');
  const staleCategoryIndexes = useMemo(
    () =>
      categories
        .map((category, index) => {
          const cached =
            (queryResults[index]?.data as CategoryQueryData | undefined) ||
            persistedCategories[index];
          const staleTime = getCategoryStaleTime(
            category.filter,
            category.staleTimeMs,
          );
          const isStale = !cached || Date.now() - cached.updatedAt >= staleTime;
          return isStale ? index : -1;
        })
        .filter(index => index >= 0),
    [categories, categoryDataFingerprint, persistedCategories, staleCheckTick],
  );

  const eligibleStaleCategoryIndexes = useMemo(
    () =>
      staleCategoryIndexes.filter(
        index =>
          index < HOME_INITIAL_SECTION_COUNT ||
          activatedCategoryFilters.has(categories[index]?.filter || ''),
      ),
    [activatedCategoryFilters, categories, staleCategoryIndexes],
  );

  useEffect(() => {
    appStateRef.current = AppState.currentState;
  }, []);

  useEffect(() => {
    if (!enabled || !providerValue || !isScreenActive) {
      return;
    }
    triggerStaleCheck();
  }, [enabled, providerValue, isScreenActive, triggerStaleCheck]);

  useEffect(() => {
    if (!enabled || !providerValue || !isScreenActive) {
      return;
    }

    const subscription = AppState.addEventListener('change', nextState => {
      const previousState = appStateRef.current;
      appStateRef.current = nextState;
      const wasInBackground =
        previousState === 'background' || previousState === 'inactive';

      if (wasInBackground && nextState === 'active') {
        triggerStaleCheck();
      }
    });

    return () => {
      subscription.remove();
    };
  }, [enabled, providerValue, isScreenActive, triggerStaleCheck]);

  useEffect(() => {
    if (!enabled || !providerValue || !isScreenActive) {
      return;
    }

    const interval = setInterval(() => {
      triggerStaleCheck();
    }, HOME_STALE_CHECK_INTERVAL_MS);

    return () => {
      clearInterval(interval);
    };
  }, [enabled, providerValue, isScreenActive, triggerStaleCheck]);

  const fetchingCategoryIndexesRef = useRef<Set<number>>(new Set());

  const runBatchedRefetch = async (indexes: number[]) => {
    if (!Array.isArray(indexes) || indexes.length === 0) {
      return;
    }

    const orderedIndexes = sortCategoryIndexesByPriority(indexes, categories);

    for (
      let batchStart = 0;
      batchStart < orderedIndexes.length;
      batchStart += HOME_SECTION_PARALLEL_LIMIT
    ) {
      const batch = orderedIndexes.slice(
        batchStart,
        batchStart + HOME_SECTION_PARALLEL_LIMIT,
      );

      await Promise.all(
        batch.map(async index => {
          const queryResult = queryResultsRef.current[index];
          if (!queryResult) {
            return;
          }
          await queryResult.refetch();
        }),
      );
    }
  };

  const prioritizedStaleCategoryIndexes = useMemo(
    () =>
      sortCategoryIndexesByPriority(eligibleStaleCategoryIndexes, categories),
    [categories, eligibleStaleCategoryIndexes],
  );

  useEffect(() => {
    fetchingCategoryIndexesRef.current.clear();
  }, [providerCacheScope]);

  useEffect(() => {
    if (
      !enabled ||
      !providerValue ||
      !isScreenActive ||
      prioritizedStaleCategoryIndexes.length === 0
    ) {
      return;
    }
    const availableSlots = Math.max(
      0,
      HOME_SECTION_PARALLEL_LIMIT - fetchingCategoryIndexesRef.current.size,
    );
    if (availableSlots === 0) {
      return;
    }
    const batch = prioritizedStaleCategoryIndexes
      .filter(index => !fetchingCategoryIndexesRef.current.has(index))
      .slice(0, availableSlots);
    batch.forEach(index => fetchingCategoryIndexesRef.current.add(index));
    Promise.all(
      batch.map(async index => {
        try {
          const queryResult = queryResultsRef.current[index];
          if (queryResult) {
            await queryResult.refetch();
          }
        } catch {
          // React Query exposes the category error to the UI.
        } finally {
          fetchingCategoryIndexesRef.current.delete(index);
        }
      }),
    ).catch(() => undefined);
  }, [enabled, isScreenActive, providerValue, prioritizedStaleCategoryIndexes]);

  const committedHomeDataRef = useRef<{
    scope: string;
    data: HomePageData[];
  } | null>(null);
  const homeDataScope = `${providerValue}:${providerCacheScope}`;
  const homeData = useMemo<HomePageData[]>(
    () => {
      const next = categories.map((category, index) => {
        const result = queryResults[index];
        const queryData = result?.data as CategoryQueryData | undefined;

        return {
          title: category.title,
          titleKey: category.titleKey,
          titleParams: category.titleParams,
          Posts: queryData?.Posts || EMPTY_HOME_POSTS,
          filter: category.filter,
          isLoading:
            !queryData &&
            !!result &&
            (result.isLoading || result.isPending || result.isFetching),
          error:
            result?.error instanceof Error ? result.error.message : undefined,
        };
      });
      return reconcileHomeSections(
        committedHomeDataRef.current,
        homeDataScope,
        next,
      );
    },
    [categories, queryResults, homeDataScope],
  );
  useEffect(() => {
    committedHomeDataRef.current = {scope: homeDataScope, data: homeData};
  }, [homeData, homeDataScope]);

  const isLoading = queryResults.some(
    (result, index) =>
      (index < HOME_INITIAL_SECTION_COUNT ||
        activatedCategoryFilters.has(categories[index]?.filter || '')) &&
      !result.data &&
      (result.isLoading || result.isPending),
  );
  const isRefetching = queryResults.some(result => result.isRefetching);
  const firstError = queryResults.find(result => result.error)?.error || null;

  return {
    data: homeData,
    isLoading,
    isRefetching,
    error: firstError as Error | null,
    activateCategories,
    refetch: async () => {
      await runBatchedRefetch(categories.map((_, index) => index));
      return {data: homeData};
    },
    refetchCategory: async (filter: string) => {
      const index = categories.findIndex(item => item.filter === filter);
      if (index < 0 || !queryResults[index]) {
        return;
      }
      await queryResults[index].refetch();
    },
  };
};

// Store hero selection per provider to prevent re-randomization on tab switch
const heroSelectionCache = new Map<
  string,
  {postIndex: number; categoryIndex: number}
>();

// Memoized hero selection with stable reference - uses cached index to prevent re-randomization
export const getRandomHeroPost = (
  homeData: HomePageData[],
  providerValue?: string,
) => {
  if (!homeData || homeData.length === 0) {
    return null;
  }

  const heroCategoryIndex = [...homeData]
    .map((category, index) => ({category, index}))
    .reverse()
    .find(
      item =>
        Array.isArray(item.category.Posts) && item.category.Posts.length > 0,
    );

  if (!heroCategoryIndex) {
    return null;
  }

  const {category: heroCategory, index: categoryIndex} = heroCategoryIndex;

  const cacheKey = providerValue || 'default';
  const cached = heroSelectionCache.get(cacheKey);

  // If we have a cached index and it's still valid for this data, use it
  if (cached && cached.postIndex < heroCategory.Posts.length) {
    return heroCategory.Posts[cached.postIndex];
  }

  const randomIndex = Math.floor(Math.random() * heroCategory.Posts.length);
  heroSelectionCache.set(cacheKey, {
    postIndex: randomIndex,
    categoryIndex,
  });
  return heroCategory.Posts[randomIndex];
};

// Function to clear hero cache when explicitly refreshing
export const clearHeroCache = (providerValue?: string) => {
  if (providerValue) {
    heroSelectionCache.delete(providerValue);
  } else {
    heroSelectionCache.clear();
  }
};

// New hook for hero metadata with React Query
export const useHeroMetadata = (heroLink: string, providerValue: string) => {
  const metadataProvider = getMetadataSourceProvider(providerValue, heroLink);
  // Older hero entries can contain fields selected by the app's former Cinemeta enrichment.
  const metadataKind = 'heroMetadata:providerPresentation';
  const cacheKey = heroLink
    ? buildProviderCacheKey(metadataKind, providerValue, heroLink)
    : '';
  const providerCacheScope = getProviderCacheScope(providerValue);

  const queryKey = [metadataKind, heroLink, providerValue, providerCacheScope];
  const readCachedHero = () => {
    const records = [
      readMetadata<any>(metadataKind, providerValue, heroLink),
      readPersistedCache<any>(cacheStorage, cacheKey),
    ].filter(record => record && isPresentableHero(record.value));
    return records.sort((a, b) => b!.updatedAt - a!.updatedAt)[0];
  };
  const persistHero = (merged: any) => {
    const previous = queryClient.getQueryData<any>(queryKey) || readCachedHero()?.value;
    if (!isPresentableHero(merged) || wouldDegradeHero(previous, merged)) {
      // A successful provider response can still be an empty fallback. Let Query
      // retry it without poisoning either cache or replacing a usable card.
      throw new Error(i18n.t('Unable to load details'));
    }
    if (cacheKey) {
      writePersistedCache(cacheStorage, cacheKey, merged);
      writeMetadata(metadataKind, providerValue, heroLink, merged);
    }
    return merged;
  };

  return useQuery({
    queryKey,
    queryFn: async () => {
      const info = await providerManager.getMetaData({
        link: heroLink,
        provider: providerValue,
        purpose: 'hero',
      });

      const {anilistId} = resolveAnimeExternalIds(info.extra?.ids);
      let banner: string | undefined;
      let heroRefreshNeeded = false;
      if (
        metadataProvider === 'animeunity' &&
        anilistId &&
        shouldFetchAniListBanner({
          anilistId,
          backgroundSource: info.extra?.artworkSources?.background,
        })
      ) {
        try {
          banner = (await fetchAniListBanner(anilistId)) || undefined;
        } catch {
          heroRefreshNeeded = true;
        }
      }
      const artworkCandidates = selectArtworkCandidates({
        providerValue: metadataProvider,
        info,
        enhanced: banner ? {banner} : undefined,
        activePoster: info.poster || info.image,
      });
      const poster = artworkCandidates.poster[0];
      const background = artworkCandidates.background[0];
      return persistHero({
        ...info,
        artworkCandidates,
        poster,
        background,
        image: background || poster || info.image,
        logo: artworkCandidates.logo[0],
        imdbRating: info.rating,
        ...(metadataProvider === 'animeunity'
          ? {heroArtworkOrigins: buildHeroArtworkOrigins(info, banner)}
          : {}),
        ...(heroRefreshNeeded ? {heroRefreshNeeded} : {}),
      });
    },
    enabled: !!heroLink && !!providerValue,
    staleTime: query =>
      !hasHeroLogo(query.state.data) || query.state.data?.heroRefreshNeeded
        ? 5 * 60 * 1000
        : HERO_METADATA_STALE_MS,
    gcTime: 60 * 60 * 1000,
    retry: 2,
    retryDelay: attempt => Math.min(1000 * 2 ** attempt, 4000),
    initialData: () => cacheKey ? readCachedHero()?.value : undefined,
    initialDataUpdatedAt: () => cacheKey ? readCachedHero()?.updatedAt : undefined,
  });
};
