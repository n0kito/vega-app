import VegaModal from './VegaModal';
import {DRM_PLAYER_ONLY} from '../lib/utils/streamDrm';
import React, {useState, useMemo, useCallback, useEffect, useLayoutEffect, useRef} from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ToastAndroid,
  Alert,
  Modal,
  FlatList,
  ActivityIndicator,
  Pressable,
  ScrollView,
  TextInput,
  AppState,
  unstable_batchedUpdates,
} from 'react-native';
import {useShallow} from 'zustand/react/shallow';
import {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {
  useFocusEffect,
  useIsFocused,
  useNavigation,
} from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import Feather from '@expo/vector-icons/Feather';
import InfoSeasonPicker from './InfoSeasonPicker';
import {HOME_FONT} from './homePresentation';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  cancelAnimation,
} from 'react-native-reanimated';
import * as IntentLauncher from 'expo-intent-launcher';
import RNReactNativeHapticFeedback from 'react-native-haptic-feedback';
import {EpisodeLink, Info, Link} from '../lib/providers/types';
import {RootStackParamList} from '../App';
import Downloader from './Downloader';
import {
  cacheStorage,
  mainStorage,
  settingsStorage,
  watchHistoryStorage,
} from '../lib/storage';
import {ifExists} from '../lib/file/ifExists';
import {
  getEpisodeProgressPercent,
  getEpisodeProgressSnapshot,
  markEpisodesManuallyWatched,
  setEpisodeManuallyWatched,
  WATCH_COMPLETION_PERCENT,
} from '../lib/storage/ManualEpisodeCompletionStorage';
import {loadSeasonEpisodes, useEpisodes, useStreamData} from '../lib/hooks/useEpisodes';
import {
  createSeasonPrefetchQueue,
  getSeasonPrefetchLinks,
  getUnwatchedEpisodeInGroup,
  resolveManualSeriesResume,
  updateSeriesCatalogFromCache,
} from '../lib/services/seriesCatalogSync';
import {readSharedAnimeEpisodes} from '../lib/services/animeMetadataSharing';
import {
  prefetchMarkThroughInventory,
  resolveEpisodesThroughTarget,
} from '../lib/services/episodesThroughTarget';
import {isPerfTraceEnabled, measurePerfSync, perfTrace, startPerfSpan, traceAsync} from '../lib/utils/perfTrace';
import {
  clearEpisodePlaybackProgress,
  getSeriesCatalog,
  getSeriesCatalogRevision,
  recomputeSeriesCompletion,
  recordEpisodePlaybackProgress,
  setSeriesCatalog,
} from '../lib/storage/SeriesCompletionStorage';
import {
  getWatchProgressString,
  sameWatchContent,
  sameWatchEpisode,
  watchProgressKey,
} from '../lib/storage/SharedAnimeWatchIdentity';
import useWatchHistoryStore from '../lib/zustand/watchHistrory';
import useThemeStore from '../lib/zustand/themeStore';
import SkeletonLoader from './Skeleton';
import {useTranslation} from 'react-i18next';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {openInWebVideoCaster} from '../lib/cast/webVideoCaster';
import GoogleCast, {
  CastButton,
  CastState,
  useCastState,
  useRemoteMediaClient,
} from 'react-native-google-cast';
import {prepareNativeCastQueue} from '../lib/cast/nativeCast';
import {observeNativeCastPlayback} from '../lib/cast/nativeCastPlayback';
import {
  clearActiveVegaCastTracking,
  fetchVegaCastProgress,
  getActiveVegaCastTracking,
  normalizeVegaCastEpisodeProgress,
  openVegaCastReceiverUrl,
  prepareVegaCastLaunchData,
  saveActiveVegaCastTracking,
  VegaCastEpisodeProgressSnapshot,
  VegaCastTracking,
} from '../lib/cast/vegaCast';
import {setClipboardString} from '../lib/utils/clipboard';
import {buildProviderCacheKey} from '../lib/utils/providerCacheScope';
import {hasStreamRequestHeaders} from '../lib/utils/streamHeaders';
import EpisodeMetadata from './EpisodeMetadata';
import {ALTADEFINIZIONE_PROVIDER} from '../lib/hooks/useProviderArtworkRecovery';
import {resolveInfoPlaybackIndex} from '../lib/utils/infoPlaybackTarget';
import {infoCtaKey} from '../lib/utils/infoCta';
import {getFillerEpisodes} from '../lib/services/fillerDatabase';
import {needsPrePlayRefresh, resolvePrePlayEpisodes} from '../lib/utils/prePlayEpisodes';
import {
  getInfoPlaybackSelection,
  isLatestManualEpisodeMark,
  type ContinueWatchingTarget,
} from '../lib/utils/continueWatching';

export interface InfoPlaybackAction {
  label: string;
  detail: string;
  available: boolean;
  loading: boolean;
}

interface SeasonListProps {
  episodesVisible: boolean;
  tabletColumns?: number;
  movieBackground?: string;
  playbackActionRef?: React.MutableRefObject<(() => void) | null>;
  onPlaybackActionChange?: (action: InfoPlaybackAction | null) => void;
  LinkList: Link[];
  poster: {
    logo?: string;
    poster?: string;
    background?: string;
  };
  type: string;
  metaTitle: string;
  providerValue: string;
  contentInfo?: Info;
  excludedQualities?: string[];
  checkContent?: () => Promise<unknown>;
  aniSkipMalId?: number;
  contentIds?: {
    malId?: number;
    anilistId?: number;
    imdbId?: string;
    tmdbId?: number;
  };
  refreshing?: boolean;
  refreshVersion?: number;
  routeParams: Readonly<{
    link: string;
    provider?: string;
    poster?: string;
    continueWatchingTarget?: ContinueWatchingTarget;
  }>;
}

const EMPTY_EPISODES: EpisodeLink[] = [];

interface PlayHandlerProps {
  linkIndex: number;
  type: string;
  primaryTitle: string;
  secondaryTitle?: string;
  seasonTitle: string;
  seasonNumber?: number;
  episodeData: EpisodeLink[] | Link['directLinks'];
  seasonEpisodesLink?: string;
}

interface StickyMenuState {
  active: boolean;
  link?: string;
  type?: string;
}

interface ResumeProgress {
  currentTime: number;
  duration?: number;
  episodeTitle?: string;
  episodeNumber?: number;
  episodeLink?: string;
  seasonTitle?: string;
  seasonNumber?: number;
  seasonEpisodesLink?: string;
}

interface PendingPlay {
  isResume: boolean;
  episodeNumber?: number;
  episodeTitle?: string;
  episodeLink?: string;
  seasonNumber?: number;
  seasonEpisodesLink?: string;
}

interface ExternalPlayerContext {
  currentEpisodeLink: string;
  episodeList: EpisodeLink[];
  seasonTitle?: string;
  seasonNumber?: number;
  seasonEpisodesLink?: string;
}

type PlayableItem = {
  title?: string;
  link?: string;
  episodeNumber?: number;
  seasonNumber?: number;
};

type LinkWithDisplayTitle = Link & {
  displayTitle: string;
  seasonValue: string;
};

