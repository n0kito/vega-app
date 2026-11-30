import {useQuery} from '@tanstack/react-query';
import {useState, useEffect, useCallback, useMemo, useRef} from 'react';
import {Platform, ToastAndroid} from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import {providerManager} from '../services/ProviderManager';
import {settingsStorage} from '../storage';
import {ifExists} from '../file/ifExists';
import {Stream} from '../providers/types';
import i18n from '../../i18n';
import {getProviderCacheScope} from '../utils/providerCacheScope';

interface UseStreamOptions {
  activeEpisode: any;
  routeParams: any;
  provider: string;
  enabled?: boolean;
}

type SubtitleTrack = {
  title?: string;
  language?: string;
  type?: string;
  uri?: string;
  inlineVtt?: string;
  headers?: Record<string, string>;
};

export const isVidSrcPkStream = (stream?: Stream) =>
  stream?.server === 'VidSrc.pk' && stream.type === 'm3u8';

const EMPTY_STREAMS: Stream[] = [];

const SUBTITLE_CACHE_DIR = FileSystem.cacheDirectory
  ? `${FileSystem.cacheDirectory}subtitles/`
  : null;

const ensureSubtitleCacheDir = async (): Promise<string | null> => {
  if (!SUBTITLE_CACHE_DIR) {
    console.log('[subs] cache directory not available');
    return null;
  }
  const info = await FileSystem.getInfoAsync(SUBTITLE_CACHE_DIR);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(SUBTITLE_CACHE_DIR, {
      intermediates: true,
    });
    console.log('[subs] created cache directory', SUBTITLE_CACHE_DIR);
  } else {
    console.log('[subs] cache directory exists', SUBTITLE_CACHE_DIR);
  }
  return SUBTITLE_CACHE_DIR;
};

const isRemoteSubtitleUri = (uri: string): boolean => {
  return /^https?:\/\//i.test(uri);
};

const extractSubtitleExtension = (uri: string): string => {
  const clean = uri.split('?')[0]?.split('#')[0] || '';
  const match = clean.match(/\.(vtt|srt|ttml)$/i);
  if (match) {
    return match[1].toLowerCase();
  }
  return 'vtt';
};

const hashString = (value: string): string => {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) % 4294967296;
  }
  return Math.abs(hash).toString(16);
};

const getFileInfoSize = (
  info: Awaited<ReturnType<typeof FileSystem.getInfoAsync>>,
): number => {
  if (!('size' in info)) {
    return 0;
  }
  const size = info.size;
  return typeof size === 'number' && Number.isFinite(size) ? size : 0;
};

const normalizeSubtitleHeaders = (
  headers?: Record<string, string>,
): Record<string, string> | undefined => {
  if (!headers || typeof headers !== 'object') {
    return undefined;
  }
  const entries = Object.entries(headers).filter(
    ([key, value]) => key && value != null && value !== '',
  );
  if (entries.length === 0) {
    return undefined;
  }
  return entries.reduce<Record<string, string>>((acc, [key, value]) => {
    acc[key] = String(value);
    return acc;
  }, {});
};

const resolveSubtitleTrack = async (
  track: SubtitleTrack,
  cacheDir: string | null,
): Promise<SubtitleTrack> => {
  const uri = typeof track.uri === 'string' ? track.uri.trim() : '';
  const inlineVtt = track.inlineVtt;
  if (
    cacheDir &&
    typeof inlineVtt === 'string' &&
    inlineVtt.length <= 512 * 1024 &&
    /^WEBVTT\b/.test(inlineVtt.trimStart())
  ) {
    const fileUri = `${cacheDir}${hashString(inlineVtt)}-inline.vtt`;
    try {
      const info = await FileSystem.getInfoAsync(fileUri);
      if (!info.exists || getFileInfoSize(info) <= 0) {
        await FileSystem.writeAsStringAsync(fileUri, inlineVtt);
      }
      return {...track, uri: fileUri, headers: undefined};
    } catch {
      return {...track, uri: undefined, headers: undefined};
    }
  }
  console.log('[subs] track input', {
    title: track.title,
    language: track.language,
    type: track.type,
    uri,
    hasHeaders: !!track.headers,
  });
  if (!uri || !isRemoteSubtitleUri(uri)) {
    console.log('[subs] non-remote subtitle uri, skip download', uri);
    return {...track, headers: undefined};
  }
  if (!cacheDir) {
    console.log('[subs] no cache directory, using remote uri', uri);
    return {...track, headers: undefined};
  }

  const extension = extractSubtitleExtension(uri);
  const fileName = `${hashString(uri)}.${extension}`;
  const fileUri = `${cacheDir}${fileName}`;
  const headers = normalizeSubtitleHeaders(track.headers);
  console.log('[subs] resolved cache target', {fileUri, extension});

  try {
    const info = await FileSystem.getInfoAsync(fileUri);
    const infoSize = getFileInfoSize(info);
    console.log('[subs] cache info', {exists: info.exists, size: infoSize});
    if (!info.exists || infoSize <= 0) {
      console.log('[subs] downloading subtitle', {
        from: uri,
        to: fileUri,
        hasHeaders: !!headers,
      });
      await FileSystem.downloadAsync(uri, fileUri, {
        headers,
      });
      const downloadedInfo = await FileSystem.getInfoAsync(fileUri);
      const downloadedSize = getFileInfoSize(downloadedInfo);
      console.log('[subs] download result', {
        exists: downloadedInfo.exists,
        size: downloadedSize,
      });
    }
    return {
      ...track,
      uri: fileUri,
      headers: undefined,
    };
  } catch (error) {
    console.log('[subs] download failed', {
      uri,
      message: error instanceof Error ? error.message : String(error),
    });
    return {...track, headers: undefined};
  }
};

