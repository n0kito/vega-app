import {
  SafeAreaView,
  Animated,
  FlatList,
  RefreshControl,
  View,
  PanResponder,
  AppState,
} from 'react-native';
import Slider from '../../components/Slider';
import HomeRowState from '../../components/HomeRowState';
import HomeHeader from '../../components/HomeHeader';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import HeroOptimized from '../../components/Hero';
import {cacheStorage} from '../../lib/storage';
import useContentStore from '../../lib/zustand/contentStore';
import useHeroStore from '../../lib/zustand/herostore';
import useUiSettingsStore from '../../lib/zustand/uiSettingsStore';
import {
  useHomePageData,
  getRandomHeroPost,
  clearHeroCache,
  type HomePageData,
} from '../../lib/hooks/useHomePageData';
import useThemeStore from '../../lib/zustand/themeStore';
import ProviderDrawer from '../../components/ProviderDrawer';
import {NativeStackScreenProps} from '@react-navigation/native-stack';
import {HomeStackParamList} from '../../App';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import {useIsFocused, useScrollToTop} from '@react-navigation/native';
import ContinueWatching from '../../components/ContinueWatching';
import useWatchHistoryStore from '../../lib/zustand/watchHistrory';
import {checkContinueWatchingSeries} from '../../lib/services/continueWatchingRefresh';
import {providerManager} from '../../lib/services/ProviderManager';
import Tutorial from '../../components/Touturial';
import {QueryErrorBoundary} from '../../components/ErrorBoundary';
import {StatusBar} from 'expo-status-bar';
import {useTranslation} from 'react-i18next';
import {Post} from '../../lib/providers/types';
import {
  buildProviderCacheKey,
  getProviderCacheScope,
} from '../../lib/utils/providerCacheScope';

type Props = NativeStackScreenProps<HomeStackParamList, 'Home'>;

const HERO_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const HERO_HISTORY_LIMIT = 5;
const HERO_MAX_ATTEMPTS = 3;
const HERO_IMAGE_RETRY_LIMIT = 3;
const DRAWER_EDGE_HANDLE_WIDTH = 16;
const DRAWER_EDGE_OPEN_MIN_DISTANCE = 24;
const DRAWER_EDGE_MAX_VERTICAL_DRIFT = 14;
const DRAWER_UNLOCK_DELAY_MS = 180;

const ARCHIVE_HERO_PROVIDERS = new Set([
  'animeunity',
  'altadefinizionez',
  'streamingunity',
]);
const getHeroBadLinkKey = (providerValue: string) =>
  buildProviderCacheKey('heroBadLink', providerValue, 'current');
const getHeroCacheKey = (providerValue: string) =>
  buildProviderCacheKey('heroCache', providerValue, 'selection');

const getArchiveHeroFilter = (providerValue: string) =>
  providerValue === 'animeunity' || providerValue === 'streamingunity'
    ? 'archive?random=true'
    : 'catalog/all?random=true';

const parseHeroHistory = (raw: string | null): string[] => {
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      item => typeof item === 'string' && item.trim().length > 0,
    );
  } catch {
    return [];
  }
};

const readHeroHistory = (providerValue: string): string[] => {
  const key = `heroHistory:${providerValue}`;
  return parseHeroHistory(cacheStorage.getString(key) ?? null);
};

const writeHeroHistory = (providerValue: string, link: string) => {
  const key = `heroHistory:${providerValue}`;
  const history = readHeroHistory(providerValue).filter(item => item !== link);
  const nextHistory = [link, ...history].slice(0, HERO_HISTORY_LIMIT);
  cacheStorage.setString(key, JSON.stringify(nextHistory));
};

const pickRandomPost = (
  posts: Post[],
  history: string[],
  allowDuplicate: boolean,
): Post | null => {
  const validPosts = posts.filter(post => post?.link);
  if (validPosts.length === 0) {
    return null;
  }
  const uniquePosts = validPosts.filter(post => !history.includes(post.link));
  const pool =
    uniquePosts.length > 0 ? uniquePosts : allowDuplicate ? validPosts : [];
  if (pool.length === 0) {
    return null;
  }
  const index = Math.floor(Math.random() * pool.length);
  return pool[index];
};

const fetchArchiveHero = async ({
  providerValue,
  history,
  signal,
}: {
  providerValue: string;
  history: string[];
  signal: AbortSignal;
}): Promise<Post | null> => {
  const filter = getArchiveHeroFilter(providerValue);
  let lastPosts: Post[] = [];

  for (let attempt = 0; attempt < HERO_MAX_ATTEMPTS; attempt += 1) {
    const posts = await providerManager.getPosts({
      filter,
      page: 1,
      providerValue,
      signal,
    });
    lastPosts = posts || [];
    const candidate = pickRandomPost(lastPosts, history, false);
    if (candidate) {
      return candidate;
    }
  }

  return pickRandomPost(lastPosts, history, true);
};