const formatResumeTime = (seconds: number) => {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const remainingSeconds = safeSeconds % 60;
  const pad = (value: number) => value.toString().padStart(2, '0');

  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(remainingSeconds)}`;
  }

  return `${pad(minutes)}:${pad(remainingSeconds)}`;
};

const areResumeProgressEqual = (
  left: ResumeProgress | null,
  right: ResumeProgress | null,
) => {
  if (!left && !right) {
    return true;
  }
  if (!left || !right) {
    return false;
  }
  return (
    left.currentTime === right.currentTime &&
    left.duration === right.duration &&
    left.episodeTitle === right.episodeTitle &&
    left.episodeNumber === right.episodeNumber &&
    left.episodeLink === right.episodeLink &&
    left.seasonTitle === right.seasonTitle &&
    left.seasonNumber === right.seasonNumber &&
    left.seasonEpisodesLink === right.seasonEpisodesLink
  );
};

const areProgressMapsEqual = (
  left: Record<string, number>,
  right: Record<string, number>,
) => {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) {
    return false;
  }
  return leftKeys.every(key => left[key] === right[key]);
};

const normalizeTitle = (title?: string) => (title || '').trim().toLowerCase();

const getEpisodeNumber = (title?: string) => {
  if (!title) {
    return undefined;
  }

  const match = title.match(/\d+/);
  if (!match) {
    return undefined;
  }

  const parsed = Number.parseInt(match[0], 10);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const normalizeNumericValue = (value: unknown): number | undefined => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
};

const parseEpisodeRange = (episodesLink?: string) => {
  if (!episodesLink) {
    return null;
  }

  const parts = episodesLink.split('|');
  if (parts.length !== 3) {
    return null;
  }

  const start = Number.parseInt(parts[1], 10);
  const end = Number.parseInt(parts[2], 10);

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start <= 0 ||
    end < start
  ) {
    return null;
  }

  return {start, end};
};

const findSeasonForEpisodeNumber = (linkList: Link[], episodeNumber: number) =>
  linkList.find(item => {
    const range = parseEpisodeRange(item.episodesLink);
    if (!range) {
      return false;
    }
    return episodeNumber >= range.start && episodeNumber <= range.end;
  });

const resolveSeasonNumber = (item?: Link): number | undefined => {
  if (!item) {
    return undefined;
  }
  const parsedSeasonNumber = normalizeNumericValue(
    item.seasonNumber ?? item.titleParams?.number,
  );
  if (parsedSeasonNumber == null || parsedSeasonNumber < 0) {
    return undefined;
  }
  if (item.titleKey === 'Season {{number}}') {
    return parsedSeasonNumber;
  }
  return undefined;
};

const findContinueTargetSeason = (
  groups: Link[],
  target?: ContinueWatchingTarget,
): Link | undefined => {
  if (!target) {return undefined;}
  return (target.seasonEpisodesLink
    ? groups.find(group => group.episodesLink === target.seasonEpisodesLink)
    : undefined) ||
    (target.seasonNumber != null
      ? groups.find(group =>
          normalizeNumericValue(group.seasonNumber) === target.seasonNumber ||
          resolveSeasonNumber(group) === target.seasonNumber,
        )
      : undefined);
};

const resolveSeasonValue = (item?: Link): string | null => {
  if (!item) {
    return null;
  }

  const episodesLink = String(item.episodesLink || '').trim();
  if (episodesLink) {
    return `episodes:${episodesLink}`;
  }

  const seasonNumber = resolveSeasonNumber(item);
  if (seasonNumber != null) {
    return `season:${seasonNumber}`;
  }

  if (Array.isArray(item.directLinks) && item.directLinks.length > 0) {
    const firstDirectLink = String(item.directLinks[0]?.link || '').trim();
    if (firstDirectLink) {
      return `direct:${firstDirectLink}`;
    }
  }

  const normalizedTitleKey = String(item.titleKey || '').trim();
  const normalizedTitle = String(item.title || '').trim();
  if (normalizedTitleKey || normalizedTitle) {
    return `title:${normalizedTitleKey}:${normalizedTitle}`;
  }

  return null;
};

const parseIsoDateAsUtc = (value: string): Date | null => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return null;
  }

  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);

  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day)
  ) {
    return null;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return Number.isFinite(utcDate.getTime()) ? utcDate : null;
};

const SeasonList: React.FC<SeasonListProps> = ({
  episodesVisible,
  LinkList,
  poster,
  type,
  metaTitle,
  providerValue,
  contentInfo,
  excludedQualities = [],
  checkContent,
  aniSkipMalId,
  contentIds,
  refreshing: _refreshing,
  refreshVersion = 0,
  movieBackground,
  playbackActionRef,
  tabletColumns = 1,
  onPlaybackActionChange,
  routeParams,
}) => {
  const {primary} = useThemeStore(state => state);
  const {t, i18n} = useTranslation();
  const isFocused = useIsFocused();
  const [isAppActive, setIsAppActive] = useState(
    AppState.currentState === 'active',
  );
  const [showFillerLabels, setShowFillerLabels] = useState(
    settingsStorage.showFillerEpisodes(),
  );
  const [fillerEpisodes, setFillerEpisodes] = useState<Set<number>>(new Set());
  const insets = useSafeAreaInsets();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  useFocusEffect(
    useCallback(() => {
      setShowFillerLabels(settingsStorage.showFillerEpisodes());
    }, []),
  );

  useEffect(() => {
    let cancelled = false;
    if (!showFillerLabels || (!aniSkipMalId && !/anime|ova/i.test(type))) {
      setFillerEpisodes(new Set());
      return () => {
        cancelled = true;
      };
    }
    getFillerEpisodes({
      title: metaTitle,
      malId: contentIds?.malId ?? aniSkipMalId,
      anilistId: contentIds?.anilistId,
      imdbId: contentIds?.imdbId,
      tmdbId: contentIds?.tmdbId,
    }).then(episodes => {
      if (!cancelled) {
        setFillerEpisodes(episodes);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    aniSkipMalId,
    contentIds?.anilistId,
    contentIds?.imdbId,
    contentIds?.malId,
    contentIds?.tmdbId,
    metaTitle,
    showFillerLabels,
    type,
  ]);
  const {addItem, recordManualEpisode, updatePlaybackInfo, refreshHistory, classifyHistoryItem} =
    useWatchHistoryStore(useShallow(state => ({
      addItem: state.addItem,
      recordManualEpisode: state.recordManualEpisode,
      updatePlaybackInfo: state.updatePlaybackInfo,
      refreshHistory: state.refreshHistory,
      classifyHistoryItem: state.classifyHistoryItem,
    })));
  useEffect(() => {
    classifyHistoryItem(routeParams.link, type !== 'movie');
  }, [classifyHistoryItem, routeParams.link, type]);
  const {fetchStreams} = useStreamData();
  const resolveTitle = useCallback(
    (item?: {
      title?: string;
      titleKey?: string;
      titleParams?: Record<string, string | number>;
    }) => (item?.titleKey ? t(item.titleKey, item.titleParams) : item?.title),
    [t],
  );
  const getEpisodeLabel = useCallback(
    ({
      episodeTitle,
      episodeNumber,
      seasonNumber,
    }: {
      episodeTitle?: string;
      episodeNumber?: number;
      seasonNumber?: number;
    }) => {
      const parsedEpisodeNumber =
        normalizeNumericValue(episodeNumber) ?? getEpisodeNumber(episodeTitle);
      if (!parsedEpisodeNumber) {
        return undefined;
      }
      const parsedSeasonNumber = normalizeNumericValue(seasonNumber);
      if (parsedSeasonNumber != null && parsedSeasonNumber >= 0) {
        return t('S{{season}}-Ep. {{episode}}', {
          season: parsedSeasonNumber,
          episode: parsedEpisodeNumber,
        });
      }
      return t('Ep. {{number}}', {number: parsedEpisodeNumber});
    },
    [t],
  );
  const findCachedEpisodeByLink = useCallback(
    (
      episodesLink?: string,
      episodeLink?: string,
    ): PlayableItem | undefined => {
      if (!episodesLink || !episodeLink) {
        return undefined;
      }

      const cached = cacheStorage.getString(
        buildProviderCacheKey('episodes', providerValue, episodesLink),
      );
      if (!cached) {
        return undefined;
      }

      try {
        const parsed = JSON.parse(cached);
        if (!Array.isArray(parsed)) {
          return undefined;
        }

        const matched = parsed.find(item => item?.link === episodeLink);
        if (!matched || !matched.link) {
          return undefined;
        }

        return {
          title: matched.title,
          link: matched.link,
          episodeNumber: normalizeNumericValue(matched.episodeNumber),
          seasonNumber: normalizeNumericValue(matched.seasonNumber),
        };
      } catch (error) {
        console.warn('Failed to parse cached episodes for resume label:', error);
        return undefined;
      }
    },
    [providerValue],
  );

  // Early return if no LinkList provided
  if (!LinkList || LinkList.length === 0) {
    return (
      <View className="p-4">
        <Text className="text-white text-center">
          {t('No Streams Available')}
        </Text>
      </View>
    );
  }

  // Memoized initial active season
  const [activeSeason, setActiveSeason] = useState<Link>(() => {
    if (!LinkList || LinkList.length === 0) {
      return {} as Link;
    }

    const target = routeParams.continueWatchingTarget;
    const targetSeason = findContinueTargetSeason(LinkList, target);
    if (targetSeason) {
      return targetSeason;
    }

    const cached = cacheStorage.getString(
      `ActiveSeason${metaTitle + providerValue}`,
    );

    if (cached) {
      try {
        const parsedSeason = JSON.parse(cached);
        const parsedEpisodesLink = String(parsedSeason?.episodesLink || '').trim();
        const parsedSeasonNumber = normalizeNumericValue(
          parsedSeason?.seasonNumber ?? parsedSeason?.titleParams?.number,
        );
        const parsedTitle = String(parsedSeason?.title || '').trim();
        const seasonExists = LinkList.find(link => {
          const linkEpisodesLink = String(link.episodesLink || '').trim();
          if (parsedEpisodesLink && linkEpisodesLink) {
            return parsedEpisodesLink === linkEpisodesLink;
          }

          const linkSeasonNumber = resolveSeasonNumber(link);
          if (parsedSeasonNumber != null && linkSeasonNumber != null) {
            return parsedSeasonNumber === linkSeasonNumber;
          }

          return parsedTitle.length > 0 && link.title === parsedTitle;
        });
        if (seasonExists) {
          return seasonExists;
        }
      } catch (error) {
        console.warn('Failed to parse cached season:', error);
      }
    }

    return LinkList[0];
  });
  const targetSeasonAppliedRef = useRef(false);
  useEffect(() => {
    const target = routeParams.continueWatchingTarget;
    if (!target || targetSeasonAppliedRef.current) {
      return;
    }
    const targetSeason = findContinueTargetSeason(LinkList, target);
    if (targetSeason) {
      targetSeasonAppliedRef.current = true;
      setActiveSeason(targetSeason);
    }
  }, [LinkList, routeParams.continueWatchingTarget]);
  const linkListWithDisplayTitle = useMemo<LinkWithDisplayTitle[]>(
    () =>
      LinkList.map((item, index) => ({
        ...item,
        displayTitle: resolveTitle(item) || item.title,
        seasonValue: resolveSeasonValue(item) || `index:${index}`,
      })),
    [LinkList, resolveTitle],
  );
  const activeSeasonValue = useMemo<LinkWithDisplayTitle | undefined>(() => {
    if (!activeSeason) {
      return linkListWithDisplayTitle[0];
    }
    const activeSeasonValueKey = resolveSeasonValue(activeSeason);
    if (activeSeasonValueKey) {
      const byValue = linkListWithDisplayTitle.find(
        item => item.seasonValue === activeSeasonValueKey,
      );
      if (byValue) {
        return byValue;
      }
    }
    const match = linkListWithDisplayTitle.find(item =>
      activeSeason.episodesLink
        ? item.episodesLink === activeSeason.episodesLink
        : item.directLinks === activeSeason.directLinks &&
          item.title === activeSeason.title,
    );
    if (match) {
      return match;
    }

    return undefined;
  }, [activeSeason, linkListWithDisplayTitle, resolveTitle]);
  const isSameSeason = useCallback(
    (current: Link, candidate: Link) => {
      if (current.episodesLink && candidate.episodesLink) {
        return current.episodesLink === candidate.episodesLink;
      }
      if (current.directLinks && candidate.directLinks) {
        return current.directLinks === candidate.directLinks;
      }
      return current.title === candidate.title;
    },
    [],
  );
  const activeSeasonIndex = useMemo(() => {
    if (!LinkList || LinkList.length === 0) {
      return -1;
    }
    const current = activeSeasonValue || activeSeason;
    return LinkList.findIndex(item => isSameSeason(current, item));
  }, [LinkList, activeSeasonValue, activeSeason, isSameSeason]);
  const activeSeasonNumber = useMemo(
    () => resolveSeasonNumber(activeSeasonValue || activeSeason),
    [activeSeasonValue, activeSeason],
  );
  const shouldFetchEpisodes = useMemo(
    () =>
      Boolean(
        activeSeason?.episodesLink &&
          activeSeason?.availabilityStatus !== 'upcoming',
      ),
    [activeSeason?.episodesLink, activeSeason?.availabilityStatus],
  );
  const formatAvailabilityDate = useCallback(
    (
      availabilityDate?: string,
      availabilityPrecision?: Link['availabilityPrecision'],
    ) => {
      if (!availabilityDate) {
        return undefined;
      }

      if (availabilityPrecision === 'year') {
        const yearMatch = availabilityDate.match(/\d{4}/);
        return yearMatch?.[0] || availabilityDate;
      }

      if (availabilityPrecision === 'day') {
        const parsedDate = parseIsoDateAsUtc(availabilityDate);
        if (!parsedDate) {
          return availabilityDate;
        }
        return new Intl.DateTimeFormat(
          i18n.language?.toLowerCase().startsWith('it') ? 'it-IT' : 'en-US',
          {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
          },
        ).format(parsedDate);
      }

      return availabilityDate;
    },
    [i18n.language],
  );
  const upcomingMessage = useMemo(() => {
    if (activeSeasonValue?.availabilityStatus !== 'upcoming') {
      return undefined;
    }

    const formattedDate = formatAvailabilityDate(
      activeSeasonValue.availabilityDate,
      activeSeasonValue.availabilityPrecision,
    );

    if (!formattedDate) {
      return t('Content coming soon');
    }

    if (activeSeasonValue.availabilityPrecision === 'year') {
      return t('Coming in {{year}}', {year: formattedDate});
    }

    return t('Available on {{date}}', {date: formattedDate});
  }, [activeSeasonValue, formatAvailabilityDate, t]);
  const noContentMessage = useMemo(() => {
    if (activeSeasonValue?.availabilityStatus === 'upcoming') {
      return t('Upcoming');
    }
    return t('No stream found');
  }, [activeSeasonValue?.availabilityStatus, t]);
  // React Query for episodes
  const {
    data: episodeList = EMPTY_EPISODES,
    isLoading: episodeLoading,
    isFetching: episodeFetching,
    error: episodeError,
    refetch: refetchEpisodes,
  } = useEpisodes(
    activeSeason?.episodesLink,
    providerValue,
    shouldFetchEpisodes,
    contentInfo,
  );

  useEffect(() => {
    if (!isPerfTraceEnabled || !isFocused) {return;}
    perfTrace('active_season_committed', {
      provider: providerValue, loading: episodeLoading, fetching: episodeFetching,
      count: episodeList.length, directCount: activeSeason?.directLinks?.length ?? 0,
    });
  }, [activeSeasonIndex, activeSeason?.directLinks?.length, episodeFetching, episodeList.length,
    episodeLoading, isFocused, providerValue]);

  const updateLocalCatalog = useCallback((publishHistory = true) => {
    if (updateSeriesCatalogFromCache({
      contentLink: routeParams.link,
      providerValue,
      groups: LinkList,
      activeSeasonLink: activeSeason?.episodesLink,
      activeEpisodes: episodeList,
    }) && publishHistory) {
      refreshHistory();
    }
  }, [LinkList, activeSeason?.episodesLink, episodeList, providerValue, refreshHistory, routeParams.link]);

  const [seasonPrefetchQueue] = useState(createSeasonPrefetchQueue);
  useEffect(() => {
    if (!isFocused || !isAppActive || type === 'movie' || !routeParams.link || !providerValue ||
      (shouldFetchEpisodes && (episodeLoading || episodeFetching ||
        (episodeError && !episodeList.length && !activeSeason?.directLinks?.length)))) {
      return;
    }
    try {
      updateLocalCatalog();
      const prefetchLinks = getSeasonPrefetchLinks(
        LinkList, activeSeasonIndex, contentInfo?.seasonLoading,
      );
      if (prefetchLinks.length) {
        seasonPrefetchQueue.replace({
          links: prefetchLinks,
          load: async episodesLink => {
            const finish = startPerfSpan('episodes.prefetch', {provider: providerValue});
            try {
              await loadSeasonEpisodes(episodesLink, providerValue, contentInfo);
              finish();
            } catch (error) {
              finish('error');
              throw error;
            }
          },
          onComplete: updateLocalCatalog,
        });
      }
    } catch (error) {
      console.warn('Failed to update local series catalog:', error);
    }
    return seasonPrefetchQueue.clear;
  }, [LinkList, activeSeason?.directLinks?.length, activeSeasonIndex, contentInfo, episodeError, episodeList.length, episodeLoading, episodeFetching, isAppActive, isFocused, providerValue, routeParams.link, seasonPrefetchQueue, shouldFetchEpisodes, type, updateLocalCatalog]);

  useEffect(() => {
    if (!refreshVersion || !activeSeason?.episodesLink || !shouldFetchEpisodes) {
      return;
    }

    refetchEpisodes().catch(refreshError => {
      console.warn('Failed to refresh episodes:', refreshError);
    });
  }, [
    activeSeason?.episodesLink,
    refetchEpisodes,
    refreshVersion,
    shouldFetchEpisodes,
  ]);

  // UI state
  const [vlcLoading, setVlcLoading] = useState<boolean>(false);
  const [markingThrough, setMarkingThrough] = useState(false);
  const markingThroughRef = useRef(false);
  const seasonPickerOpenRef = useRef(false);
  const inventoryPrefetchRef = useRef<AbortController | undefined>(undefined);
  const handleSeasonPickerInteraction = useCallback((open: boolean) => {
    seasonPickerOpenRef.current = open;
    if (open) {inventoryPrefetchRef.current?.abort();}
    seasonPrefetchQueue.setPaused(open || markingThroughRef.current);
  }, [seasonPrefetchQueue]);
  const [stickyMenu, setStickyMenu] = useState<StickyMenuState>({
    active: false,
  });
  const inventoryPrefetchKey = useRef<string | undefined>(undefined);
  const inventoryTargetSeason = activeSeason?.seasonNumber;
  const inventoryVisibleEpisodes = shouldFetchEpisodes
    ? episodeList.length : activeSeason?.directLinks?.length ?? 0;
  useEffect(() => {
    if (!episodesVisible || !isFocused || !isAppActive || type === 'movie' ||
        !providerValue || !routeParams.link || inventoryTargetSeason == null ||
        inventoryTargetSeason < 5 || !inventoryVisibleEpisodes || episodeLoading || episodeFetching) {
      return;
    }
    const key = JSON.stringify([providerValue, routeParams.link, inventoryTargetSeason]);
    if (inventoryPrefetchKey.current === key) {return;}
    const controller = new AbortController();
    // Let the foreground season settle. Changing seasons cancels this timer.
    const timer = setTimeout(() => {
      if (seasonPickerOpenRef.current || markingThroughRef.current) {return;}
      inventoryPrefetchKey.current = key;
      inventoryPrefetchRef.current = controller;
      prefetchMarkThroughInventory({
        contentLink: routeParams.link,
        providerValue,
        groups: LinkList,
        activeSeasonLink: activeSeason?.episodesLink,
        activeSeasonNumber: inventoryTargetSeason,
        signal: controller.signal,
      }).catch(() => undefined).finally(() => {
        if (inventoryPrefetchRef.current === controller) {inventoryPrefetchRef.current = undefined;}
      });
    }, 800);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [LinkList, activeSeason?.episodesLink, episodeFetching, episodeLoading, episodesVisible, inventoryTargetSeason, inventoryVisibleEpisodes, isAppActive, isFocused, providerValue, routeParams.link, type]);
  const vlcRotation = useSharedValue(0);

  useEffect(() => {
    if (vlcLoading) {
      vlcRotation.value = 0;
      vlcRotation.value = withRepeat(
        withTiming(360, {duration: 800}),
        -1,
        false,
      );
    } else {
      cancelAnimation(vlcRotation);
      vlcRotation.value = 0;
    }
  }, [vlcLoading, vlcRotation]);

  const vlcLoadingAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{rotate: `${vlcRotation.value}deg`}],
  }));

  // Search and sorting state - memoized initial values
  const [searchText, setSearchText] = useState<string>('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>(() =>
    mainStorage.getString('episodeSortOrder') === 'desc' ? 'desc' : 'asc',
  );

  // External player state
  const [showServerModal, setShowServerModal] = useState<boolean>(false);
  const [externalPlayerStreams, setExternalPlayerStreams] = useState<any[]>([]);
  const [externalPlayerContext, setExternalPlayerContext] =
    useState<ExternalPlayerContext | null>(null);
  const [castProvider, setCastProvider] = useState<'native' | 'wvc' | 'vega'>(
    settingsStorage.getCastProvider(),
  );
  const [vegaTracking, setVegaTracking] = useState<VegaCastTracking | null>(
    null,
  );
  const lastVegaProgressUpdatedRef = React.useRef(0);
  const lastVegaProgressWriteRef = React.useRef(0);
  const [pendingNativeCastStream, setPendingNativeCastStream] = useState<any>(
    null,
  );
  const [isStartingNativeCast, setIsStartingNativeCast] = useState(false);
  const nativeCastPlaybackCleanupRef = useRef<(() => void) | null>(null);
  const [isLoadingStreams, setIsLoadingStreams] = useState<boolean>(false);
  const [resumeProgress, setResumeProgress] = useState<ResumeProgress | null>(
    null,
  );
  const [manualProgressChanged, setManualProgressChanged] = useState(false);
  const [episodeProgressMap, setEpisodeProgressMap] = useState<
    Record<string, number>
  >({});
  const [pendingPlay, setPendingPlay] = useState<PendingPlay | null>(null);
  const remoteMediaClient = useRemoteMediaClient();
  const castState = useCastState();

  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextState => {
      setIsAppActive(nextState === 'active');
    });
    return () => {
      subscription.remove();
    };
  }, []);

  const normalizedEpisodes = useMemo(() => {
    if (!episodeList || !Array.isArray(episodeList)) {
      return [];
    }

    return episodeList.filter(
      episode => episode && episode.title && episode.link,
    );
  }, [episodeList]);

  const normalizedDirectLinks = useMemo(() => {
    // If episodes are available from episodesLink, prefer that source and hide directLinks.
    if (normalizedEpisodes.length > 0) {
      return [];
    }

    if (
      !activeSeason?.directLinks ||
      !Array.isArray(activeSeason.directLinks)
    ) {
      return [];
    }

    return activeSeason.directLinks.filter(
      link => link && link.title && link.link,
    );
  }, [activeSeason?.directLinks, normalizedEpisodes.length]);
  const historyItem = useWatchHistoryStore(useShallow(state => {
    const item = state.history.find(entry => sameWatchContent(entry.link, routeParams.link));
    if (!item) {return undefined;}
    const {
      id, title, isSeries, progress, duration, currentTime, episodeNumber,
      seasonNumber, manualEpisodeLink, manualSeasonEpisodesLink, manualMarkedAt,
    } = item;
    return {
      id, title, link: routeParams.link, isSeries, progress, duration, currentTime,
      episodeNumber, seasonNumber, manualEpisodeLink, manualSeasonEpisodesLink, manualMarkedAt,
    };
  }));
  const catalogRevision = useWatchHistoryStore(() =>
    getSeriesCatalogRevision(routeParams.link));
  const manualMarkIsLatest = historyItem?.isSeries && isLatestManualEpisodeMark(historyItem);
  const latestEpisodeLink = manualMarkIsLatest ? historyItem?.manualEpisodeLink : resumeProgress?.episodeLink;
  const completedResumeLink = historyItem?.isSeries && latestEpisodeLink &&
    (manualMarkIsLatest || getEpisodeProgressPercent(routeParams.link, latestEpisodeLink) >= WATCH_COMPLETION_PERCENT) &&
    !getSeriesCatalog(routeParams.link)?.complete ? latestEpisodeLink : undefined;
  const playbackSelection = useMemo(
    () => {
      if (completedResumeLink) {
        return {
          target: getUnwatchedEpisodeInGroup(routeParams.link, activeSeason,
            episodeList.length ? episodeList : normalizedDirectLinks, completedResumeLink),
          playFromBeginning: false,
          resetPlayback: true,
        };
      }
      return getInfoPlaybackSelection(historyItem, routeParams.continueWatchingTarget, manualProgressChanged);
    },
    [
      activeSeason,
      historyItem,
      catalogRevision,
      routeParams.continueWatchingTarget,
      routeParams.link,
      completedResumeLink,
      manualProgressChanged,
      episodeProgressMap,
      episodeList,
      normalizedDirectLinks,
      LinkList,
      refreshVersion,
    ],
  );
  const canResumePlayback = !!resumeProgress?.currentTime &&
    !playbackSelection.resetPlayback &&
    (!playbackSelection.target || (
      sameWatchEpisode(routeParams.link,
        resumeProgress.episodeLink || '', playbackSelection.target.link) &&
      getEpisodeProgressPercent(routeParams.link, playbackSelection.target.link) <
        WATCH_COMPLETION_PERCENT
    ));
  const resumeEpisodeLabel = useMemo(() => {
    if (playbackSelection.playFromBeginning) {
      return undefined;
    }
    const continueTarget = playbackSelection.target;
    if (continueTarget) {
      return getEpisodeLabel({
        episodeTitle: continueTarget.title,
        episodeNumber: continueTarget.episodeNumber,
        seasonNumber: continueTarget.seasonNumber,
      });
    }
    if (playbackSelection.resetPlayback || !resumeProgress) {
      return undefined;
    }

    let episodeTitle = resumeProgress.episodeTitle;
    let episodeNumber = normalizeNumericValue(resumeProgress.episodeNumber);
    let seasonNumber = normalizeNumericValue(resumeProgress.seasonNumber);

    if (!episodeTitle || !episodeNumber) {
      const episodeLink = resumeProgress.episodeLink;
      let matched: PlayableItem | undefined;

      if (episodeLink) {
        matched =
          normalizedEpisodes.find(item => sameWatchEpisode(routeParams.link, item.link, episodeLink)) ||
          normalizedDirectLinks.find(item => sameWatchEpisode(routeParams.link, item.link, episodeLink)) ||
          LinkList.flatMap(item =>
            Array.isArray(item.directLinks) ? item.directLinks : [],
          ).find(item => sameWatchEpisode(routeParams.link, item.link, episodeLink)) ||
          findCachedEpisodeByLink(resumeProgress.seasonEpisodesLink, episodeLink);
      }

      if (matched) {
        episodeTitle = episodeTitle || matched.title;
        episodeNumber =
          episodeNumber ??
          normalizeNumericValue(matched.episodeNumber) ??
          getEpisodeNumber(matched.title);
        seasonNumber = seasonNumber ?? normalizeNumericValue(matched.seasonNumber);
      }
    }

    return getEpisodeLabel({
      episodeTitle,
      episodeNumber,
      seasonNumber,
    });
  }, [
    LinkList,
    findCachedEpisodeByLink,
    getEpisodeLabel,
    normalizedDirectLinks,
    normalizedEpisodes,
    resumeProgress,
    playbackSelection,
  ]);

  // Memoized filtering and sorting logic for episodes
  const filteredAndSortedEpisodes = useMemo(() => {
    let episodes = normalizedEpisodes;

    // Apply search filter
    if (searchText.trim()) {
      const query = searchText.trim().toLowerCase();
      episodes = episodes.filter(episode => {
        const sourceStart = normalizeNumericValue(
          episode?.sourceEpisodeNumber,
        );
        const sourceEnd = normalizeNumericValue(
          episode?.sourceEpisodeEndNumber,
        );
        const episodeNumber = normalizeNumericValue(episode?.episodeNumber);
        const searchable = [
          episode?.title,
          sourceStart,
          sourceEnd,
          sourceStart != null && sourceEnd != null
            ? `${sourceStart}-${sourceEnd}`
            : undefined,
          episodeNumber,
        ]
          .filter(value => value != null)
          .join(' ')
          .toLowerCase();
        return searchable.includes(query);
      });
    }

    // Apply sorting
    if (sortOrder === 'desc') {
      episodes = [...episodes].reverse();
    }

    return episodes;
  }, [normalizedEpisodes, searchText, sortOrder]);

  // Memoized direct links processing
  const filteredAndSortedDirectLinks = useMemo(() => {
    let links = normalizedDirectLinks;

    // Apply search filter
    if (searchText.trim()) {
      const query = searchText.trim().toLowerCase();
      links = links.filter(link => {
        const searchable = [
          link?.title,
          link?.sourceEpisodeNumber,
          link?.sourceEpisodeEndNumber,
          link?.episodeNumber,
        ]
          .filter(value => value != null)
          .join(' ')
          .toLowerCase();
        return searchable.includes(query);
      });
    }

    // Apply sorting
    if (sortOrder === 'desc') {
      links = [...links].reverse();
    }

    return links;
  }, [normalizedDirectLinks, searchText, sortOrder]);

  const sortedEpisodes = useMemo(() => {
    if (sortOrder === 'desc') {
      return [...normalizedEpisodes].reverse();
    }
    return normalizedEpisodes;
  }, [normalizedEpisodes, sortOrder]);

  const sortedDirectLinks = useMemo(() => {
    if (sortOrder === 'desc') {
      return [...normalizedDirectLinks].reverse();
    }
    return normalizedDirectLinks;
  }, [normalizedDirectLinks, sortOrder]);

  // Memoized toggle sort order
  const toggleSortOrder = useCallback(() => {
    const newOrder = sortOrder === 'asc' ? 'desc' : 'asc';
    setSortOrder(newOrder);
    mainStorage.setString('episodeSortOrder', newOrder);
  }, [sortOrder]);

  // Memoized season change handler
  const handleSeasonChange = useCallback(
    (item: Link) => {
      if (!isSameSeason(activeSeason, item)) {seasonPrefetchQueue.clear();}
      setActiveSeason(item);
      measurePerfSync('season.remember_selection', {provider: providerValue}, () => {
        cacheStorage.setString(`ActiveSeason${metaTitle + providerValue}`, JSON.stringify(item));
      });
    },
    [activeSeason, isSameSeason, metaTitle, providerValue, seasonPrefetchQueue],
  );

  const refreshProgressData = useCallback(() => {
    const storedProgress = getWatchProgressString(routeParams.link);
    let nextResume: ResumeProgress | null = null;
    const hasHistory = watchHistoryStorage
      .getWatchHistory()
      .some(item => sameWatchContent(item.link, routeParams.link));

    if (!hasHistory) {
      setResumeProgress(prev =>
        areResumeProgressEqual(prev, null) ? prev : null,
      );
    }

    if (!hasHistory || !storedProgress) {
      nextResume = null;
    } else {
      try {
        const parsed = JSON.parse(storedProgress);
        if (parsed?.currentTime > 0) {
          nextResume = {
            currentTime: parsed.currentTime,
            duration: parsed.duration,
            episodeTitle: parsed.episodeTitle,
            episodeNumber: normalizeNumericValue(parsed.episodeNumber),
            episodeLink: parsed.episodeLink,
            seasonTitle: parsed.seasonTitle || undefined,
            seasonNumber: normalizeNumericValue(parsed.seasonNumber),
            seasonEpisodesLink: parsed.seasonEpisodesLink || undefined,
          };
        } else {
          nextResume = null;
        }
      } catch (error) {
        console.error('Error parsing resume progress:', error);
        nextResume = null;
      }
    }

    setResumeProgress(prev =>
      areResumeProgressEqual(prev, nextResume) ? prev : nextResume,
    );

    const progressMap: Record<string, number> = {};
    const allEpisodes = Array.isArray(episodeList) ? episodeList : [];
    const allDirectLinks = Array.isArray(activeSeason?.directLinks)
      ? activeSeason?.directLinks
      : [];

    const displayedEpisodes = [...allEpisodes, ...allDirectLinks];
    const snapshot = measurePerfSync('season.progress_snapshot', {provider: providerValue}, () => getEpisodeProgressSnapshot(
      routeParams.link, displayedEpisodes.map(item => item?.link).filter(Boolean),
    ));
    displayedEpisodes.forEach(item => {
      if (!item?.link) {
        return;
      }

      const percentage = snapshot.get(item.link) || 0;
      if (percentage > 0) {
        progressMap[item.link] = percentage;
      }
    });

    setEpisodeProgressMap(prev =>
      areProgressMapsEqual(prev, progressMap) ? prev : progressMap,
    );
  }, [routeParams.link, episodeList, activeSeason?.directLinks, providerValue]);

  const refreshVisibleProgress = useRef(refreshProgressData);
  useLayoutEffect(() => {
    refreshVisibleProgress.current = refreshProgressData;
  }, [refreshProgressData]);

  useFocusEffect(refreshProgressData);

  useFocusEffect(
    useCallback(() => {
      const providerFromSettings = settingsStorage.getCastProvider();
      setCastProvider(providerFromSettings);
      if (providerFromSettings === 'vega') {
        const persistedTracking = getActiveVegaCastTracking(
          String(routeParams.link || '').trim(),
        );
        if (persistedTracking) {
          setVegaTracking(persistedTracking);
        }
      }
      return () => {};
    }, [routeParams.link]),
  );

  // Memoized external player handler
  const handleExternalPlayer = useCallback(
    async (
      link: string,
      streamType: string,
      context?: ExternalPlayerContext,
    ) => {
      setVlcLoading(true);
      setIsLoadingStreams(true);
      setExternalPlayerContext(
        context || {
          currentEpisodeLink: link,
          episodeList: [],
        },
      );

      try {
        const streams = await fetchStreams(link, streamType, providerValue);

        if (!streams || streams.length === 0) {
          ToastAndroid.show(t('No stream available'), ToastAndroid.SHORT);
          return;
        }

        console.log('Available Streams Count:', streams.length);
        setExternalPlayerStreams([...streams]);
        setIsLoadingStreams(false);
        setVlcLoading(false);
        setShowServerModal(true);

        ToastAndroid.show(
          t('Found {{count}} servers', {count: streams.length}),
          ToastAndroid.SHORT,
        );
      } catch (error) {
        console.error('Error fetching streams:', error);
        const errorMessage =
          error instanceof Error && error.message
            ? error.message
            : t('Failed to load streams');
        ToastAndroid.show(errorMessage, ToastAndroid.SHORT);
      } finally {
        setVlcLoading(false);
        setIsLoadingStreams(false);
      }
    },
    [fetchStreams, providerValue, t],
  );

  // Memoized external player opener
  const launchExternalPlayer = useCallback(async (streamUrl: string) => {
    setShowServerModal(false);
    setVlcLoading(true);

    try {
      await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
        data: streamUrl,
        type: 'video/*',
      });
    } catch (error) {
      console.error('Error opening external player:', error);
      ToastAndroid.show(
        t('Failed to open external player'),
        ToastAndroid.SHORT,
      );
    } finally {
      setVlcLoading(false);
    }
  }, [t]);

  const openWebVideoCaster = useCallback(
    async (stream: {
      link?: string;
      drm?: unknown;
      headers?: Record<string, string>;
      subtitles?: Array<{uri?: string; title?: string}>;
    }) => {
      if ('drm' in stream && stream.drm) {
        ToastAndroid.show(t(DRM_PLAYER_ONLY), ToastAndroid.SHORT);
        return;
      }
      const streamUrl = stream?.link;
      if (!streamUrl) {
        ToastAndroid.show(t('No stream available'), ToastAndroid.SHORT);
        return;
      }

      setShowServerModal(false);
      setVlcLoading(true);

      try {
        const result = await openInWebVideoCaster({
          videoUrl: streamUrl,
          headers:
            stream.headers && typeof stream.headers === 'object'
              ? stream.headers
              : undefined,
          subtitles: Array.isArray(stream.subtitles) ? stream.subtitles : [],
          title: metaTitle,
          subtitle: activeSeason?.title || '',
          poster: poster?.poster || poster?.background || '',
          secureUri: true,
        });

        if (result === 'store_opened') {
          ToastAndroid.show(
            t('Install Web Video Caster to cast'),
            ToastAndroid.SHORT,
          );
          return;
        }

        if (result === 'failed') {
          ToastAndroid.show(
            t('Failed to open Web Video Caster'),
            ToastAndroid.SHORT,
          );
          return;
        }

        ToastAndroid.show(
          t('Casting started in Web Video Caster'),
          ToastAndroid.SHORT,
        );
      } catch (error) {
        console.error('Error opening Web Video Caster:', error);
        ToastAndroid.show(
          t('Failed to open Web Video Caster'),
          ToastAndroid.SHORT,
        );
      } finally {
        setVlcLoading(false);
      }
    },
    [activeSeason?.title, metaTitle, poster?.background, poster?.poster, t],
  );

  const openExternalPlayer = useCallback(
    async (stream: any) => {
      if (stream?.drm) {
        ToastAndroid.show(t(DRM_PLAYER_ONLY), ToastAndroid.SHORT);
        return;
      }
      if (!stream?.link) {
        ToastAndroid.show(t('No stream available'), ToastAndroid.SHORT);
        return;
      }
      if (!hasStreamRequestHeaders(stream)) {
        await launchExternalPlayer(stream.link);
        return;
      }

      setShowServerModal(false);
      Alert.alert(
        t('Protected stream'),
        t(
          'This server requires request headers that generic external players may ignore.',
        ),
        [
          {text: t('Cancel'), style: 'cancel'},
          {
            text: t('Open anyway'),
            onPress: () => launchExternalPlayer(stream.link),
          },
          {
            text: t('Open Web Video Caster'),
            onPress: () => openWebVideoCaster(stream),
          },
        ],
      );
    },
    [launchExternalPlayer, openWebVideoCaster, t],
  );

  const openVegaCast = useCallback(
    async (stream: any) => {
      if (stream?.drm) {
        ToastAndroid.show(t(DRM_PLAYER_ONLY), ToastAndroid.SHORT);
        return;
      }
      if (!stream?.link) {
        ToastAndroid.show(t('No stream available'), ToastAndroid.SHORT);
        return;
      }

      try {
        const contextEpisodeList =
          externalPlayerContext?.episodeList && externalPlayerContext.episodeList.length > 0
            ? externalPlayerContext.episodeList
            : sortedEpisodes.length > 0
              ? sortedEpisodes
              : sortedDirectLinks;
        const fallbackEpisodeTitle =
          activeSeason?.title || t('Episode {{number}}', {number: 1});
        const fallbackEpisodeLink =
          externalPlayerContext?.currentEpisodeLink || stream.link;
        const normalizedEpisodeList =
          contextEpisodeList && contextEpisodeList.length > 0
            ? contextEpisodeList
            : [
                {
                  link: fallbackEpisodeLink,
                  title: fallbackEpisodeTitle,
                },
              ];

        const {receiverUrl, sessionCode, launchMode, expiresAt, tracking} =
          await prepareVegaCastLaunchData({
          currentEpisodeLink: fallbackEpisodeLink,
          episodeList: normalizedEpisodeList,
          selectedStream: stream,
          providerValue,
          contentType: type,
          context: {
            primaryTitle: metaTitle,
            secondaryTitle:
              externalPlayerContext?.seasonTitle || activeSeason?.title || '',
            seasonNumber:
              externalPlayerContext?.seasonNumber ?? activeSeasonNumber,
            infoUrl: routeParams.link,
            posterUrl: poster?.poster || poster?.background || '',
            ...(typeof aniSkipMalId === 'number' && aniSkipMalId > 0
              ? {aniSkipMalId}
              : {}),
          },
        });
        if (launchMode === 'pairing' && tracking) {
          lastVegaProgressUpdatedRef.current = 0;
          lastVegaProgressWriteRef.current = 0;
          setVegaTracking(tracking);
          saveActiveVegaCastTracking(tracking, routeParams.link);
        } else {
          setVegaTracking(null);
          clearActiveVegaCastTracking();
        }
        const expiryMinutes =
          typeof expiresAt === 'number'
            ? Math.max(1, Math.round((expiresAt - Date.now()) / 60000))
            : 10;

        Alert.alert(
          t('Vega Cast Ready'),
          launchMode === 'pairing'
            ? t(
                'Open Vega Cast Receiver on TV and enter code {{code}}. Code valid for about {{minutes}} minutes.',
                {code: sessionCode, minutes: expiryMinutes},
              )
            : t(
                'Open Vega Cast Receiver on TV, then use this link. Session code: {{code}}',
                {code: sessionCode},
              ),
          [
            {
              text: t('Cancel'),
              style: 'cancel',
            },
            {
              text: launchMode === 'pairing' ? t('Copy Code') : t('Copy Link'),
              onPress: () => {
                setClipboardString(
                  launchMode === 'pairing' ? sessionCode : receiverUrl,
                );
                ToastAndroid.show(
                  launchMode === 'pairing'
                    ? t('Vega Cast code copied')
                    : t('Vega Cast link copied'),
                  ToastAndroid.SHORT,
                );
              },
            },
            {
              text: t('Open Receiver'),
              onPress: async () => {
                const opened = await openVegaCastReceiverUrl(receiverUrl);
                if (!opened) {
                  ToastAndroid.show(
                    t('Failed to open Vega Cast receiver'),
                    ToastAndroid.SHORT,
                  );
                  return;
                }
                ToastAndroid.show(
                  t('Vega Cast receiver opened'),
                  ToastAndroid.SHORT,
                );
              },
            },
          ],
        );
      } catch (error) {
        console.error('Vega Cast session preparation failed from list:', error);
        const message =
          error instanceof Error && error.message === 'VEGA_CAST_SESSION_TOO_LARGE'
            ? t('Vega Cast session too large')
            : t('Failed to prepare Vega Cast');
        ToastAndroid.show(message, ToastAndroid.SHORT);
      }
    },
    [
      activeSeason?.title,
      activeSeasonNumber,
      aniSkipMalId,
      externalPlayerContext?.currentEpisodeLink,
      externalPlayerContext?.episodeList,
      externalPlayerContext?.seasonNumber,
      externalPlayerContext?.seasonTitle,
      metaTitle,
      poster?.background,
      poster?.poster,
      providerValue,
      routeParams.link,
      sortedDirectLinks,
      sortedEpisodes,
      t,
      type,
    ],
  );

  const askWvcFallback = useCallback((): Promise<boolean> => {
    return new Promise(resolve => {
      let isResolved = false;
      const safeResolve = (value: boolean) => {
        if (isResolved) {
          return;
        }
        isResolved = true;
        resolve(value);
      };

      Alert.alert(
        t('Native cast not ready'),
        t('Native cast could not start. Open Web Video Caster instead?'),
        [
          {
            text: t('Cancel'),
            style: 'cancel',
            onPress: () => safeResolve(false),
          },
          {
            text: t('Open Web Video Caster'),
            onPress: () => safeResolve(true),
          },
        ],
        {
          cancelable: true,
          onDismiss: () => safeResolve(false),
        },
      );
    });
  }, [t]);

  const startNativeCastForStream = useCallback(
    async (stream: any) => {
      if (stream?.drm) {
        ToastAndroid.show(t(DRM_PLAYER_ONLY), ToastAndroid.SHORT);
        return;
      }
      if (!remoteMediaClient || !stream?.link || isStartingNativeCast) {
        return false;
      }

      setIsStartingNativeCast(true);
      setVlcLoading(true);
      try {
        const contextEpisodeList =
          externalPlayerContext?.episodeList && externalPlayerContext.episodeList.length > 0
            ? externalPlayerContext.episodeList
            : (sortedEpisodes.length > 0 ? sortedEpisodes : sortedDirectLinks);
        const fallbackEpisodeTitle =
          activeSeason?.title || t('Episode {{number}}', {number: 1});
        const fallbackEpisodeLink =
          externalPlayerContext?.currentEpisodeLink || stream.link;
        const normalizedEpisodeList =
          contextEpisodeList && contextEpisodeList.length > 0
            ? contextEpisodeList
            : [
                {
                  link: fallbackEpisodeLink,
                  title: fallbackEpisodeTitle,
                },
              ];

        const {request, itemCount} = await prepareNativeCastQueue({
          currentEpisodeLink: fallbackEpisodeLink,
          episodeList: normalizedEpisodeList,
          selectedStream: stream,
          providerValue,
          contentType: type,
          context: {
            primaryTitle: metaTitle,
            secondaryTitle:
              externalPlayerContext?.seasonTitle || activeSeason?.title || '',
            seasonNumber:
              externalPlayerContext?.seasonNumber ?? activeSeasonNumber,
            infoUrl: routeParams.link,
            posterUrl: poster?.poster || poster?.background || '',
          },
        });

        nativeCastPlaybackCleanupRef.current?.();
        await remoteMediaClient.loadMedia(request);
        nativeCastPlaybackCleanupRef.current = observeNativeCastPlayback(
          remoteMediaClient,
          stream.link,
          () => {
            askWvcFallback().then(async fallback => {
              if (fallback) {
                await openWebVideoCaster(stream);
              }
            });
          },
        );
        setShowServerModal(false);
        setPendingNativeCastStream(null);
        ToastAndroid.show(
          t('Native cast started with {{count}} episodes', {count: itemCount}),
          ToastAndroid.SHORT,
        );
        try {
          await GoogleCast.showExpandedControls();
        } catch (error) {
          console.warn('Failed to open cast expanded controls:', error);
        }
        return true;
      } catch (error) {
        nativeCastPlaybackCleanupRef.current?.();
        nativeCastPlaybackCleanupRef.current = null;
        console.error('Native cast start failed from list:', error);
        ToastAndroid.show(t('Failed to start native cast'), ToastAndroid.SHORT);
        return false;
      } finally {
        setIsStartingNativeCast(false);
        setVlcLoading(false);
      }
    },
    [
      activeSeason?.title,
      activeSeasonNumber,
      askWvcFallback,
      externalPlayerContext?.currentEpisodeLink,
      externalPlayerContext?.episodeList,
      externalPlayerContext?.seasonNumber,
      externalPlayerContext?.seasonTitle,
      isStartingNativeCast,
      metaTitle,
      openWebVideoCaster,
      poster?.background,
      poster?.poster,
      providerValue,
      remoteMediaClient,
      routeParams.link,
      sortedDirectLinks,
      sortedEpisodes,
      t,
      type,
    ],
  );

  const openCastForStream = useCallback(
    async (stream: any) => {
      if (stream?.drm) {
        ToastAndroid.show(t(DRM_PLAYER_ONLY), ToastAndroid.SHORT);
        return;
      }
      if (castProvider === 'vega') {
        await openVegaCast(stream);
        return;
      }

      if (castProvider === 'wvc') {
        await openWebVideoCaster(stream);
        return;
      }

      if (!remoteMediaClient) {
        setPendingNativeCastStream(stream);
        try {
          const shown = await GoogleCast.showCastDialog();
          if (!shown) {
            setPendingNativeCastStream(null);
            const fallback = await askWvcFallback();
            if (fallback) {
              await openWebVideoCaster(stream);
            }
          }
        } catch (error) {
          console.error('Failed to open cast dialog from list:', error);
          setPendingNativeCastStream(null);
          const fallback = await askWvcFallback();
          if (fallback) {
            await openWebVideoCaster(stream);
          }
        }
        return;
      }

      const started = await startNativeCastForStream(stream);
      if (!started) {
        const fallback = await askWvcFallback();
        if (fallback) {
          await openWebVideoCaster(stream);
        }
      }
    },
    [
      askWvcFallback,
      castProvider,
      openVegaCast,
      openWebVideoCaster,
      remoteMediaClient,
      startNativeCastForStream,
      t,
    ],
  );

  const storeVegaProgress = useCallback(
    (progress: {
      episodeLink?: string;
      episodeTitle?: string;
      episodeNumber?: number;
      seasonNumber?: number;
      currentTime?: number;
      duration?: number;
    }) => {
      const episodeLink = String(progress.episodeLink || '').trim();
      const currentTime = Number(progress.currentTime);
      const duration = Number(progress.duration);

      if (!episodeLink || !Number.isFinite(currentTime) || !Number.isFinite(duration) || duration <= 0) {
        return;
      }
      if (Math.abs(currentTime - lastVegaProgressWriteRef.current) < 2) {
        return;
      }
      lastVegaProgressWriteRef.current = currentTime;

      const historyKey = routeParams.link || episodeLink;
      const episodeTitle = String(progress.episodeTitle || '');
      const episodeNumber =
        typeof progress.episodeNumber === 'number'
          ? progress.episodeNumber
          : undefined;
      const seasonNumber =
        typeof progress.seasonNumber === 'number'
          ? progress.seasonNumber
          : activeSeasonNumber;

      const hasHistoryEntry = watchHistoryStorage
        .getWatchHistory()
        .some(item => sameWatchContent(item.link, historyKey));
      if (!hasHistoryEntry) {
        addItem({
          id: historyKey,
          link: historyKey,
          title: metaTitle || '',
          poster: poster?.poster || poster?.background,
          provider: providerValue,
          isSeries: type !== 'movie',
          lastPlayed: Date.now(),
          currentTime,
          duration,
          playbackRate: 1,
          episodeTitle,
          episodeNumber,
          seasonNumber,
        });
      }

      updatePlaybackInfo(historyKey, {
        currentTime,
        duration,
        playbackRate: 1,
      });
      cacheStorage.setString(
        episodeLink,
        JSON.stringify({
          position: currentTime,
          duration,
        }),
      );
      recordEpisodePlaybackProgress(historyKey, episodeLink, currentTime, duration);

      const progressData = {
        currentTime,
        duration,
        percentage: (currentTime / duration) * 100,
        infoUrl: routeParams.link || '',
        title: metaTitle || '',
        episodeTitle,
        episodeNumber,
        episodeLink,
        seasonTitle: activeSeason?.title || '',
        seasonNumber,
        seasonEpisodesLink: activeSeason?.episodesLink || '',
        updatedAt: Date.now(),
      };
      const historyProgressKey = watchProgressKey(historyKey);
      mainStorage.setString(historyProgressKey, JSON.stringify(progressData));
      watchHistoryStorage.addProgressKey(historyProgressKey);
      if (episodeTitle) {
        const episodeKey = `${watchProgressKey(historyKey)}_${episodeTitle.replace(
          /\s+/g,
          '_',
        )}`;
        mainStorage.setString(episodeKey, JSON.stringify(progressData));
        watchHistoryStorage.addProgressKey(episodeKey);
      }
      watchHistoryStorage.addEpisodeKey(historyKey, episodeLink);
    },
    [
      addItem,
      activeSeason?.episodesLink,
      activeSeason?.title,
      activeSeasonNumber,
      metaTitle,
      poster?.background,
      poster?.poster,
      providerValue,
      routeParams.link,
      updatePlaybackInfo,
    ],
  );

  const syncVegaEpisodeLedgerProgress = useCallback(
    (episodes: VegaCastEpisodeProgressSnapshot[]) => {
      if (!Array.isArray(episodes) || episodes.length === 0) {
        return;
      }

      const historyKey = String(routeParams.link || '').trim();
      if (!historyKey) {
        return;
      }

      let latestEntry:
        | (VegaCastEpisodeProgressSnapshot & {currentTime: number; duration: number})
        | null = null;
      let latestUpdatedAt = 0;

      for (const entry of episodes) {
        const episodeLink = String(entry.episodeLink || '').trim();
        const duration = Number(entry.duration);
        if (!episodeLink || !Number.isFinite(duration) || duration <= 0) {
          continue;
        }

        const rawCurrentTime = Number(entry.currentTime);
        const normalizedCurrentTime = Number.isFinite(rawCurrentTime)
          ? Math.max(0, rawCurrentTime)
          : 0;
        const currentTime = entry.completed
          ? duration
          : Math.min(duration, normalizedCurrentTime);

        cacheStorage.setString(
          episodeLink,
          JSON.stringify({
            position: currentTime,
            duration,
          }),
        );
        recordEpisodePlaybackProgress(historyKey, episodeLink, currentTime, duration);
        watchHistoryStorage.addEpisodeKey(historyKey, episodeLink);

        const progressData = {
          currentTime,
          duration,
          percentage: (currentTime / duration) * 100,
          infoUrl: routeParams.link || '',
          title: metaTitle || '',
          episodeTitle: String(entry.episodeTitle || ''),
          episodeNumber:
            typeof entry.episodeNumber === 'number' ? entry.episodeNumber : undefined,
          episodeLink,
          seasonTitle: activeSeason?.title || '',
          seasonNumber:
            typeof entry.seasonNumber === 'number'
              ? entry.seasonNumber
              : activeSeasonNumber,
          seasonEpisodesLink: activeSeason?.episodesLink || '',
          updatedAt: Date.now(),
        };

        if (progressData.episodeTitle) {
          const episodeKey = `${watchProgressKey(historyKey)}_${progressData.episodeTitle.replace(
            /\s+/g,
            '_',
          )}`;
          mainStorage.setString(episodeKey, JSON.stringify(progressData));
          watchHistoryStorage.addProgressKey(episodeKey);
        }

        const updatedAt = Number(entry.updatedAt || 0);
        const comparableUpdatedAt =
          Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now();
        if (comparableUpdatedAt >= latestUpdatedAt) {
          latestUpdatedAt = comparableUpdatedAt;
          latestEntry = {
            ...entry,
            currentTime,
            duration,
          };
        }
      }

      if (!latestEntry) {
        return;
      }

      const hasHistoryEntry = watchHistoryStorage
        .getWatchHistory()
        .some(item => sameWatchContent(item.link, historyKey));
      if (!hasHistoryEntry) {
        addItem({
          id: historyKey,
          link: historyKey,
          title: metaTitle || '',
          poster: poster?.poster || poster?.background,
          provider: providerValue,
          isSeries: type !== 'movie',
          lastPlayed: Date.now(),
          currentTime: latestEntry.currentTime,
          duration: latestEntry.duration,
          playbackRate: 1,
          episodeTitle: String(latestEntry.episodeTitle || ''),
          episodeNumber:
            typeof latestEntry.episodeNumber === 'number'
              ? latestEntry.episodeNumber
              : undefined,
          seasonNumber:
            typeof latestEntry.seasonNumber === 'number'
              ? latestEntry.seasonNumber
              : activeSeasonNumber,
        });
      }

      updatePlaybackInfo(historyKey, {
        currentTime: latestEntry.currentTime,
        duration: latestEntry.duration,
        playbackRate: 1,
      });

      const historyProgressKey = watchProgressKey(historyKey);
      mainStorage.setString(
        historyProgressKey,
        JSON.stringify({
          currentTime: latestEntry.currentTime,
          duration: latestEntry.duration,
          percentage: (latestEntry.currentTime / latestEntry.duration) * 100,
          infoUrl: routeParams.link || '',
          title: metaTitle || '',
          episodeTitle: String(latestEntry.episodeTitle || ''),
          episodeNumber:
            typeof latestEntry.episodeNumber === 'number'
              ? latestEntry.episodeNumber
              : undefined,
          episodeLink: latestEntry.episodeLink,
          seasonTitle: activeSeason?.title || '',
          seasonNumber:
            typeof latestEntry.seasonNumber === 'number'
              ? latestEntry.seasonNumber
              : activeSeasonNumber,
          seasonEpisodesLink: activeSeason?.episodesLink || '',
          updatedAt: Date.now(),
        }),
      );
      watchHistoryStorage.addProgressKey(historyProgressKey);
    },
    [
      activeSeason?.episodesLink,
      activeSeason?.title,
      activeSeasonNumber,
      addItem,
      metaTitle,
      poster?.background,
      poster?.poster,
      providerValue,
      routeParams.link,
      updatePlaybackInfo,
    ],
  );

  useEffect(() => {
    if (castProvider !== 'vega') {
      setVegaTracking(null);
      clearActiveVegaCastTracking();
      return;
    }
    if (!isFocused || !isAppActive) {
      return;
    }

    const expectedInfoUrl = String(routeParams.link || '').trim();
    const resolvedTracking =
      vegaTracking || getActiveVegaCastTracking(expectedInfoUrl);
    if (!vegaTracking && resolvedTracking) {
      setVegaTracking(resolvedTracking);
    }

    if (
      !resolvedTracking?.apiBaseUrl ||
      !resolvedTracking?.sessionId ||
      !resolvedTracking?.progressToken
    ) {
      return;
    }

    let cancelled = false;

    const syncProgress = async () => {
      try {
        const progress = await fetchVegaCastProgress(resolvedTracking);
        if (cancelled || !progress) {
          return;
        }
        const progressInfoUrl = String(progress.infoUrl || '').trim();
        if (expectedInfoUrl && progressInfoUrl && progressInfoUrl !== expectedInfoUrl) {
          return;
        }

        const updatedAt = Number(progress.updatedAt || 0);
        if (
          Number.isFinite(updatedAt) &&
          updatedAt > 0 &&
          updatedAt <= lastVegaProgressUpdatedRef.current
        ) {
          return;
        }
        lastVegaProgressUpdatedRef.current =
          Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now();

        const episodeLedger = normalizeVegaCastEpisodeProgress(progress);
        if (episodeLedger.length > 0) {
          syncVegaEpisodeLedgerProgress(episodeLedger);
        }

        storeVegaProgress(progress);
        refreshProgressData();
      } catch (error) {
        if (!cancelled) {
          console.warn('Vega cast list progress sync failed:', error);
        }
      }
    };

    syncProgress();
    const interval = setInterval(syncProgress, 6000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [
    castProvider,
    isAppActive,
    isFocused,
    refreshProgressData,
    routeParams.link,
    syncVegaEpisodeLedgerProgress,
    storeVegaProgress,
    vegaTracking,
  ]);

  useEffect(() => {
    if (
      castProvider !== 'native' ||
      !pendingNativeCastStream ||
      !remoteMediaClient
    ) {
      return;
    }

    startNativeCastForStream(pendingNativeCastStream).then(async started => {
      if (!started) {
        const fallback = await askWvcFallback();
        if (fallback) {
          await openWebVideoCaster(pendingNativeCastStream);
        }
      }
    });
  }, [
    askWvcFallback,
    castProvider,
    openWebVideoCaster,
    pendingNativeCastStream,
    remoteMediaClient,
    startNativeCastForStream,
  ]);

  useEffect(() => {
    if (!pendingNativeCastStream) {
      return;
    }
    const timeout = setTimeout(() => {
      setPendingNativeCastStream(null);
    }, 30000);
    return () => clearTimeout(timeout);
  }, [pendingNativeCastStream]);

  useEffect(() => () => nativeCastPlaybackCleanupRef.current?.(), []);

  // Memoized play handler
  const playHandler = useCallback(
    async ({
      linkIndex,
      type: contentType,
      primaryTitle,
      secondaryTitle,
      seasonTitle,
      seasonNumber,
      episodeData,
      seasonEpisodesLink,
    }: PlayHandlerProps) => {
      const selectedEpisode = episodeData?.[linkIndex];
      const parsedEpisodeNumber =
        normalizeNumericValue(selectedEpisode?.episodeNumber) ??
        getEpisodeNumber(selectedEpisode?.title);
      const resolvedSeasonNumber =
        normalizeNumericValue(seasonNumber) ?? resolveSeasonNumber(activeSeason);
      addItem({
        id: routeParams.link,
        link: routeParams.link,
        title: primaryTitle,
        poster: poster?.poster,
        provider: providerValue,
        lastPlayed: Date.now(),
        episodeTitle: secondaryTitle,
        episodeNumber: parsedEpisodeNumber,
        seasonNumber: resolvedSeasonNumber,
        isSeries: contentType !== 'movie',
        playbackRate: 1,
        currentTime: 0,
        duration: 1,
      });

      if (!episodeData || episodeData.length === 0) {
        return;
      }

      let playableEpisodes: EpisodeLink[] = episodeData;
      let playableIndex = linkIndex;
      let playableSeasons = LinkList;
      const currentSeasonLink = seasonEpisodesLink || activeSeason?.episodesLink;
      if (needsPrePlayRefresh(providerValue)) {
        const verification = Promise.allSettled([
          checkContent?.(),
          currentSeasonLink && currentSeasonLink === activeSeason?.episodesLink
            ? refetchEpisodes()
            : undefined,
        ]);
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
          const results = await Promise.race([
            verification,
            new Promise<void>(resolve => {
              timeout = setTimeout(resolve, 1200);
            }),
          ]);
          if (Array.isArray(results)) {
            const contentResult = results[0];
            if (contentResult.status === 'fulfilled' && contentResult.value &&
                typeof contentResult.value === 'object' &&
                'data' in contentResult.value) {
              const freshInfo = (contentResult.value as {data?: Info}).data;
              if (Array.isArray(freshInfo?.linkList)) {
                const allowed = freshInfo.linkList.filter(item =>
                  !item.quality || !excludedQualities.includes(item.quality),
                );
                const nextSeasons = allowed.length > 0 ? allowed : freshInfo.linkList;
                if (nextSeasons.some(item =>
                  item.episodesLink === currentSeasonLink ||
                  (item.directLinks && item.title === activeSeason?.title),
                )) {
                  playableSeasons = nextSeasons;
                }
              }
            }
            const episodesResult = results[1];
            if (episodesResult.status === 'fulfilled' && episodesResult.value &&
                typeof episodesResult.value === 'object' &&
                'data' in episodesResult.value) {
              const freshEpisodes = (episodesResult.value as {data?: EpisodeLink[]}).data;
              const resolved = resolvePrePlayEpisodes(
                episodeData,
                linkIndex,
                normalizedEpisodes,
                Array.isArray(freshEpisodes) ? freshEpisodes : undefined,
                sortOrder === 'desc',
              );
              playableEpisodes = resolved.episodes;
              playableIndex = resolved.index;
            }
          }
        } finally {
          if (timeout) {clearTimeout(timeout);}
        }
      }

      const link = playableEpisodes[playableIndex].link;
      const file = (
        metaTitle +
        seasonTitle +
        playableEpisodes[playableIndex]?.title
      ).replaceAll(/[^a-zA-Z0-9]/g, '_');

      const externalPlayer = settingsStorage.getBool('useExternalPlayer');
      const dwFile = await ifExists(file);
      const refreshedSeasonIndex = playableSeasons.findIndex(item =>
        currentSeasonLink
          ? item.episodesLink === currentSeasonLink
          : isSameSeason(activeSeason, item),
      );
      const seasonIndex = refreshedSeasonIndex >= 0
        ? refreshedSeasonIndex
        : activeSeasonIndex >= 0 ? activeSeasonIndex : undefined;

      if (externalPlayer) {
        if (dwFile) {
          await IntentLauncher.startActivityAsync(
            'android.intent.action.VIEW',
            {
              data: dwFile,
              type: 'video/*',
            },
          );
          return;
        }
        handleExternalPlayer(link, contentType, {
          currentEpisodeLink: link,
          episodeList: playableEpisodes,
          seasonTitle,
          seasonNumber: resolvedSeasonNumber,
          seasonEpisodesLink: currentSeasonLink,
        });
        return;
      }

      navigation.navigate('Player', {
        linkIndex: playableIndex,
        episodeList: playableEpisodes,
        type: contentType,
        primaryTitle: primaryTitle,
        secondaryTitle: seasonTitle,
        episodeNumber: parsedEpisodeNumber,
        seasonNumber: resolvedSeasonNumber,
        seasonEpisodesLink: currentSeasonLink,
        poster: poster,
        providerValue: providerValue,
        infoUrl: routeParams.link,
        seasons: playableSeasons,
        seasonIndex,
      });
    },
    [
      addItem,
      activeSeason,
      activeSeasonIndex,
      routeParams.link,
      poster,
      providerValue,
      metaTitle,
      handleExternalPlayer,
      navigation,
      LinkList,
      checkContent,
      refetchEpisodes,
      normalizedEpisodes,
      sortOrder,
      excludedQualities,
      isSameSeason,
    ],
  );

  // Memoized long press handler
  const onLongPressHandler = useCallback(
    (active: boolean, link: string, streamType?: string) => {
      if (settingsStorage.isHapticFeedbackEnabled()) {
        RNReactNativeHapticFeedback.trigger('effectTick', {
          enableVibrateFallback: true,
          ignoreAndroidSystemSettings: false,
        });
      }
      setStickyMenu({active: active, link: link, type: streamType});
    },
    [],
  );

  // Memoized mark as watched handler
  const recordManualHistory = useCallback((episodeLink: string) => {
    const episode = episodeList.find(item => item.link === episodeLink) ||
      activeSeason?.directLinks?.find(item => item.link === episodeLink);
    recordManualEpisode({
      id: routeParams.link,
      link: routeParams.link,
      title: metaTitle || '',
      poster: poster?.poster || poster?.background,
      provider: providerValue,
      isSeries: type !== 'movie',
      manualEpisodeLink: episodeLink,
      manualSeasonEpisodesLink: activeSeason?.episodesLink,
      episodeTitle: episode?.title,
      episodeNumber: episode?.episodeNumber,
      seasonNumber: episode?.seasonNumber ?? activeSeasonNumber,
    });
    setManualProgressChanged(true);
  }, [activeSeason?.directLinks, activeSeason?.episodesLink, activeSeasonNumber, episodeList, metaTitle, poster?.background, poster?.poster, providerValue, recordManualEpisode, routeParams.link, type]);

  const markAsWatched = useCallback(() => {
    if (stickyMenu.link) {
      setEpisodeManuallyWatched(routeParams.link, stickyMenu.link, true);
      watchHistoryStorage.addEpisodeKey(routeParams.link, stickyMenu.link);
      cacheStorage.setString(
        stickyMenu.link,
        JSON.stringify({
          position: 1,
          duration: 1,
        }),
      );
      recomputeSeriesCompletion(routeParams.link);
      recordManualHistory(stickyMenu.link);
      setEpisodeProgressMap(prev => ({...prev, [stickyMenu.link!]: 100}));
      setStickyMenu({active: false});
    }
  }, [recordManualHistory, routeParams.link, stickyMenu.link]);

  const markWatchedThroughEpisode = useCallback(async () => {
    const targetLink = stickyMenu.link;
    if (!targetLink || markingThroughRef.current) {
      return;
    }
    markingThroughRef.current = true;
    seasonPrefetchQueue.setPaused(true);
    setStickyMenu({active: false});
    const showBusy = setTimeout(() => setMarkingThrough(true), 250);
    const finish = startPerfSpan('episodes.mark_through', {provider: providerValue});
    let outcome = 'ok';
    try {
      const resolved = await traceAsync('episodes.mark_through.resolve', {provider: providerValue}, () => resolveEpisodesThroughTarget({
        contentLink: routeParams.link,
        providerValue,
        groups: LinkList,
        activeSeasonLink: activeSeason?.episodesLink,
        activeEpisodes: episodeList,
        targetLink,
      }));
      if (!resolved) {
        outcome = 'unavailable';
        Alert.alert(t('Episodes unavailable'), t('Unable to load complete series episodes'));
        return;
      }
      clearTimeout(showBusy);
      unstable_batchedUpdates(() => {
        const {episodes, completeCatalog} = resolved;
        const progress = getEpisodeProgressSnapshot(
          routeParams.link, episodes.map(episode => episode.link),
        );
        const remaining = episodes.filter(episode =>
          (progress.get(episode.link) || 0) < WATCH_COMPLETION_PERCENT,
        );
        if (remaining.length > 0) {
          markEpisodesManuallyWatched(routeParams.link, remaining.map(episode => episode.link));
        }
        const catalogChanged = completeCatalog && setSeriesCatalog(routeParams.link, completeCatalog, true);
        if (!catalogChanged) {
          if (remaining.length > 0) {recomputeSeriesCompletion(routeParams.link);}
          updateLocalCatalog(false);
        }
        if (remaining.length > 0) {
          refreshVisibleProgress.current();
        }
        // The history write below publishes the new catalog and progress together.
        recordManualHistory(targetLink);
        setMarkingThrough(false);
      });
    } catch {
      outcome = 'error';
      Alert.alert(t('Episodes unavailable'), t('Unable to load complete series episodes'));
    } finally {
      clearTimeout(showBusy);
      markingThroughRef.current = false;
      seasonPrefetchQueue.setPaused(seasonPickerOpenRef.current);
      if (outcome !== 'ok') {setMarkingThrough(false);}
      finish(outcome);
    }
  }, [LinkList, activeSeason?.episodesLink, episodeList, providerValue, recordManualHistory, routeParams.link, seasonPrefetchQueue, stickyMenu.link, t, updateLocalCatalog]);

  // Memoized mark as unwatched handler
  const markAsUnwatched = useCallback(() => {
    if (stickyMenu.link) {
      setEpisodeManuallyWatched(routeParams.link, stickyMenu.link, false);
      cacheStorage.setString(
        stickyMenu.link,
        JSON.stringify({
          position: 0,
          duration: 1,
        }),
      );
      clearEpisodePlaybackProgress(routeParams.link, stickyMenu.link);
      recomputeSeriesCompletion(routeParams.link);
      refreshHistory();
      setManualProgressChanged(true);
      setEpisodeProgressMap(prev => ({...prev, [stickyMenu.link!]: 0}));
      setStickyMenu({active: false});
    }
  }, [refreshHistory, routeParams.link, stickyMenu.link]);

  const getPlayableList = useCallback(() => {
    if (sortedEpisodes.length > 0) {
      return sortedEpisodes;
    }
    if (sortedDirectLinks.length > 0) {
      return sortedDirectLinks;
    }
    return [];
  }, [sortedEpisodes, sortedDirectLinks]);

  // Memoized sticky menu external player handler
  const handleStickyMenuExternalPlayer = useCallback(() => {
    setStickyMenu({active: false});
    if (stickyMenu.link && stickyMenu.type) {
      handleExternalPlayer(stickyMenu.link, stickyMenu.type, {
        currentEpisodeLink: stickyMenu.link,
        episodeList: (getPlayableList() || []) as EpisodeLink[],
      });
    }
  }, [getPlayableList, stickyMenu.link, stickyMenu.type, handleExternalPlayer]);

  const resolveEpisodeIndex = useCallback(
    (list: PlayableItem[], target: PendingPlay) => resolveInfoPlaybackIndex(list, target, type),
    [type],
  );

  useEffect(() => {
    if (!pendingPlay || episodeLoading) {
      return;
    }

    if (
      pendingPlay.seasonEpisodesLink &&
      pendingPlay.seasonEpisodesLink !== activeSeason?.episodesLink
    ) {
      return;
    }

    const resumeList = getPlayableList();
    if (!resumeList || resumeList.length === 0) {
      ToastAndroid.show(t('No episodes available'), ToastAndroid.SHORT);
      setPendingPlay(null);
      return;
    }

    const resumeIndex = resolveEpisodeIndex(resumeList, pendingPlay);
    if (resumeIndex < 0) {
      ToastAndroid.show(t('Episode not available'), ToastAndroid.SHORT);
      setPendingPlay(null);
      return;
    }

    const resumeItem = resumeList[resumeIndex];
    playHandler({
      linkIndex: resumeIndex,
      type: type,
      primaryTitle: metaTitle,
      secondaryTitle: resumeItem.title,
      seasonTitle: activeSeason?.title || '',
      seasonNumber:
        normalizeNumericValue(resumeItem.seasonNumber) ?? activeSeasonNumber,
      episodeData: resumeList,
      seasonEpisodesLink: activeSeason?.episodesLink,
    });
    setPendingPlay(null);
  }, [
    pendingPlay,
    episodeLoading,
    activeSeason?.episodesLink,
    activeSeason?.title,
    activeSeasonNumber,
    getPlayableList,
    resolveEpisodeIndex,
    playHandler,
    type,
    metaTitle,
  ]);

  const manualResumeRequest = useRef<AbortController | null>(null);
  useFocusEffect(useCallback(() => () => manualResumeRequest.current?.abort(), []));

  const handleResume = useCallback(async () => {
    let continueTarget = playbackSelection.target;
    let targetSeason: Link | undefined;
    if (completedResumeLink) {
      const currentEpisodes = episodeList.length ? episodeList : normalizedDirectLinks;
      const matchesMark = (episode: EpisodeLink) =>
        sameWatchEpisode(routeParams.link, episode.link, completedResumeLink);
      const currentGroup = LinkList[activeSeasonIndex];
      targetSeason = currentEpisodes.some(matchesMark) ? currentGroup :
        findContinueTargetSeason(LinkList, {link: completedResumeLink,
          seasonEpisodesLink: manualMarkIsLatest ? historyItem?.manualSeasonEpisodesLink : resumeProgress?.seasonEpisodesLink,
          seasonNumber: manualMarkIsLatest ? historyItem?.seasonNumber : resumeProgress?.seasonNumber}) ||
        LinkList.find(group => {
          const cached = group.episodesLink && readSharedAnimeEpisodes(providerValue, group.episodesLink);
          return !!(cached ? cached.value : group.directLinks)?.some(matchesMark);
        });
      if (!continueTarget) {
        if (manualResumeRequest.current && !manualResumeRequest.current.signal.aborted) {return;}
        const request = new AbortController();
        manualResumeRequest.current = request;
        try {
          const resolved = targetSeason && await resolveManualSeriesResume(
            routeParams.link, LinkList, targetSeason, completedResumeLink,
            async group => {
              if (group === currentGroup && currentEpisodes.length) {return currentEpisodes;}
              if (group.episodesLink) {
                const episodes = await loadSeasonEpisodes(group.episodesLink, providerValue, contentInfo);
                if (episodes.length) {return episodes;}
              }
              return group.directLinks || [];
            },
            () => !request.signal.aborted,
          );
          if (request.signal.aborted) {return;}
          if (!resolved) {
            ToastAndroid.show(t('Episode not available'), ToastAndroid.SHORT);
            return;
          }
          continueTarget = resolved.episode;
          targetSeason = resolved.group;
        } catch {
          if (!request.signal.aborted) {ToastAndroid.show(t('Episode not available'), ToastAndroid.SHORT);}
          return;
        } finally {
          if (manualResumeRequest.current === request) {manualResumeRequest.current = null;}
        }
      }
    }
    const isResume = canResumePlayback;
    const targetEpisodeNumber = isResume
      ? normalizeNumericValue(resumeProgress?.episodeNumber) ??
        getEpisodeNumber(resumeProgress?.episodeTitle)
      : continueTarget?.episodeNumber ?? 1;

    const target: PendingPlay = {
      isResume,
      episodeNumber: targetEpisodeNumber,
      episodeTitle: continueTarget?.title ||
        (playbackSelection.resetPlayback ? undefined : resumeProgress?.episodeTitle),
      episodeLink: continueTarget?.link ||
        (playbackSelection.resetPlayback ? undefined : resumeProgress?.episodeLink),
      seasonNumber: continueTarget?.seasonNumber ??
        (playbackSelection.resetPlayback ? undefined : resumeProgress?.seasonNumber),
    };

    if (continueTarget) {
      targetSeason ||= findContinueTargetSeason(LinkList, continueTarget);
    } else if (isResume) {
      if (resumeProgress?.seasonEpisodesLink) {
        targetSeason = LinkList.find(
          item => item.episodesLink === resumeProgress.seasonEpisodesLink,
        );
      }

      if (!targetSeason && resumeProgress?.seasonTitle) {
        const normalizedSeason = normalizeTitle(resumeProgress.seasonTitle);
        if (normalizedSeason) {
          targetSeason = LinkList.find(
            item => normalizeTitle(item.title) === normalizedSeason,
          );
        }
      }

      if (!targetSeason && resumeProgress?.seasonNumber != null) {
        targetSeason = LinkList.find(
          item =>
            resolveSeasonNumber(item) ===
            normalizeNumericValue(resumeProgress.seasonNumber),
        );
      }

      if (!targetSeason && targetEpisodeNumber != null) {
        targetSeason = findSeasonForEpisodeNumber(
          LinkList,
          targetEpisodeNumber,
        );
      }
    } else if (LinkList.length > 0) {
      targetSeason = LinkList[0];
    }

    if (targetSeason && !isSameSeason(activeSeason, targetSeason)) {
      setPendingPlay({
        ...target,
        seasonEpisodesLink: targetSeason.episodesLink,
      });
      handleSeasonChange(targetSeason);
      return;
    }

    const resumeList = getPlayableList();
    if (!resumeList || resumeList.length === 0) {
      ToastAndroid.show(t('No episodes available'), ToastAndroid.SHORT);
      return;
    }

    const resumeIndex = resolveEpisodeIndex(resumeList, target);
    if (resumeIndex < 0) {
      if (isResume) {
        ToastAndroid.show(t('Episode not available'), ToastAndroid.SHORT);
        return;
      }
      ToastAndroid.show(t('No episodes available'), ToastAndroid.SHORT);
      return;
    }

    const resumeItem = resumeList[resumeIndex];

    playHandler({
      linkIndex: resumeIndex,
      type: type,
      primaryTitle: metaTitle,
      secondaryTitle: resumeItem.title,
      seasonTitle: activeSeason?.title || '',
      seasonNumber:
        normalizeNumericValue(resumeItem.seasonNumber) ?? activeSeasonNumber,
      episodeData: resumeList,
      seasonEpisodesLink: activeSeason?.episodesLink,
    });
  }, [
    resumeProgress,
    routeParams.link,
    playbackSelection,
    canResumePlayback,
    LinkList,
    getPlayableList,
    resolveEpisodeIndex,
    playHandler,
    type,
    metaTitle,
    activeSeason,
    activeSeasonNumber,
    handleSeasonChange,
    isSameSeason,
    activeSeasonIndex,
    contentInfo,
    episodeList,
    historyItem?.manualSeasonEpisodesLink,
    historyItem?.seasonNumber,
    completedResumeLink,
    manualMarkIsLatest,
    normalizedDirectLinks,
    providerValue,
    t,
  ]);

  // Publish presentation only; the fixed action invokes the existing playback handler.
  const actionLabel = t(infoCtaKey(contentInfo || {type}, {
    playFromBeginning: !!playbackSelection.playFromBeginning,
    canResume: canResumePlayback || (!!completedResumeLink && !playbackSelection.target),
    hasEpisodeTarget: !!playbackSelection.target && !!resumeEpisodeLabel,
  }), {episode: resumeEpisodeLabel || ''});
  const actionDetail = [resumeEpisodeLabel,
    playbackSelection.resetPlayback ||
    (playbackSelection.target && playbackSelection.target.link !== resumeProgress?.episodeLink)
      ? '' : canResumePlayback ? formatResumeTime(resumeProgress?.currentTime ?? 0) : '',
  ].filter(Boolean).join(' · ');
  const actionAvailable = !episodeLoading && !(episodeError && episodeList.length === 0) &&
    (resumeProgress?.currentTime != null || filteredAndSortedEpisodes.length > 0 || filteredAndSortedDirectLinks.length > 0);
  useEffect(() => {
    if (playbackActionRef) {playbackActionRef.current = handleResume;}
    return () => {if (playbackActionRef) {playbackActionRef.current = null;}};
  }, [handleResume, playbackActionRef]);
  useEffect(() => {
    onPlaybackActionChange?.({label: actionLabel, detail: actionDetail, available: actionAvailable, loading: episodeLoading});
  }, [actionLabel, actionDetail, actionAvailable, episodeLoading, onPlaybackActionChange]);
  useEffect(() => () => onPlaybackActionChange?.(null), [onPlaybackActionChange]);

  // Memoized episode render item
  const renderEpisodeItem = useCallback(
    ({item, index}: {item: EpisodeLink; index: number}) => {
      if (!item || !item.link || !item.title) {
        console.warn('Invalid episode item at index', index, item);
        return null; // Skip rendering if item is invalid
      }
      const episodeTitle = item.titleKey
        ? t(item.titleKey, item.titleParams)
        : item.title;
      const sourceEpisodeStart = normalizeNumericValue(
        item.sourceEpisodeNumber,
      );
      const sourceEpisodeEnd = normalizeNumericValue(
        item.sourceEpisodeEndNumber,
      );
      const episodeLabel =
        sourceEpisodeStart != null &&
        sourceEpisodeEnd != null &&
        sourceEpisodeEnd > sourceEpisodeStart
          ? t('Episodes {{start}}-{{end}}', {
              start: sourceEpisodeStart,
              end: sourceEpisodeEnd,
            })
          : !item.titleKey && item.episodeNumber != null
          ? t('Episode {{number}}', {number: item.episodeNumber})
          : undefined;
      const fillerEpisodeNumber =
        normalizeNumericValue(item.sourceEpisodeNumber) ??
        normalizeNumericValue(item.episodeNumber) ??
        getEpisodeNumber(item.title);
      const isFiller =
        showFillerLabels &&
        fillerEpisodeNumber != null &&
        fillerEpisodes.has(fillerEpisodeNumber);
      const metadataLabel = episodeLabel;
      const languages = item.animeunity?.unified ? item.animeunity.languages : [];
      const hasDub = languages.includes('ita');
      const hasSub = languages.some(language => language !== 'ita');
      const audioLabel = hasDub ? t(hasSub ? 'SUB/ITA' : 'ITA') : hasSub ? t('SUB') : undefined;

      return (
        <View
          key={item.link + index}
          className={`w-full my-1 justify-center items-center gap-2 flex-row
          ${
            (episodeProgressMap[item.link] || 0) >= WATCH_COMPLETION_PERCENT || stickyMenu.link === item.link
              ? 'opacity-60'
              : ''
          }
        `}>
          <View style={{width: '100%', borderBottomWidth: 1, borderBottomColor: '#23252b', paddingBottom: 8}}>
            <TouchableOpacity
              accessibilityRole="button"
              style={{width: '100%', minHeight: 64, paddingVertical: 8, flexDirection: 'row', gap: 12, alignItems: 'flex-start'}}
              onPress={() =>
                playHandler({
                  linkIndex: index,
                  type: type,
                  primaryTitle: metaTitle,
                  secondaryTitle: episodeTitle,
                  seasonTitle: activeSeason?.title || '',
                  seasonNumber:
                    normalizeNumericValue(item.seasonNumber) ??
                    activeSeasonNumber,
                  episodeData: filteredAndSortedEpisodes,
                  seasonEpisodesLink: activeSeason?.episodesLink,
                })
              }
              onLongPress={() => onLongPressHandler(true, item.link, 'series')}>
              <EpisodeMetadata
                title={episodeTitle}
                label={metadataLabel}
                audioLabel={audioLabel}
                fillerLabel={isFiller ? t('Filler') : undefined}
                synopsis={item.synopsis || (type === 'movie' ? contentInfo?.synopsis : undefined)}
                thumbnail={item.thumbnail}
                fallbackThumbnail={type === 'movie' ? movieBackground : undefined}
                reserveThumbnail={type === 'movie'}
                accentColor={primary}
              />
              {episodeProgressMap[item.link] ? (
                <View
                  className="absolute bottom-0 left-0 right-0 h-1"
                  style={{backgroundColor: 'rgba(0,0,0,0.5)'}}>
                  <View
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      height: '100%',
                      width: `${episodeProgressMap[item.link]}%`,
                      backgroundColor: primary,
                    }}
                  />
                </View>
              ) : null}
            </TouchableOpacity>
            <View style={{flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8}}>
            <Downloader flat
              providerValue={providerValue}
              link={item.link}
              type={type}
              title={
                metaTitle.length > 30
                  ? metaTitle.slice(0, 30) + '... ' + item.title
                  : metaTitle + ' ' + item.title
              }
              fileName={(
                metaTitle +
                activeSeason.title +
                item.title
              ).replaceAll(/[^a-zA-Z0-9]/g, '_')}
            />
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('Episode options')}
              onPress={() => onLongPressHandler(true, item.link, 'series')}
              style={{width: 48, height: 48, alignItems: 'center', justifyContent: 'center'}}>
              <MaterialCommunityIcons name="dots-vertical" size={24} color="#c1c4c9" />
            </TouchableOpacity>
            </View>
          </View>
        </View>
      );
    },
    [
      stickyMenu.link,
      playHandler,
      metaTitle,
      type,
      movieBackground,
      contentInfo?.synopsis,
      activeSeason?.title,
      activeSeason?.episodesLink,
      activeSeasonNumber,
      filteredAndSortedEpisodes,
      onLongPressHandler,
      primary,
      episodeProgressMap,
      providerValue,
      fillerEpisodes,
      showFillerLabels,
      t,
    ],
  );

  const renderEpisodeCell = useCallback((entry: {item: EpisodeLink; index: number}) => (
    <View style={{flex: 1, maxWidth: tabletColumns > 1 ? '50%' : '100%'}}>
      {renderEpisodeItem(entry)}
    </View>
  ), [renderEpisodeItem, tabletColumns]);

  // Memoized direct link render item
  const renderDirectLinkItem = useCallback(
    ({item, index}: {item: any; index: number}) => {
      if (!item || !item.link || !item.title) {
        console.warn('Invalid direct link item at index', index, item);
        return null; // Skip rendering if item is invalid
      }
      const directTitle = item.titleKey
        ? t(item.titleKey, item.titleParams)
        : item.title;
      const directEpisodeNumber =
        normalizeNumericValue(item.sourceEpisodeNumber) ??
        normalizeNumericValue(item.episodeNumber) ??
        getEpisodeNumber(item.title);
      const isDirectFiller =
        showFillerLabels &&
        directEpisodeNumber != null &&
        fillerEpisodes.has(directEpisodeNumber);
      const directDisplayTitle = directTitle;
      const providerSeasonNumber = normalizeNumericValue(item.seasonNumber) ?? activeSeasonNumber;
      const thumbnailRecovery = providerValue === ALTADEFINIZIONE_PROVIDER && type === 'series' &&
        providerSeasonNumber != null && directEpisodeNumber != null
        ? {link: routeParams.link, seasonNumber: providerSeasonNumber, episodeNumber: directEpisodeNumber}
        : undefined;

      return (
        <View
          key={item.link + index}
          className={`w-full my-2 justify-center items-center gap-2 flex-row
          ${
            (episodeProgressMap[item.link] || 0) >= WATCH_COMPLETION_PERCENT || stickyMenu.link === item.link
              ? 'opacity-60'
              : ''
          }
        `}>
          <View style={{width: '100%', borderBottomWidth: 1, borderBottomColor: '#23252b', paddingBottom: 8}}>
            <TouchableOpacity
              accessibilityRole="button" style={{width: '100%', minHeight: 56, padding: 8, flexDirection: 'row', alignItems: 'center', gap: 12}}
              onPress={() =>
                playHandler({
                  linkIndex: index,
                  type: type,
                  primaryTitle: metaTitle,
                  secondaryTitle: item.title,
                  seasonTitle: activeSeason?.title || '',
                  seasonNumber:
                    normalizeNumericValue(item.seasonNumber) ??
                    activeSeasonNumber,
                  episodeData: filteredAndSortedDirectLinks,
                  seasonEpisodesLink: activeSeason?.episodesLink,
                })
              }
              onLongPress={() =>
                onLongPressHandler(true, item.link, item?.type || 'series')
              }>
              {type === 'movie' ? (
                <EpisodeMetadata title={metaTitle} label={normalizedDirectLinks.length > 1 ? directDisplayTitle : undefined} synopsis={contentInfo?.synopsis}
                  thumbnail={item.thumbnail} fallbackThumbnail={movieBackground}
                  reserveThumbnail accentColor={primary} />
              ) : providerValue === ALTADEFINIZIONE_PROVIDER ? (
                <EpisodeMetadata
                  title={directDisplayTitle}
                  synopsis={item.synopsis}
                  thumbnail={item.thumbnail}
                  thumbnailRecovery={thumbnailRecovery}
                  fillerLabel={isDirectFiller ? t('Filler') : undefined}
                  accentColor={primary}
                />
              ) : (<>
              <View className="w-8 items-center justify-center">
                <Ionicons name="play-circle" size={28} color={primary} />
              </View>
              {isDirectFiller ? (
                <View className="h-6 justify-center rounded-full bg-white px-2.5">
                  <Text className="text-xs font-semibold text-black">
                    {t('Filler')}
                  </Text>
                </View>
              ) : null}
              <Text className="text-white flex-1" numberOfLines={1}>
                {isDirectFiller ||
                (activeSeason?.directLinks?.length &&
                  activeSeason?.directLinks?.length > 1)
                  ? directDisplayTitle?.length > 27
                    ? directDisplayTitle.slice(0, 27) + '...'
                    : directDisplayTitle
                  : t('Play')}
              </Text>
              </>)}
              {episodeProgressMap[item.link] ? (
                <View
                  className="absolute bottom-0 left-0 right-0 h-1"
                  style={{backgroundColor: 'rgba(0,0,0,0.5)'}}>
                  <View
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      height: '100%',
                      width: `${episodeProgressMap[item.link]}%`,
                      backgroundColor: primary,
                    }}
                  />
                </View>
              ) : null}
            </TouchableOpacity>
            <View style={{flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8}}>
            <Downloader flat
              providerValue={providerValue}
              link={item.link}
              type={type}
              title={
                metaTitle.length > 30
                  ? metaTitle.slice(0, 30) + '... ' + item.title
                  : metaTitle + ' ' + item.title
              }
              fileName={(
                metaTitle +
                activeSeason.title +
                item.title
              ).replaceAll(/[^a-zA-Z0-9]/g, '_')}
            />
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('Episode options')}
              onPress={() => onLongPressHandler(true, item.link, item?.type || 'series')}
              style={{width: 48, height: 48, alignItems: 'center', justifyContent: 'center'}}>
              <MaterialCommunityIcons name="dots-vertical" size={24} color="#c1c4c9" />
            </TouchableOpacity>
            </View>
          </View>
        </View>
      );
    },
    [
      stickyMenu.link,
      playHandler,
      metaTitle,
      type,
      movieBackground,
      contentInfo?.synopsis,
      activeSeason?.title,
      activeSeason?.episodesLink,
      activeSeason?.directLinks,
      activeSeasonNumber,
      filteredAndSortedDirectLinks,
      normalizedDirectLinks.length,
      routeParams.link,
      onLongPressHandler,
      primary,
      episodeProgressMap,
      providerValue,
      fillerEpisodes,
      showFillerLabels,
      t,
    ],
  );

  // Memoized server render item
  const renderServerItem = useCallback(
    (item: any, index: number) => {
      const castColor =
        castProvider === 'native' && castState === CastState.CONNECTED
          ? '#4ade80'
          : primary;

      return (
        <View
          key={`server-${index}-${item.server}`}
          className="bg-black/30 p-3 rounded-lg mb-2 flex-row justify-between items-center"
          style={{borderColor: primary, borderWidth: 1}}>
          <TouchableOpacity
            className="flex-1"
            onPress={() => openExternalPlayer(item)}>
            <Text className="text-white text-lg capitalize font-bold">
              {item.server || t('Server {{number}}', {number: index + 1})}
            </Text>
            <Text className="text-white text-xs opacity-80">
              {item.type
                ? t('Format: {{format}}', {format: item.type.toUpperCase()})
                : ''}
            </Text>
          </TouchableOpacity>
          <View className="flex-row items-center gap-2">
            <TouchableOpacity
              className="bg-black/30 px-2 py-2 rounded-md"
              onPress={() => openExternalPlayer(item)}>
              <MaterialCommunityIcons name="vlc" size={22} color={primary} />
            </TouchableOpacity>
            <TouchableOpacity
              className="bg-black/30 px-2 py-2 rounded-md"
              onPress={() => openCastForStream(item)}>
              <MaterialCommunityIcons name="cast" size={22} color={castColor} />
            </TouchableOpacity>
          </View>
        </View>
      );
    },
    [
      castProvider,
      castState,
      openCastForStream,
      openExternalPlayer,
      primary,
      t,
    ],
  );

  const seasonPicker = (
    <InfoSeasonPicker key="season-picker" items={linkListWithDisplayTitle}
      selected={activeSeasonValue} onSelect={handleSeasonChange}
      onInteractionChange={handleSeasonPickerInteraction} />
  );

  // Show loading skeleton while episodes are loading
  if (episodeLoading) {
    return (
      <View>
        {seasonPicker}

        <View accessible accessibilityLabel={t('Loading episodes...')} accessibilityState={{busy: true}}>
          <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {[0, 1, 2].map(index => (
            <View key={index} style={{flexDirection: 'row', gap: 12, paddingVertical: 12}}>
              <SkeletonLoader height={90} width="40%" style={{maxWidth: 160}} />
              <View style={{flex: 1}}>
                <SkeletonLoader height={16} width="50%" />
                <SkeletonLoader height={24} width="90%" />
                <SkeletonLoader height={16} width="80%" />
              </View>
            </View>
          ))}
          </View>
        </View>
      </View>
    );
  }

  // Show error state
  if (episodeError && episodeList.length === 0) {
    return (
      <View style={{paddingVertical: 24, gap: 16}}>
        {seasonPicker}
        <Text accessibilityLiveRegion="polite" style={{color: '#a0a0a8', fontFamily: HOME_FONT.regular, textAlign: 'center'}}>
          {t('Failed to load episodes. Please try again.')}
        </Text>
        <TouchableOpacity
          accessibilityRole="button" disabled={episodeFetching} accessibilityState={{busy: episodeFetching, disabled: episodeFetching}}
          style={{backgroundColor: primary, minHeight: 48, justifyContent: 'center', padding: 12, opacity: episodeFetching ? 0.5 : 1}}
          onPress={() => refetchEpisodes()}>
          <Text style={{color: 'black', fontFamily: HOME_FONT.bold, textAlign: 'center'}}>{t('Retry')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const selectedMenuEpisode = sortedEpisodes.find(item => item.link === stickyMenu.link) ||
    sortedDirectLinks.find(item => item.link === stickyMenu.link);
  const selectedMenuTitle = selectedMenuEpisode?.titleKey
    ? t(selectedMenuEpisode.titleKey, selectedMenuEpisode.titleParams)
    : selectedMenuEpisode?.title;
  const selectedMenuNumber = selectedMenuEpisode?.episodeNumber;

  return (
    <View>
      {markingThrough && (
        <View className="flex-row items-center justify-center py-2" accessibilityLiveRegion="polite">
          <ActivityIndicator color={primary} size="small" />
          <Text className="text-white ml-2">{t('Marking episodes as watched')}</Text>
        </View>
      )}
      {castProvider === 'native' && (
        <CastButton
          style={{
            width: 1,
            height: 1,
            opacity: 0,
            position: 'absolute',
            top: -100,
            left: -100,
          }}
        />
      )}
      {/* Season Selector */}
      {LinkList.length > 1 ? (
        seasonPicker
      ) : type === 'movie' ? null : (
        <Text style={{color: 'white', fontFamily: HOME_FONT.bold, fontSize: 18, paddingVertical: 16}}>
          {resolveTitle(LinkList[0]) || t('Unknown Season')}
        </Text>
      )}

      {/* Search and Sort Controls */}
      {(filteredAndSortedEpisodes.length > 8 ||
        filteredAndSortedDirectLinks.length > 8 ||
        searchText.trim().length > 0) && (
        <View className="flex-row justify-between items-center mt-2">
          <TextInput
            placeholder={t('Search...')}
            accessibilityLabel={t('Search episodes')} placeholderTextColor="#a0a0a8"
            style={{color: 'white', flex: 1, minHeight: 48, padding: 12, borderWidth: 1, borderColor: '#23252b', fontFamily: HOME_FONT.regular}}
            value={searchText}
            onChangeText={setSearchText}
          />
          <TouchableOpacity
            accessibilityRole="button" accessibilityLabel={t(sortOrder === 'asc' ? 'Sort newest first' : 'Sort oldest first')}
            style={{width: 56, minHeight: 48, alignItems: 'center', justifyContent: 'center'}}
            onPress={toggleSortOrder}>
            <MaterialCommunityIcons
              name={sortOrder === 'asc' ? 'sort-ascending' : 'sort-descending'}
              size={24}
              color={primary}
            />
          </TouchableOpacity>
        </View>
      )}

      {!onPlaybackActionChange && (resumeProgress?.currentTime != null ||
        filteredAndSortedEpisodes.length > 0 ||
        filteredAndSortedDirectLinks.length > 0) ? (
        <View className="mt-3 mb-2">
          <TouchableOpacity
            onPress={handleResume}
            className="bg-tertiary/60 rounded-md px-3 py-2 flex-row items-center justify-between">
            <View className="flex-row items-center gap-2">
              <MaterialCommunityIcons
                name="play-circle"
                size={20}
                color={primary}
              />
              <Text className="text-white font-semibold">
                {playbackSelection.playFromBeginning
                  ? t('Play from beginning')
                  : canResumePlayback ? t('Resume') : t('Play')}
              </Text>
              {resumeEpisodeLabel ? (
                <Text className="text-white/80 text-xs">
                  {`- ${resumeEpisodeLabel}`}
                </Text>
              ) : null}
            </View>
            <Text className="text-white/80 text-xs">
              {playbackSelection.resetPlayback ||
              (playbackSelection.target &&
              playbackSelection.target.link !== resumeProgress?.episodeLink)
                ? null
                : formatResumeTime(resumeProgress?.currentTime ?? 0)}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Episode/Direct Links List */}
      <View className="flex-row flex-wrap justify-center gap-x-2 gap-y-2 mt-5">
        {/* Episodes List */}
        {filteredAndSortedEpisodes.length > 0 && (
          <FlatList
            key={`episodes-${tabletColumns}`}
            numColumns={tabletColumns}
            columnWrapperStyle={tabletColumns > 1 ? {gap: 24} : undefined}
            scrollEnabled={false}
            data={filteredAndSortedEpisodes}
            keyExtractor={(item, index) => `episode-${item.link}-${index}`}
            renderItem={renderEpisodeCell}
            initialNumToRender={6}
            maxToRenderPerBatch={6}
            windowSize={10}
            removeClippedSubviews={true}
          />
        )}

        {/* Direct Links List */}
        {filteredAndSortedDirectLinks.length > 0 && (
          <View className="w-full justify-center items-center gap-y-2 mt-5 p-2">
            <FlatList
              scrollEnabled={false}
              data={filteredAndSortedDirectLinks}
              keyExtractor={(item, index) => `direct-${item.link}-${index}`}
              renderItem={renderDirectLinkItem}
              initialNumToRender={6}
              maxToRenderPerBatch={6}
              windowSize={10}
              removeClippedSubviews={true}
            />
          </View>
        )}

        {/* No Content Available */}
        {filteredAndSortedEpisodes.length === 0 &&
          filteredAndSortedDirectLinks.length === 0 && (
            <View accessibilityLiveRegion="polite" style={{width: '100%', minHeight: 100, alignItems: 'center', justifyContent: 'center', padding: 16}}>
              <Text className="text-white text-lg font-semibold text-center">
                {searchText.trim() ? t('No matching episodes') : noContentMessage}
              </Text>
              {activeSeasonValue?.availabilityStatus === 'upcoming' &&
              upcomingMessage ? (
                <Text className="text-white/80 text-sm text-center mt-1">
                  {upcomingMessage}
                </Text>
              ) : null}
            </View>
          )}
      </View>

      {/* VLC Loading Indicator */}
      {vlcLoading && (
        <View className="absolute top-0 left-0 w-full h-full bg-black/60 bg-opacity-50 justify-center items-center">
          <Animated.View style={[vlcLoadingAnimatedStyle]}>
            <MaterialCommunityIcons name="vlc" size={70} color={primary} />
          </Animated.View>
          <Text className="text-white text-lg font-semibold mt-2">
            {t('Loading available servers...')}
          </Text>
        </View>
      )}

      {/* Server Selection Modal */}
      <Modal
        animationType="slide"
        transparent={true}
        visible={showServerModal}
        onRequestClose={() => setShowServerModal(false)}>
        <Pressable
          onPress={() => setShowServerModal(false)}
          className="flex-1 justify-center items-center bg-black/80">
          <View className="bg-tertiary rounded-xl p-4 w-[90%] max-w-[350px]">
            <Text className="text-white text-xl font-bold mb-2 text-center">
              {t('Select External Player Server')}
            </Text>
            <Text className="text-white text-sm mb-4 text-center opacity-70">
              {t('{{count}} servers available', {
                count: externalPlayerStreams.length,
              })}
            </Text>

            {isLoadingStreams ? (
              <ActivityIndicator size="large" color={primary} />
            ) : (
              <>
                <ScrollView style={{maxHeight: 300}}>
                  {externalPlayerStreams.map((item, index) =>
                    renderServerItem(item, index),
                  )}
                  {externalPlayerStreams.length === 0 && (
                    <Text className="text-white text-center p-4">
                      {t('No servers available')}
                    </Text>
                  )}
                </ScrollView>

                <TouchableOpacity
                  className="mt-4 bg-black/30 py-2 rounded-md"
                  onPress={() => setShowServerModal(false)}>
                  <Text className="text-white text-center font-bold">
                    {t('Cancel')}
                  </Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </Pressable>
      </Modal>

      {/* Sticky Menu Modal */}
      <VegaModal
        animationType="fade"
        visible={stickyMenu.active}
        transparent={true}
        onRequestClose={() => setStickyMenu({active: false})}>
        <View className="flex-1 justify-end">
          <Pressable
            className="absolute inset-0 bg-black/60"
            onPress={() => setStickyMenu({active: false})}
          />
          <View
            className="w-full rounded-t-3xl bg-quaternary px-5 pt-3"
            style={{paddingBottom: Math.max(insets.bottom, 20)}}>
            <View className="h-1 w-10 self-center rounded-full bg-white/40 mb-5" />
            <View className="flex-row items-start justify-between mb-4">
              <View className="flex-1 pr-4">
                <Text className="text-white text-lg font-bold" numberOfLines={2}>
                  {selectedMenuNumber != null
                    ? `${t('Episode {{number}}', {number: selectedMenuNumber})} · ${selectedMenuTitle || t('Episode actions')}`
                    : selectedMenuTitle || t('Episode actions')}
                </Text>
                <Text className="text-white/60 mt-1" numberOfLines={1}>
                  {activeSeasonValue?.displayTitle || activeSeasonValue?.title}
                </Text>
              </View>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t('Close')}
                onPress={() => setStickyMenu({active: false})}
                className="p-2">
                <Ionicons name="close" size={24} color="white" />
              </TouchableOpacity>
            </View>
            {getEpisodeProgressPercent(routeParams.link, stickyMenu.link || '') >= WATCH_COMPLETION_PERCENT ? (
              <TouchableOpacity
                className="flex-row items-center min-h-16 border-t border-white/10"
                onPress={markAsUnwatched}>
                <Ionicons name="checkmark-done" size={25} color={primary} />
                <Text className="text-white text-base ml-4">{t('Marked as Unwatched')}</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                className="flex-row items-center min-h-16 border-t border-white/10"
                onPress={markAsWatched}>
                <Ionicons name="checkmark" size={25} color={primary} />
                <Text className="text-white text-base ml-4">{t('Mark as Watched')}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              className="flex-row items-center min-h-20 border-t border-white/10"
              onPress={markWatchedThroughEpisode}>
              <Ionicons name="checkmark-done-outline" size={25} color={primary} />
              <View className="ml-4 flex-1">
                <Text className="text-white text-base">{t('Mark watched through this episode')}</Text>
                <Text className="text-white/60 text-sm mt-1">{t('Includes previous seasons')}</Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              className="flex-row items-center min-h-16 border-t border-white/10"
              onPress={handleStickyMenuExternalPlayer}>
              <Feather name="external-link" size={24} color={primary} />
              <Text className="text-white text-base ml-4">{t('External Player')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </VegaModal>
    </View>
  );
};

export default React.memo(SeasonList);