const resolveExternalSubtitles = async (
  tracks: SubtitleTrack[],
): Promise<SubtitleTrack[]> => {
  if (!tracks || tracks.length === 0) {
    console.log('[subs] no external subtitles to resolve');
    return [];
  }
  console.log('[subs] resolving external subtitles', {count: tracks.length});
  const cacheDir = await ensureSubtitleCacheDir();
  const resolvedCache = new Map<string, Promise<SubtitleTrack>>();

  const resolveWithCache = (track: SubtitleTrack): Promise<SubtitleTrack> => {
    const uri = typeof track.uri === 'string' ? track.uri.trim() : '';
    const key = uri ? `uri:${uri}` : `track:${Math.random()}`;
    if (!resolvedCache.has(key)) {
      resolvedCache.set(key, resolveSubtitleTrack(track, cacheDir));
    }
    return resolvedCache.get(key) as Promise<SubtitleTrack>;
  };

  const resolved = await Promise.all(tracks.map(resolveWithCache));
  console.log('[subs] resolved external subtitles', {
    count: resolved.length,
  });
  return resolved.filter(track => !!track.uri).map(track => ({
    title: track.title,
    language: track.language,
    type: track.type,
    uri: track.uri,
  }));
};

export const useStream = ({
  activeEpisode,
  routeParams,
  provider,
  enabled = true,
}: UseStreamOptions) => {
  const providerValue = routeParams?.providerValue || provider;
  const providerCacheScope = getProviderCacheScope(providerValue);
  const episodeLink = activeEpisode?.link;
  const contentType = routeParams?.type;
  const contentKey = JSON.stringify([
    episodeLink,
    contentType,
    providerValue,
    providerCacheScope,
    routeParams?.directUrl,
  ]);
  const initializedContent = useRef<string | undefined>(undefined);
  const [selectedStream, setSelectedStream] = useState<Stream>({
    server: '',
    link: '',
    type: '',
  });
  const [subtitleStreams, setSubtitleStreams] = useState(EMPTY_STREAMS);
  const includesVidSrcSubtitles = isVidSrcPkStream(selectedStream);
  const [externalSubs, setExternalSubs] = useState<any[]>([]);

  const {
    data: streamData = EMPTY_STREAMS,
    isLoading,
    isFetching,
    error,
    refetch,
  } = useQuery<Stream[], Error>({
    queryKey: [
      'stream',
      activeEpisode?.link,
      routeParams?.type,
      providerValue,
      providerCacheScope,
      routeParams?.directUrl,
    ],
    queryFn: async ({signal}) => {
      if (!activeEpisode?.link) {
        return [];
      }

      console.log('Fetching stream for:', activeEpisode);

      // Handle direct URL (downloaded content)
      if (routeParams?.directUrl) {
        return [
          {
            server: i18n.t('Downloaded'),
            link: routeParams.directUrl,
            type: 'mp4',
          },
        ];
      }

      // Check for local downloaded file
      if (routeParams?.primaryTitle && routeParams?.secondaryTitle) {
        const file = (
          routeParams.primaryTitle +
          routeParams.secondaryTitle +
          activeEpisode.title
        ).replaceAll(/[^a-zA-Z0-9]/g, '_');

        const exists = await ifExists(file);
        if (exists) {
          return [
            {
              server: i18n.t('Downloaded'),
              link: exists,
              type: 'mp4',
            },
          ];
        }
      }

      // Fetch streams from provider
      const data = await providerManager.getStream({
        link: activeEpisode.link,
        type: routeParams?.type,
        signal,
        providerValue,
      });

      const playableData =
        Platform.OS === 'android'
          ? data
          : data?.filter(
              stream =>
                stream.type !== 'torrent' &&
                !String(stream.link || '').startsWith('magnet:'),
            );

      // Filter out excluded qualities
      const excludedQualities = settingsStorage.getExcludedQualities() || [];
      const filteredQualities = playableData?.filter(
        streamItem => !excludedQualities.includes(streamItem?.quality + 'p'),
      );

      const filteredData =
        filteredQualities?.length > 0 ? filteredQualities : playableData;

      if (!filteredData || filteredData.length === 0) {
        throw new Error(i18n.t('No Streams Available'));
      }

      return filteredData;
    },
    enabled: enabled && !!activeEpisode?.link,
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 30 * 60 * 1000, // 30 minutes
    retry: (failureCount, _error) => {
      if (failureCount >= 2) {
        return false;
      }
      return true;
    },
    retryDelay: attemptIndex => Math.min(1000 * 2 ** attemptIndex, 10000),
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  });

  const resolveVidSrcPlayback = useCallback(
    async (
      stream: Stream,
      signal: AbortSignal,
      previousUrl?: string,
    ): Promise<Stream | undefined> => {
      if (!episodeLink || signal.aborted) {
        return;
      }
      const refreshed = await providerManager.refreshVidSrcPkPlayback({
        stream,
        previousUrl,
        signal,
        providerValue,
      });
      if (signal.aborted) {
        return;
      }
      const isFresh = (candidate?: Stream) =>
        candidate &&
        isVidSrcPkStream(candidate) &&
        candidate.link &&
        candidate.link !== stream.link &&
        candidate.link !== previousUrl;
      if (refreshed !== null) {
        return isFresh(refreshed) ? refreshed : undefined;
      }
      const streams = await providerManager.getStream({
        link: episodeLink,
        type: contentType,
        signal,
        providerValue,
      });
      return signal.aborted ? undefined : streams?.find(isFresh);
    },
    [contentType, episodeLink, providerValue],
  );

  // Refresh the menu without replacing the active source or interrupting playback.
  // A menu refresh must not rebuild an already playing native subtitle source.
  const subtitleSelection = useRef<Stream | undefined>(undefined);
  useEffect(() => {
    if (selectedStream.link && subtitleSelection.current !== selectedStream) {
      subtitleSelection.current = selectedStream;
      setSubtitleStreams(streamData);
    }
  }, [selectedStream, streamData]);

  useEffect(() => {
    if (streamData.length && initializedContent.current !== contentKey) {
      initializedContent.current = contentKey;
      setSelectedStream(streamData[0]);
    }
  }, [contentKey, streamData]);

  useEffect(() => {
    let isActive = true;

    const updateStreams = async () => {
      if (subtitleStreams.length > 0) {
        // Extract external subtitles (preserve stream headers for protected files)
        const subs: SubtitleTrack[] = [];
        const subtitleUris = new Set<string>();
        subtitleStreams.forEach(stream => {
          if (stream?.subtitles?.length && stream.subtitles.length > 0) {
            stream.subtitles.forEach(track => {
              if (
                (track.inlineVtt && !includesVidSrcSubtitles) ||
                subtitleUris.has(track.uri)
              ) {
                return;
              }
              subtitleUris.add(track.uri);
              subs.push({
                ...track,
                title: track.inlineVtt ? `${track.title} (VidSrc.pk)` : track.title,
                headers:
                  stream.headers && typeof stream.headers === 'object'
                    ? stream.headers
                    : undefined,
              });
            });
          }
        });
        console.log('[subs] extracted subtitles from streams', {
          streams: subtitleStreams.length,
          subtitles: subs.length,
        });

        const resolvedSubs = await resolveExternalSubtitles(subs);
        if (isActive) {
          setExternalSubs(resolvedSubs);
        }
        return;
      }

      if (isActive) {
        setExternalSubs([]);
      }
    };

    updateStreams().catch(() => {
      if (isActive) {
        setExternalSubs([]);
      }
    });

    return () => {
      isActive = false;
    };
  }, [includesVidSrcSubtitles, subtitleStreams]);

  // Handle errors
  useEffect(() => {
    if (error && !streamData.length) {
      console.error('Stream fetch error:', error);
      ToastAndroid.show(
        error.message || i18n.t('No stream found, try again later'),
        ToastAndroid.SHORT,
      );
    }
  }, [error, streamData.length]);

  const switchToNextStream = useCallback(() => {
    if (streamData && streamData.length > 0) {
      const currentIndex = streamData.findIndex(stream =>
        stream.link === selectedStream.link ||
        (isVidSrcPkStream(stream) && isVidSrcPkStream(selectedStream)),
      );
      if (currentIndex < streamData.length - 1) {
        setSelectedStream(streamData[currentIndex + 1]);
        ToastAndroid.show(
          i18n.t('Video could not be played, Trying next server'),
          ToastAndroid.SHORT,
        );
        return true;
      }
    }
    return false;
  }, [selectedStream, streamData]);

  return {
    streamData,
    selectedStream,
    setSelectedStream,
    externalSubs,
    hasStreamSubtitles: subtitleStreams.some(stream =>
      stream.subtitles?.some(track => !track.inlineVtt || includesVidSrcSubtitles),
    ),
    setExternalSubs,
    isLoading,
    isFetching,
    error,
    refetch,
    resolveVidSrcPlayback,
    switchToNextStream,
  };
};

