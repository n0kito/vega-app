import {foregroundOnPrimary} from '../lib/utils/themeColors';
import useThemeStore from '../lib/zustand/themeStore';
import React, {memo, useCallback, useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Pressable,
  Text,
  TouchableOpacity,
  View,
  Animated,
  Easing,
  useWindowDimensions,
  PanResponder,
  AppState,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import LinearGradient from 'react-native-linear-gradient';
import useWatchListStore from '../lib/zustand/watchListStore';
import type {Post} from '../lib/providers/types';
import {useNavigation} from '@react-navigation/native';
import {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {HomeStackParamList} from '../App';
import useContentStore from '../lib/zustand/contentStore';
import useHeroStore from '../lib/zustand/herostore';
import Ionicons from '@expo/vector-icons/Ionicons';
import {useHeroMetadata} from '../lib/hooks/useHomePageData';
import {useTranslation} from 'react-i18next';
import RemoteLogo from './RemoteLogo';
import type {ArtworkCandidates} from '../lib/services/artworkSelection';
import {useLogoFallback} from '../lib/hooks/useLogoFallback';
import {ALTADEFINIZIONE_PROVIDER, useProviderArtworkRecovery} from '../lib/hooks/useProviderArtworkRecovery';
import {perfNow, perfTrace, startPerfNavigation} from '../lib/utils/perfTrace';
import {getProviderCacheScope} from '../lib/utils/providerCacheScope';
import {useReducedMotion} from '../lib/hooks/useReducedMotion';
import HeroArtwork from './HeroArtwork';
import HomeRowState from './HomeRowState';
import {HERO_INTERVAL_MS, heroSwipeTarget, useHeroCarouselMotion} from '../lib/hooks/useHeroCarouselMotion';
import {isHeroArtworkEligible} from '../lib/utils/animeHeroEligibility';
import {heroCtaKey} from '../lib/utils/heroCta';
import {uniqueHeroPosts} from '../lib/utils/heroPolicy';
import {getHomeHeroLayout, HOME_FONT} from './homePresentation';

type HeroCardProps = {
  layout: ReturnType<typeof getHomeHeroLayout>;
  onContentHeight: (height: number) => void;
  hero: Post;
  provider: {value: string};
  reducedMotion: boolean;
  onFailure: (link: string) => void;
  onReady: (link: string, ready: boolean) => void;
};

const HeroCard = memo(
  ({hero, provider, reducedMotion, onFailure, onReady, layout, onContentHeight}: HeroCardProps) => {
    const {t} = useTranslation();
    const primary = useThemeStore(state => state.primary);
    const onPrimary = foregroundOnPrimary(primary);
    const insets = useSafeAreaInsets();
    const [failedImages, setFailedImages] = useState<Set<string>>(
      () => new Set(),
    );
    const [loadedBackground, setLoadedBackground] = useState('');
    const [artworkSize, setArtworkSize] = useState<{
      uri: string;
      width: number;
      height: number;
    } | null>(null);
    const [loadedLogo, setLoadedLogo] = useState('');
    const preparationStarted = useRef(perfNow());
    const reportedReady = useRef(false);
    const {watchList, addItem, removeItem} = useWatchListStore();
    const isSaved = watchList.some(item => item.link === hero?.link);

    const navigation =
      useNavigation<NativeStackNavigationProp<HomeStackParamList>>();

    // Use React Query for hero metadata
    const {
      data: heroData,
      isLoading,
      error,
    } = useHeroMetadata(hero?.link || '', provider.value);
    const handlePlayPress = useCallback(() => {
      if (hero?.link) {
        startPerfNavigation(provider.value);
        navigation.navigate('Info', {
          link: hero.link,
          provider: provider.value,
          poster: heroData?.image || heroData?.poster || heroData?.background,
          variants: hero?.variants,
          dubStatus: hero?.dubStatus,
          dubStatusKey: hero?.dubStatusKey,
        });
      }
    }, [
      navigation,
      hero?.link,
      hero?.variants,
      hero?.dubStatus,
      hero?.dubStatusKey,
      provider.value,
      heroData,
    ]);

    const backgroundCandidates = React.useMemo(() => {
      const candidates = (heroData as {artworkCandidates?: ArtworkCandidates})
        ?.artworkCandidates?.background;
      const values = candidates?.length
        ? candidates
        : [heroData?.background, heroData?.image, heroData?.poster];
      return Array.from(
        new Set(
          [...values, hero?.image].filter(
            (value): value is string => !!value?.trim(),
          ),
        ),
      );
    }, [heroData, hero?.image]);

    const logoCandidates = React.useMemo(() => {
      const candidates = (heroData as {artworkCandidates?: ArtworkCandidates})
        ?.artworkCandidates?.logo;
      const values = candidates?.length ? candidates : [heroData?.logo];
      return Array.from(
        new Set(values.filter((value): value is string => !!value?.trim())),
      );
    }, [heroData]);

    const isAltadefinizione = provider.value === ALTADEFINIZIONE_PROVIDER;
    const backgroundArtwork = heroData?.extra?.artworkCandidates?.background as Array<{url: string}> | undefined;
    const providerBackground = useProviderArtworkRecovery({
      enabled: isAltadefinizione && !!heroData,
      link: hero.link,
      field: 'background',
      candidates: backgroundArtwork?.map(candidate => candidate.url) ?? [heroData?.background],
    });
    const providerPoster = useProviderArtworkRecovery({
      enabled: isAltadefinizione && !!heroData && !providerBackground.uri && !providerBackground.isResolving,
      link: hero.link,
      field: 'poster',
      candidates: [heroData?.poster, hero?.image].filter(uri => uri !== heroData?.background),
    });
    const nextKnownBackground = React.useMemo(() => {
      return backgroundCandidates.find(
        uri => !failedImages.has(`${hero?.link}|${uri}`),
      );
    }, [backgroundCandidates, failedImages, hero?.link]);
    const currentImageUri = isAltadefinizione && heroData
      ? providerBackground.uri || (!providerBackground.isResolving ? providerPoster.uri : undefined)
      : nextKnownBackground;
    const artworkIsResolving = providerBackground.isResolving || providerPoster.isResolving;

    const artworkEligible = isHeroArtworkEligible(
      provider.value, hero.link, heroData, currentImageUri,
    );

    useEffect(() => {
      if (
        !isLoading &&
        !artworkIsResolving &&
        hero?.link &&
        ((error && !heroData) || !currentImageUri || (!!heroData && !artworkEligible))
      ) {
        onFailure(hero.link);
      }
    }, [error, heroData, hero?.link, onFailure, isLoading, currentImageUri, artworkEligible, artworkIsResolving]);

    const handleImageError = useCallback(() => {
      if (hero?.link && currentImageUri) {
        const imageKey = `${hero.link}|${currentImageUri}`;
        setFailedImages(previous => new Set(previous).add(imageKey));
      }
    }, [currentImageUri, hero?.link]);

    // Memoized genres
    const displayGenres = React.useMemo(() => {
      if (!heroData) {
        return [];
      }
      const tags: string[] = heroData.tags?.length
        ? heroData.tags
        : heroData.genres || heroData.genre || [];
      const tagKeys = (heroData as {tagKeys?: Record<string, string>}).tagKeys;
      return tags.slice(0, 3).map(tag => {
        const key = tagKeys?.[tag];
        return key ? t(key) : tag;
      });
    }, [heroData, provider.value, t]);
    const displayTitle = React.useMemo(() => {
      if (!heroData) {
        return '';
      }
      const titleKey = (
        heroData as {
          titleKey?: string;
          titleParams?: Record<string, string | number>;
        }
      ).titleKey;
      if (titleKey) {
        return t(
          titleKey,
          (
            heroData as {
              titleParams?: Record<string, string | number>;
            }
          ).titleParams,
        );
      }
      return heroData.title || '';
    }, [heroData, t]);

    const {
      uri: logoUri,
      onError: handleLogoError,
      onLoad: handleLogoLoad,
      isResolving: resolvingLogo,
    } = useLogoFallback({
      providerValue: provider.value,
      link: hero?.link || '',
      candidates: logoCandidates,
    });

    const ready =
      artworkEligible &&
      !!heroData &&
      !isLoading &&
      !!currentImageUri &&
      loadedBackground === currentImageUri &&
      !resolvingLogo &&
      (!logoUri || loadedLogo === logoUri);
    useEffect(() => {
      if (ready && !reportedReady.current) {
        reportedReady.current = true;
        perfTrace('hero_ready', {
          provider: provider.value,
          durationMs: Math.round(perfNow() - preparationStarted.current),
        });
      }
      onReady(hero.link, ready);
      return () => onReady(hero.link, false);
    }, [hero.link, ready, onReady, provider.value]);
    return (
      <View style={{backgroundColor: 'black'}}>
        <View
          testID="hero-frame"
          style={{
            height: layout.tablet ? undefined : layout.frameHeight,
            minHeight: layout.tablet ? layout.frameHeight : undefined,
            paddingTop: insets.top + 56,
          }}>
          <Pressable
            onPress={handlePlayPress}
            accessibilityRole="button"
            accessibilityLabel={displayTitle || hero?.title}
            style={{position: 'absolute', width: '100%', height: '100%'}}>
            {!currentImageUri || !artworkEligible ? (
              <View style={{flex: 1, backgroundColor: '#141519'}} />
            ) : (
              <HeroArtwork
                key={`${hero?.link}|${currentImageUri}`}
                uri={currentImageUri}
                reducedMotion={reducedMotion}
                animateOnLoad={false}
                onError={isAltadefinizione && heroData
                  ? (providerBackground.uri ? providerBackground.onError : providerPoster.onError)
                  : handleImageError}
                onLoad={size => {
                  setLoadedBackground(currentImageUri);
                  if (size) {
                    setArtworkSize({uri: currentImageUri, ...size});
                  }
                }}
              />
            )}
            <LinearGradient
              pointerEvents="none"
              colors={['rgba(0,0,0,0.65)', 'transparent']}
              style={{position: 'absolute', top: 0, width: '100%', height: '25%'}}
            />
            <LinearGradient
              pointerEvents="none"
              colors={['transparent', 'black']}
              style={{position: 'absolute', bottom: 0, width: '100%', height: layout.tablet ? '33.333%' : '50%'}}
            />
            {layout.tablet && (
              <LinearGradient
                pointerEvents="none"
                colors={['black', 'transparent']}
                start={{x: 0, y: 0.5}} end={{x: 1, y: 0.5}}
                style={{position: 'absolute', width: '100%', height: '100%'}}
              />
            )}
          </Pressable>

          <View style={{flex: 1}} />
          <View
            testID="hero-content"
            onLayout={event => {
              if (layout.tablet) {onContentHeight(event.nativeEvent.layout.height);}
            }}
            style={{
              paddingHorizontal: layout.inset,
              maxWidth: layout.tablet
                ? layout.contentWidth + layout.inset * 2
                : undefined,
              // Poster fallback may contain lettering. Separate its title block
              // instead of overlapping another logo over the same image text.
              backgroundColor:
                (artworkSize?.uri === currentImageUri &&
                  artworkSize &&
                  artworkSize.width < artworkSize.height * 0.85) ||
                (currentImageUri !== heroData?.background &&
                  (currentImageUri === heroData?.poster ||
                    currentImageUri === hero?.image))
                  ? 'black'
                  : undefined,
              paddingTop: 16,
              paddingBottom: 12,
              gap: 12,
              flexShrink: 0,
            }}>
            {logoUri ? (
              <RemoteLogo
                align="left"
                uri={logoUri}
                width={Math.min(
                  layout.contentWidth - layout.inset * 2,
                  layout.tablet ? 200 : 380,
                )}
                height={layout.logoHeight}
                onError={handleLogoError}
                onLoad={() => {
                  handleLogoLoad();
                  setLoadedLogo(logoUri);
                }}
              />
            ) : (
              <Text
                numberOfLines={3}
                style={{
                  color: 'white',
                  fontSize: 30,
                  lineHeight: 34,
                  fontFamily: HOME_FONT.heading,
                }}>
                {displayTitle || hero?.title || t('Home')}
              </Text>
            )}
            {displayGenres.length > 0 && (
              <Text
                numberOfLines={1}
                style={{
                  color: '#DADADA',
                  fontSize: 12,
                  lineHeight: 18,
                  fontFamily: HOME_FONT.regular,
                }}>
                {displayGenres.join(' · ')}
              </Text>
            )}
            {!!heroData?.synopsis && (
              <Text
                numberOfLines={3}
                style={{
                  color: '#F8F8F8',
                  fontSize: 14,
                  lineHeight: 20,
                  fontFamily: HOME_FONT.regular,
                }}>
                {heroData.synopsis}
              </Text>
            )}
            {error && !isLoading && (
              <Text numberOfLines={2} style={{color: '#A0A0A0', fontSize: 14, lineHeight: 22}}>
                {t('Unable to load details')}
              </Text>
            )}
            {!!hero?.link && (
              <View style={{flexDirection: 'row', gap: 12, marginTop: 12}}>
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={handlePlayPress}
                  activeOpacity={0.8}
                  style={{
                    flex: 1,
                    minHeight: 48,
                    borderRadius: 24,
                    backgroundColor: primary,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 10,
                    padding: 10,
                  }}>
                  <Ionicons name="play-outline" size={24} color={onPrimary} />
                  <Text
                    numberOfLines={2}
                    style={{
                      color: onPrimary,
                      fontSize: 16,
                      lineHeight: 24,
                      fontFamily: HOME_FONT.bold,
                      flexShrink: 1,
                      textAlign: 'center',
                    }}>
                    {t(heroCtaKey(heroData))}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={t(
                    isSaved ? 'Remove from watch list' : 'Add to watch list',
                  )}
                  accessibilityState={{selected: isSaved}}
                  onPress={() => {
                    if (isSaved) {
                      removeItem(hero.link);
                    } else {
                      addItem({
                        title: displayTitle || hero.title,
                        poster:
                          heroData?.poster || heroData?.image || hero.image,
                        link: hero.link,
                        provider: provider.value,
                      });
                    }
                  }}
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 24,
                    borderWidth: 2,
                    borderColor: primary,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                  <Ionicons
                    name={isSaved ? 'bookmark' : 'bookmark-outline'}
                    size={24}
                    color={primary}
                  />
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </View>
    );
  },
);
HeroCard.displayName = 'HeroCard';

interface HeroProps {
  posts?: Post[];
  isActive?: boolean;
  isDrawerOpen: boolean;
  searchActive?: boolean;
  onImageError?: (link?: string) => void;
}

const Hero = memo(
  ({
    isDrawerOpen,
    searchActive = false,
    onImageError,
    posts = [],
    isActive = true,
  }: HeroProps) => {
    const reducedMotion = useReducedMotion();
    const progress = useRef(new Animated.Value(0)).current;
    const [failedSlides, setFailedSlides] = useState<Set<string>>(
      () => new Set(),
    );
    const [appState, setAppState] = useState(AppState.currentState);
    useEffect(() => {
      const subscription = AppState.addEventListener('change', setAppState);
      return () => subscription.remove();
    }, []);
    const {t} = useTranslation();
    const primary = useThemeStore(state => state.primary);
    const {provider} = useContentStore(state => state);
    const {hero: storedHero, providerScope} = useHeroStore(state => state);
    const scope = getProviderCacheScope(provider.value);
    const initialHero = providerScope === scope ? storedHero : undefined;
    const {width, height, fontScale} = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const measureKey = `${scope}:${width}:${height}:${fontScale}:${insets.top}`;
    const [contentMeasure, setContentMeasure] = useState({key: '', height: 0});
    const onContentHeight = useCallback((contentHeight: number) => {
      const measured = Math.ceil(contentHeight);
      setContentMeasure(previous => {
        if (previous.key === measureKey && previous.height >= measured) {return previous;}
        return {key: measureKey, height: measured};
      });
    }, [measureKey]);
    const layout = getHomeHeroLayout(width, height, fontScale, insets.top,
      contentMeasure.key === measureKey ? contentMeasure.height : 0);
    const [selectedLink, setSelectedLink] = useState('');
    const slides = React.useMemo(() => {
      return uniqueHeroPosts(
        [initialHero, ...posts].filter(post => post && !failedSlides.has(post.link)),
        provider.value,
      ).slice(0, 6);
    }, [initialHero, posts, failedSlides, provider.value]);
    const page = Math.max(
      0,
      slides.findIndex(post => post.link === selectedLink),
    );
    const requested = slides[page];
    const [readyLinks, setReadyLinks] = useState<Set<string>>(() => new Set());
    const motionActive = appState !== 'background' && appState !== 'inactive' &&
      isActive && !searchActive && !isDrawerOpen;
    const motion = useHeroCarouselMotion({
      requestedLink: requested?.link || '',
      ready: !!requested && readyLinks.has(requested.link),
      active: motionActive,
      reducedMotion,
      excludedLinks: failedSlides,
    });
    const {displayedLink, beginDrag, moveDrag, endDrag} = motion;
    const [preparationExpired, setPreparationExpired] = useState(false);
    const [retryGeneration, setRetryGeneration] = useState(0);
    const requestedAt = useRef(perfNow());
    const visible = slides.find(post => post.link === displayedLink);
    const displayedPage = slides.findIndex(post => post.link === displayedLink);
    const isLoading =
      !visible ||
      requested?.link !== displayedLink ||
      !readyLinks.has(displayedLink);
    const onReady = useCallback((link: string, ready: boolean) => {
      setReadyLinks(previous => {
        if (previous.has(link) === ready) {
          return previous;
        }
        const next = new Set(previous);
        if (ready) {
          next.add(link);
        } else {
          next.delete(link);
        }
        return next;
      });
    }, []);
    useEffect(() => {
      if (displayedLink) {
        perfTrace('hero_presented', {
          provider: provider.value,
          waitMs: Math.round(perfNow() - requestedAt.current),
        });
      }
    }, [displayedLink, provider.value]);
    // Keep the current card mounted while preparing the requested and next card.
    const mountedSlides = preparationExpired && !visible ? [] : slides.filter(
      post =>
        post.link === visible?.link ||
        post.link === motion.outgoing?.link ||
        post.link === requested?.link ||
        (!!visible &&
          requested?.link === displayedLink &&
          !motion.transitioning &&
          appState === 'active' &&
          isActive &&
          !searchActive &&
          !isDrawerOpen &&
          post.link === slides[(page + 1) % slides.length]?.link),
    );
    const setPage = useCallback(
      (index: number) => {
        requestedAt.current = perfNow();
        setSelectedLink(slides[index]?.link || '');
      },
      [slides],
    );
    const swipe = React.useMemo(
      () => PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          motionActive && !!visible && !motion.transitioning &&
          Math.abs(gesture.dx) > 12 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 2,
        onPanResponderGrant: beginDrag,
        onPanResponderMove: (_, gesture) => {
          const neighbor = displayedPage + (gesture.dx < 0 ? 1 : -1);
          moveDrag(gesture.dx, width, neighbor >= 0 && neighbor < slides.length);
        },
        onPanResponderRelease: (_, gesture) => {
          endDrag();
          const next = heroSwipeTarget(displayedPage, slides.length, width, gesture.dx, gesture.vx);
          setPage(next);
        },
        onPanResponderTerminate: endDrag,
      }),
      [motionActive, !!visible, motion.transitioning, displayedPage, slides.length,
        width, beginDrag, moveDrag, endDrag, setPage],
    );
    useEffect(() => {
      if (motion.transitioning) {
        progress.setValue(reducedMotion ? 1 : 0);
        return;
      }
      if (motion.dragging) {return;}
      if (
        appState !== 'active' ||
        isLoading ||
        !isActive ||
        searchActive ||
        isDrawerOpen ||
        slides.length < 2
      ) {
        progress.setValue(1);
        return;
      }
      progress.setValue(reducedMotion ? 1 : 0);
      const timer = setTimeout(
        () => setPage((page + 1) % slides.length),
        HERO_INTERVAL_MS,
      );
      const animation = Animated.timing(progress, {
        toValue: 1,
        duration: HERO_INTERVAL_MS,
        easing: Easing.linear,
        useNativeDriver: true,
      });
      if (!reducedMotion) {
        animation.start();
      }
      return () => {
        clearTimeout(timer);
        animation.stop();
      };
    }, [
      page,
      motion.transitioning,
      motion.dragging,
      slides.length,
      isActive,
      searchActive,
      isDrawerOpen,
      isLoading,
      appState,
      setPage,
      progress,
      reducedMotion,
    ]);

    useEffect(() => {
      if (visible || !isActive || appState !== 'active') {return;}
      const timer = setTimeout(() => setPreparationExpired(true), 45000);
      return () => clearTimeout(timer);
    }, [!!visible, isActive, appState, retryGeneration]);

    const reportedLinks = useRef(new Set<string>());
    const retryPreparation = useCallback(() => {
      reportedLinks.current.clear();
      setFailedSlides(new Set());
      setPreparationExpired(false);
      setRetryGeneration(value => value + 1);
    }, []);
    const reportHeroFailure = useCallback(
      (failedLink: string) => {
        if (!reportedLinks.current.has(failedLink)) {
          reportedLinks.current.add(failedLink);
          setFailedSlides(previous => new Set(previous).add(failedLink));
          if (failedLink === initialHero?.link) {
            onImageError?.(failedLink);
          }
        }
      },
      [onImageError, initialHero?.link],
    );

    return (
      <View testID="hero-carousel" style={{backgroundColor: 'black'}} {...swipe.panHandlers}>
        {!visible && (
          <View
            testID="hero-loading"
            accessibilityState={{busy: !preparationExpired && !(slides.length === 0 && failedSlides.size > 0)}}
            style={{
              height: layout.frameHeight,
              backgroundColor: 'black',
              justifyContent: 'center',
              padding: layout.inset,
            }}>
            {(preparationExpired || (!slides.length && failedSlides.size > 0)) ? (
              <HomeRowState error messageKey="Unable to load details"
                retryTestID="hero-retry" onRetry={retryPreparation} />
            ) : (
              <ActivityIndicator testID="hero-loading-indicator" color={primary} size="large"
                accessibilityRole="progressbar" accessibilityLabel={t('Loading home content')} />
            )}
          </View>
        )}
        {mountedSlides.map(post => {
          const shown = post.link === visible?.link;
          const leaving = post.link === motion.outgoing?.link;
          return (
            <Animated.View
              key={`${scope}:${post.link}`}
              testID={shown ? 'hero-visible' : leaving ? 'hero-outgoing' : 'hero-preparing'}
              pointerEvents={shown && !motion.transitioning && !motion.dragging ? 'auto' : 'none'}
              accessibilityElementsHidden={!shown || motion.transitioning}
              importantForAccessibility={shown && !motion.transitioning ? 'auto' : 'no-hide-descendants'}
              style={[
                shown ? {opacity: Animated.multiply(motion.blend, motion.dragOpacity)} : {
                  position: 'absolute', left: 0, right: 0, top: 0,
                  opacity: leaving
                    ? Animated.multiply(motion.outgoing!.opacity,
                        motion.blend.interpolate({inputRange: [0, 1], outputRange: [1, 0]}))
                    : 0,
                },
                {zIndex: shown ? 1 : 0},
              ]}>
              <HeroCard
                layout={layout}
                onContentHeight={onContentHeight}
                hero={post}
                provider={provider}
                reducedMotion={reducedMotion}
                onFailure={reportHeroFailure}
                onReady={onReady}
              />
            </Animated.View>
          );
        })}
        {slides.length > 1 && (
          <View
            style={{
              flexDirection: 'row',
              paddingHorizontal: layout.inset,
              paddingTop: 0,
              paddingBottom: 16,
            }}>
            {slides.map((item, index) => (
              <Pressable
                key={item.link}
                onPress={() => setPage(index)}
                accessibilityRole="button"
                accessibilityLabel={t('Home slide', {
                  number: index + 1,
                  total: slides.length,
                })}
                accessibilityState={{selected: displayedPage === index}}
                style={{
                  width: layout.indicatorTargetWidth,
                  height: 48,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                <View
                  style={{
                    width: layout.indicatorWidth,
                    height: 7,
                    borderRadius: 4,
                    backgroundColor: '#DADADA',
                    overflow: 'hidden',
                  }}>
                  {index === displayedPage && (
                    <Animated.View
                      style={{
                        width: layout.indicatorWidth,
                        height: 7,
                        borderRadius: 4,
                        backgroundColor: primary,
                        transform: [
                          {
                            translateX: progress.interpolate({
                              inputRange: [0, 1],
                              outputRange: [-layout.indicatorWidth, 0],
                            }),
                          },
                        ],
                      }}
                    />
                  )}
                </View>
              </Pressable>
            ))}
          </View>
        )}
      </View>
    );
  },
);

Hero.displayName = 'Hero';

export default Hero;