const Home = ({}: Props) => {
  const homeListRef = useRef<FlatList<HomePageData>>(null);
  useScrollToTop(homeListRef);
  const {primary} = useThemeStore(state => state);
  const {t} = useTranslation();
  const [scrolled, setScrolled] = useState(false);
  const scrollOffset = useRef(new Animated.Value(0)).current;
  const [feedHeight, setFeedHeight] = useState(1);
  const toolbarOpacity = useMemo(() => scrollOffset.interpolate({
    inputRange: [0, Math.max(1, feedHeight * 0.3)],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  }), [scrollOffset, feedHeight]);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [searchActive, setSearchActive] = useState(false);
  const [isHorizontalListDragging, setIsHorizontalListDragging] =
    useState(false);
  const [heroRetryNonce, setHeroRetryNonce] = useState(0);
  const [heroRefreshNonce, setHeroRefreshNonce] = useState(0);
  const heroImageErrorCountRef = useRef(0);
  const drawerUnlockTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const disableDrawer = useUiSettingsStore(state => state.disableDrawer);

  const {provider, installedProviders} = useContentStore(state => state);
  const providerCacheScope = getProviderCacheScope(provider.value);
  const {setHero} = useHeroStore(state => state);
  const isHomeFocused = useIsFocused();
  const heroCacheTtlMs = HERO_CACHE_TTL_MS;

  const checkSeries = useCallback((isActive: () => boolean) => {
    const state = useWatchHistoryStore.getState();
    checkContinueWatchingSeries(state.history, state.hiddenFromContinueWatching, isActive)
      .then(changed => {
        if (changed) {
          useWatchHistoryStore.getState().refreshHistory();
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!isHomeFocused || !installedProviders?.length) {
      return;
    }
    let active = true;
    const isActive = () => active && AppState.currentState === 'active';
    checkSeries(isActive);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        checkSeries(isActive);
      }
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, [checkSeries, installedProviders?.length, isHomeFocused]);

  const resolveCatalogTitle = useCallback(
    (item: {
      title: string;
      titleKey?: string;
      titleParams?: Record<string, string | number>;
    }) => (item.titleKey ? t(item.titleKey, item.titleParams) : item.title),
    [t],
  );

  // React Query for home page data with better error handling
  const {
    data: homeData = [],
    isLoading,
    error,
    refetch,
    isRefetching,
    activateCategories,
    // isStale,
  } = useHomePageData({
    provider,
    enabled: !!(installedProviders?.length && provider?.value),
    isScreenActive: isHomeFocused,
  });

  // Only the functional top-of-feed flag crosses into React state.
  const handleScroll = useMemo(() => Animated.event(
    [{nativeEvent: {contentOffset: {y: scrollOffset}}}],
    {useNativeDriver: true, listener: (event: any) => {
      setScrolled(event.nativeEvent.contentOffset.y > 0);
    }},
  ), [scrollOffset]);

  const clearDrawerUnlockTimeout = useCallback(() => {
    if (drawerUnlockTimeoutRef.current) {
      clearTimeout(drawerUnlockTimeoutRef.current);
      drawerUnlockTimeoutRef.current = null;
    }
  }, []);

  const lockDrawerDuringHorizontalDrag = useCallback(() => {
    clearDrawerUnlockTimeout();
    setIsHorizontalListDragging(true);
  }, [clearDrawerUnlockTimeout]);

  const releaseDrawerAfterHorizontalDrag = useCallback(() => {
    clearDrawerUnlockTimeout();
    drawerUnlockTimeoutRef.current = setTimeout(() => {
      setIsHorizontalListDragging(false);
      drawerUnlockTimeoutRef.current = null;
    }, DRAWER_UNLOCK_DELAY_MS);
  }, [clearDrawerUnlockTimeout]);

  useEffect(() => {
    return () => {
      clearDrawerUnlockTimeout();
    };
  }, [clearDrawerUnlockTimeout]);

  const canOpenDrawerFromEdge =
    !disableDrawer && !isDrawerOpen && !isHorizontalListDragging;

  const edgeHandlePanResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gestureState) => {
          if (!canOpenDrawerFromEdge) {
            return false;
          }

          const {dx, dy, x0} = gestureState;
          const startsInsideEdge = x0 <= DRAWER_EDGE_HANDLE_WIDTH + 2;
          const isHorizontalSwipe = dx > 4 && Math.abs(dx) > Math.abs(dy);
          const verticalDriftInRange =
            Math.abs(dy) <= DRAWER_EDGE_MAX_VERTICAL_DRIFT;

          return startsInsideEdge && isHorizontalSwipe && verticalDriftInRange;
        },
        onPanResponderRelease: (_, gestureState) => {
          if (!canOpenDrawerFromEdge) {
            return;
          }

          const {dx, dy, vx} = gestureState;
          const shouldOpenByDistance = dx >= DRAWER_EDGE_OPEN_MIN_DISTANCE;
          const shouldOpenByVelocity = dx > 8 && vx > 0.45;
          const verticalDriftInRange =
            Math.abs(dy) <= DRAWER_EDGE_MAX_VERTICAL_DRIFT;

          if (
            (shouldOpenByDistance || shouldOpenByVelocity) &&
            verticalDriftInRange
          ) {
            setIsDrawerOpen(true);
          }
        },
      }),
    [canOpenDrawerFromEdge],
  );

  // Stable hero post calculation
  const heroPost = useMemo(() => {
    if (!homeData || homeData.length === 0) {
      return null;
    }
    return getRandomHeroPost(homeData, provider?.value);
  }, [homeData, provider?.value, heroRetryNonce]);

  // Update hero only when hero post actually changes
  React.useEffect(() => {
    heroImageErrorCountRef.current = 0;
  }, [provider?.value, providerCacheScope]);

  const handleHeroImageError = useCallback(
    (failedLink?: string) => {
      if (!provider?.value) {
        return;
      }
      if (heroImageErrorCountRef.current >= HERO_IMAGE_RETRY_LIMIT) {
        return;
      }
      heroImageErrorCountRef.current += 1;

      if (failedLink) {
        cacheStorage.setString(getHeroBadLinkKey(provider.value), failedLink);
      }
      clearHeroCache(provider.value);
      if (failedLink && ARCHIVE_HERO_PROVIDERS.has(provider.value)) {
        writeHeroHistory(provider.value, failedLink);
      }
      setHeroRetryNonce(value => value + 1);
    },
    [provider?.value],
  );

  React.useEffect(() => {
    let isActive = true;
    const controller = new AbortController();

    const setHeroData = (hero: Post | null) => {
      if (!provider?.value) {
        setHero({link: '', image: '', title: ''}, providerCacheScope);
        return;
      }
      if (hero?.link) {
        setHero(hero, providerCacheScope);
        const cacheKey = getHeroCacheKey(provider.value);
        cacheStorage.setString(
          cacheKey,
          JSON.stringify({timestamp: Date.now(), hero}),
        );
        if (ARCHIVE_HERO_PROVIDERS.has(provider.value)) {
          writeHeroHistory(provider.value, hero.link);
        }
        return;
      }
      setHero({link: '', image: '', title: ''}, providerCacheScope);
    };

    if (!provider?.value) {
      setHero({link: '', image: '', title: ''}, providerCacheScope);
      return;
    }

    const badHeroLink = cacheStorage.getString(
      getHeroBadLinkKey(provider.value),
    );
    const cacheKey = getHeroCacheKey(provider.value);
    const cached = cacheStorage.getString(cacheKey);
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        const isFresh =
          parsed?.timestamp && Date.now() - parsed.timestamp < heroCacheTtlMs;
        if (isFresh && parsed?.hero?.link && parsed.hero.link !== badHeroLink) {
          setHero(parsed.hero, providerCacheScope);
          return;
        }
      } catch {
        // ignore cache parsing errors
      }
    }

    const resolveHero = async () => {
      let nextHero: Post | null = null;

      if (provider?.value && ARCHIVE_HERO_PROVIDERS.has(provider.value)) {
        try {
          const history = readHeroHistory(provider.value);
          nextHero = await fetchArchiveHero({
            providerValue: provider.value,
            history,
            signal: controller.signal,
          });
        } catch (fetchError) {
          console.error('Error fetching archive hero:', fetchError);
        }
      }

      if (!nextHero && heroPost?.link && heroPost.link !== badHeroLink) {
        nextHero = heroPost;
      }

      if (!isActive) {
        return;
      }

      setHeroData(nextHero);
      if (nextHero?.link && nextHero.link !== badHeroLink) {
        cacheStorage.delete(getHeroBadLinkKey(provider.value));
      }
    };

    resolveHero();

    return () => {
      isActive = false;
      controller.abort();
    };
  }, [
    heroPost,
    provider?.value,
    providerCacheScope,
    setHero,
    heroCacheTtlMs,
    heroRetryNonce,
  ]);

  // Optimized refresh handler
  const handleRefresh = useCallback(async () => {
    try {
      await refetch();
    } catch (refreshError) {
      console.error('Error refreshing home data:', refreshError);
    } finally {
      // A user refresh retries artwork and slides excluded in this session.
      setHeroRefreshNonce(value => value + 1);
    }
  }, [refetch]);

  const keyExtractor = useCallback((item: HomePageData) => item.filter, []);
  const homeViewabilityConfig = useMemo(
    () => ({itemVisiblePercentThreshold: 10, minimumViewTime: 100}),
    [],
  );
  const handleVisibleSectionsChanged = useCallback(
    ({viewableItems}: {viewableItems: Array<{item?: HomePageData}>}) => {
      activateCategories(
        viewableItems
          .map(token => token.item?.filter || '')
          .filter((filter): filter is string => Boolean(filter)),
      );
    },
    [activateCategories],
  );

  const renderSliderItem = useCallback(
    ({item}: {item: HomePageData}) => (
      <View className="relative z-20">
        <Slider
          homeAppearance
          error={item.error}
          onRetry={handleRefresh}
          retrying={isRefetching}
          isLoading={!!item.isLoading}
          title={resolveCatalogTitle(item)}
          posts={item.Posts}
          filter={item.filter}
          onHorizontalDragStart={lockDrawerDuringHorizontalDrag}
          onHorizontalDragEnd={releaseDrawerAfterHorizontalDrag}
        />
      </View>
    ),
    [
      lockDrawerDuringHorizontalDrag,
      releaseDrawerAfterHorizontalDrag,
      resolveCatalogTitle,
      handleRefresh,
      isRefetching,
    ],
  );

  const scrollKey = useMemo(() => {
    return `${provider?.value ?? 'none'}:${homeData.length}`;
  }, [provider?.value, homeData.length]);

  useEffect(() => {
    scrollOffset.setValue(0);
    setScrolled(false);
  }, [scrollKey, scrollOffset]);

  // Memoized error message
  const errorComponent = useMemo(() => {
    if (isLoading || homeData.length > 0) {
      return null;
    }
    return (
      <HomeRowState
        error={!!error}
        onRetry={handleRefresh}
        retrying={isRefetching}
      />
    );
  }, [error, isLoading, homeData.length, handleRefresh, isRefetching]);

  // Early return for no providers
  if (
    !installedProviders ||
    installedProviders.length === 0 ||
    !provider?.value
  ) {
    return <Tutorial />;
  }

  return (
    <QueryErrorBoundary>
      <GestureHandlerRootView style={{flex: 1}}>
        <SafeAreaView className="bg-black flex-1">
          <View style={{flex: 1}}>
            <ProviderDrawer
              visible={isDrawerOpen && !disableDrawer}
              onClose={() => setIsDrawerOpen(false)}
            />
            <StatusBar
              style="light"
              animated={true}
              translucent={true}
              backgroundColor="transparent"
            />

            <Animated.FlatList
              ref={homeListRef}
              key={scrollKey}
              data={homeData}
              keyExtractor={keyExtractor}
              renderItem={renderSliderItem}
              onViewableItemsChanged={handleVisibleSectionsChanged}
              viewabilityConfig={homeViewabilityConfig}
              onLayout={event => setFeedHeight(event.nativeEvent.layout.height)}
              onScroll={handleScroll}
              scrollEventThrottle={16} // Optimize scroll performance
              showsVerticalScrollIndicator={false}
              style={{backgroundColor: 'black'}}
              initialNumToRender={3}
              maxToRenderPerBatch={2}
              windowSize={5}
              updateCellsBatchingPeriod={50}
              removeClippedSubviews
              ListHeaderComponent={
                <>
                  <HeroOptimized
                    key={`${providerCacheScope}:${heroRefreshNonce}`}
                    posts={homeData
                      .flatMap(section => section.Posts)
                      .slice(0, 20)}
                    isActive={
                      isHomeFocused && !scrolled
                    }
                    isDrawerOpen={isDrawerOpen}
                    searchActive={searchActive}
                    onImageError={handleHeroImageError}
                  />

                  <ContinueWatching
                    onHorizontalDragStart={lockDrawerDuringHorizontalDrag}
                    onHorizontalDragEnd={releaseDrawerAfterHorizontalDrag}
                  />
                </>
              }
              ListFooterComponent={
                <>
                  {errorComponent}
                  <View className="h-16" />
                </>
              }
              refreshControl={
                <RefreshControl
                  colors={[primary]}
                  tintColor={primary}
                  progressBackgroundColor="black"
                  refreshing={isRefetching}
                  onRefresh={handleRefresh}
                />
              }
            />
            <HomeHeader
              isDrawerOpen={isDrawerOpen}
              onOpenDrawer={() => setIsDrawerOpen(true)}
              searchActive={searchActive}
              setSearchActive={setSearchActive}
              backgroundOpacity={toolbarOpacity}
            />
            {canOpenDrawerFromEdge ? (
              <View
                {...edgeHandlePanResponder.panHandlers}
                pointerEvents="box-only"
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  bottom: 0,
                  width: DRAWER_EDGE_HANDLE_WIDTH,
                  zIndex: 30,
                }}
              />
            ) : null}
          </View>
        </SafeAreaView>
      </GestureHandlerRootView>
    </QueryErrorBoundary>
  );
};

export default React.memo(Home);