// Hook for managing video tracks and settings
export const useVideoSettings = () => {
  const [audioTracks, setAudioTracks] = useState<any[]>([]);
  const [textTracks, setTextTracks] = useState<any[]>([]);
  const [videoTracks, setVideoTracks] = useState<any[]>([]);
  const [loadedVideoSize, setLoadedVideoSize] = useState<{
    width?: number;
    height: number;
  } | null>(null);

  const [selectedAudioTrackIndex, setSelectedAudioTrackIndex] = useState(0);
  const [selectedTextTrackIndex, setSelectedTextTrackIndex] = useState(1000);
  const [selectedQualityIndex, setSelectedQualityIndex] = useState(1000);

  const processAudioTracks = (tracks: any[]) => {
    if (!Array.isArray(tracks)) {
      setAudioTracks([]);
      return;
    }

    const uniqueMap = new Map<string, any>();
    tracks.forEach(track => {
      const key = `${track.type}-${track.title}-${track.language}`;
      const existingTrack = uniqueMap.get(key);

      if (!existingTrack) {
        uniqueMap.set(key, track);
        return;
      }

      if (track.selected && !existingTrack.selected) {
        uniqueMap.set(key, {...existingTrack, ...track, selected: true});
      }
    });

    const uniqueTracks = Array.from(uniqueMap.values());
    const selectedIndex = uniqueTracks.findIndex(track => track.selected);

    setAudioTracks(uniqueTracks);
    if (selectedIndex !== -1) {
      setSelectedAudioTrackIndex(selectedIndex);
    }
  };

  const processVideoTracks = useCallback((tracks: any[]) => {
    if (!Array.isArray(tracks) || tracks.length === 0) {
      setVideoTracks([]);
      return;
    }

    const uniqueMap = new Map<string, any>();
    tracks.forEach((track, index) => {
      const trackIndex = typeof track?.index === 'number' ? track.index : index;
      const key = `${track?.bitrate ?? 'unknown-bitrate'}-${
        track?.height ?? 'unknown-height'
      }`;

      if (!uniqueMap.has(key)) {
        uniqueMap.set(key, {
          ...track,
          index: trackIndex,
        });
      }
    });
    setVideoTracks(Array.from(uniqueMap.values()));
  }, []);

  const handleVideoLoad = useCallback(
    (naturalSize?: {width?: number; height?: number}) => {
      const height = Number(naturalSize?.height);
      if (!Number.isFinite(height) || height <= 0) {
        return;
      }

      const width = Number(naturalSize?.width);
      const nextSize = {
        height,
        ...(Number.isFinite(width) && width > 0 ? {width} : {}),
      };

      setLoadedVideoSize(previous =>
        previous?.height === nextSize.height && previous?.width === nextSize.width
          ? previous
          : nextSize,
      );
    },
    [],
  );

  const resetVideoTracks = useCallback(() => {
    setVideoTracks([]);
    setLoadedVideoSize(null);
  }, []);

  const effectiveVideoTracks = useMemo(() => {
    if (videoTracks.length > 0) {
      return videoTracks;
    }

    if (!loadedVideoSize?.height) {
      return videoTracks;
    }

    return [
      {
        width: loadedVideoSize.width,
        height: loadedVideoSize.height,
        bitrate: 0,
        codecs: '',
        trackId: 'natural-size-fallback',
        index: 0,
        rotation: 0,
        selected: true,
        isNaturalSizeFallback: true,
      },
    ];
  }, [loadedVideoSize, videoTracks]);

  return {
    audioTracks,
    textTracks,
    videoTracks: effectiveVideoTracks,
    selectedAudioTrackIndex,
    selectedTextTrackIndex,
    selectedQualityIndex,
    setAudioTracks,
    setTextTracks,
    setVideoTracks,
    setSelectedAudioTrackIndex,
    setSelectedTextTrackIndex,
    setSelectedQualityIndex,
    processAudioTracks,
    processVideoTracks,
    handleVideoLoad,
    resetVideoTracks,
  };
};
