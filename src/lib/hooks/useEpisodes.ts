import {queryOptions, useQuery} from '@tanstack/react-query';
import {queryClient} from '../client';
import {useCallback, useSyncExternalStore} from 'react';
import {providerManager} from '../services/ProviderManager';
import {cacheStorage} from '../storage';
import {providerKvStorage} from '../storage/StorageService';
import {getProviderKvKey, subscribeProviderKvKey} from '../providers/providerKvStore';
import {EpisodeLink, Info} from '../providers/types';
import {extensionManager} from '../services';
import i18n from '../../i18n';
import {
  buildProviderCacheKey,
  getProviderCacheScope,
} from '../utils/providerCacheScope';
import {
  readPersistedCache,
  writePersistedCache,
} from '../utils/persistedCache';
import {perfTrace} from '../utils/perfTrace';
import {
  markMetadataChecked,
  readMetadata,
  removeMetadata,
  writeMetadata,
} from '../storage/MetadataDatabase';
import {getMetadataCheckInterval} from '../services/metadataRefreshPolicy';
import {reconcileEpisodes} from '../services/episodeReconciliation';
import {
  episodeIdentity,
  streamCenterEpisodesOrigin,
  unwrapStreamCenterEpisodes,
  wrapStreamCenterEpisodes,
} from '../services/streamCenterMetadata';
import {
  markSharedAnimeEpisodesChecked,
  readSharedAnimeEpisodes,
  writeSharedAnimeEpisodes,
} from '../services/animeMetadataSharing';

const EPISODES_STALE_MS = 4 * 60 * 60 * 1000;
const STREAMING_CATALOG_ACTIVE_KEY = 'streamingunity-catalog-v1:active';

function readCatalogRevision(key?: string): string | undefined {
  const revision = key && providerKvStorage.getObject<{revision?: string}>(key)?.revision;
  return revision && /^[a-f0-9]{64}$/.test(revision) ? revision : undefined;
}

function getEpisodeCatalogKey(providerValue: string, episodesLink?: string) {
  const origin = providerValue === 'streamcenter' && episodesLink
    ? streamCenterEpisodesOrigin(episodesLink)
    : undefined;
  return episodesLink && (
    providerValue === 'streamingunity' || origin?.source === 'streamingunity'
  )
    ? getProviderKvKey(providerValue, STREAMING_CATALOG_ACTIVE_KEY,
        extensionManager.getProviderModules(providerValue)?.sourceAuthor)
    : undefined;
}

const episodeQueryOptions = (
  episodesLink: string | undefined,
  providerValue: string,
  enabled: boolean,
  contentInfo?: Info,
  catalogKey?: string,
  catalogRevision?: string,
  silent = false,
) => {
  const providerCacheScope = getProviderCacheScope(providerValue);
  const providerModule = extensionManager.getProviderModules(providerValue);
  const providerVersion = providerModule?.version || '';
  const origin =
    providerValue === 'streamcenter' && episodesLink
      ? streamCenterEpisodesOrigin(episodesLink)
      : undefined;
  const getRevision = () => readCatalogRevision(catalogKey);
  const requestOptions = silent ? {silent: true} : {};
  const isIncrementalProvider =
    providerValue === 'animeunity' ||
    providerValue === 'streamingunity' ||
    !!origin;
  const episodeKey = origin ? episodeIdentity : (link: string) => link;
  const readDurableEpisodes = () => {
    const own = readSharedAnimeEpisodes(providerValue, episodesLink || '');
    if (!origin || origin.source === 'animeunity') {return own;}
    const source = readMetadata<EpisodeLink[]>(
      'episodes',
      origin.source,
      origin.data.url,
    );
    if (catalogRevision && own?.catalogRevision === catalogRevision &&
        source?.catalogRevision !== catalogRevision) {
      return own;
    }
    if (catalogRevision && source?.catalogRevision === catalogRevision &&
        own?.catalogRevision !== catalogRevision) {
      return {...source, value: wrapStreamCenterEpisodes(source.value, origin)};
    }
    return source && (!own || source.updatedAt > own.updatedAt)
      ? {...source, value: wrapStreamCenterEpisodes(source.value, origin)}
      : own;
  };
  const installedRecord = readMetadata<EpisodeLink[]>(
    'episodes',
    providerValue,
    episodesLink || '',
  );
  const providerUpdated =
    !!installedRecord && installedRecord.providerVersion !== providerVersion;
  const saveEpisodes = (episodes: EpisodeLink[], revision?: string) => {
    if (!episodesLink) {return;}
    writeSharedAnimeEpisodes(providerValue, episodesLink, episodes, providerVersion, revision);
    if (origin?.source === 'streamingunity') {
      const sourceModule = extensionManager.getProviderModules(origin.source);
      const sourceRevision = readCatalogRevision(
        getProviderKvKey(origin.source, STREAMING_CATALOG_ACTIVE_KEY, sourceModule?.sourceAuthor),
      );
      if (sourceRevision && sourceRevision !== revision) {return;}
      writeMetadata(
        'episodes',
        origin.source,
        origin.data.url,
        unwrapStreamCenterEpisodes(episodes),
        sourceModule?.version || '',
        revision,
      );
    }
  };
  const episodesCacheKey = episodesLink
    ? buildProviderCacheKey('episodes', providerValue, episodesLink)
    : '';
  return queryOptions<EpisodeLink[], Error>({
    queryKey: [
      'episodes',
      episodesLink,
      providerValue,
      providerCacheScope,
      ...(catalogKey ? [catalogRevision] : []),
    ],
    queryFn: async () => {
      if (!episodesLink || !providerValue || !enabled) {
        return [];
      }

      console.log('Fetching episodes for:', episodesLink);

      // Check if provider has episodes module
      const hasEpisodesModule =
        extensionManager.getProviderModules(providerValue)?.modules.episodes;

      console.log('Has episodes module:', !!hasEpisodesModule);

      if (!hasEpisodesModule) {
        return [];
      }

      const durable = readDurableEpisodes();
      const catalogUpdated = !!catalogRevision && durable?.catalogRevision !== catalogRevision;
      if (catalogUpdated && durable) {
        const detailed = await providerManager.getEpisodes({url: episodesLink, providerValue, ...requestOptions});
        if (getRevision() !== catalogRevision) {
          return durable.value;
        }
        if (!detailed.length) {
          throw new Error('Incomplete refreshed episode list');
        }
        // The snapshot changed, so replace metadata for existing IDs too.
        // Keep the same two checks before removing missing episodes.
        const priorMissing = readMetadata<string[]>('episodeMissing', providerValue, episodesLink)?.value || [];
        const reconciled = reconcileEpisodes(durable.value, detailed, priorMissing, episodeKey);
        if (reconciled.missing.length) {
          writeMetadata('episodeMissing', providerValue, episodesLink, reconciled.missing);
        } else {
          removeMetadata('episodeMissing', providerValue, episodesLink);
        }
        const refreshed = new Map(detailed.map(episode => [episodeKey(episode.link), episode]));
        const episodes = reconciled.episodes.map(episode => refreshed.get(episodeKey(episode.link)) || episode);
        writePersistedCache(cacheStorage, episodesCacheKey, episodes);
        saveEpisodes(episodes, catalogRevision);
        return episodes;
      }
      if (isIncrementalProvider && durable && !providerUpdated) {
        const inventory = await providerManager.getEpisodeInventory({
          url: episodesLink,
          providerValue,
        });
        if (getRevision() !== catalogRevision) {
          return durable.value;
        }
        if (inventory?.complete) {
          const priorMissing =
            readMetadata<string[]>(
              'episodeMissing',
              providerValue,
              episodesLink,
            )?.value || [];
          const reconciliation = reconcileEpisodes(
            durable.value,
            inventory.episodes,
            priorMissing,
            episodeKey,
          );
          if (reconciliation.missing.length > 0) {
            writeMetadata(
              'episodeMissing',
              providerValue,
              episodesLink,
              reconciliation.missing,
            );
          } else {
            removeMetadata('episodeMissing', providerValue, episodesLink);
          }

          if (
            reconciliation.added.length === 0 &&
            reconciliation.confirmedRemoved.length === 0 &&
            !reconciliation.audioChanged
          ) {
            markSharedAnimeEpisodesChecked(providerValue, episodesLink, providerVersion);
            if (origin) {
              if (origin.source === 'streamingunity') {
                markMetadataChecked(
                  'episodes', origin.source, origin.data.url,
                  extensionManager.getProviderModules(origin.source)?.version || '',
                );
              }
              if (
                !readMetadata<EpisodeLink[]>(
                  'episodes',
                  providerValue,
                  episodesLink,
                ) ||
                (origin.source === 'animeunity' &&
                  !readMetadata<EpisodeLink[]>(
                    'episodes', 'animeunity', origin.data.url,
                  ))
              ) {
                saveEpisodes(durable.value, durable.catalogRevision);
              }
            }
            return durable.value;
          }

          let nextEpisodes = reconciliation.episodes;
          if (reconciliation.added.length > 0) {
            const detailed = await providerManager.getEpisodes({
              url: episodesLink,
              providerValue,
              knownEpisodes: durable.value,
              ...requestOptions,
            });
            const detailsByLink = new Map(
              detailed.map(episode => [episodeKey(episode.link), episode]),
            );
            if (
              reconciliation.added.some(link => !detailsByLink.has(link))
            ) {
              throw new Error('Incomplete enriched episode response');
            }
            if (getRevision() !== catalogRevision) {
              return durable.value;
            }
            nextEpisodes = nextEpisodes.map(
              episode =>
                detailsByLink.get(episodeKey(episode.link)) || episode,
            );
          }
          writePersistedCache(cacheStorage, episodesCacheKey, nextEpisodes);
          saveEpisodes(nextEpisodes, durable.catalogRevision);
          return nextEpisodes;
        }
      }

      const episodes = await providerManager.getEpisodes({
        url: episodesLink,
        providerValue: providerValue,
        ...requestOptions,
      });

      // Cache successful responses
      if (episodes && episodes.length > 0 && episodesCacheKey && getRevision() === catalogRevision) {
        writePersistedCache(cacheStorage, episodesCacheKey, episodes);
        saveEpisodes(episodes, catalogRevision);
      }

      return episodes || [];
    },
    enabled: enabled && !!episodesLink && !!providerValue,
    staleTime: isIncrementalProvider
      ? providerUpdated
        ? 0
        : getMetadataCheckInterval(origin?.source || providerValue, contentInfo)
      : EPISODES_STALE_MS,
    gcTime: 60 * 60 * 1000, // 1 hour (was cacheTime)
    retry: (failureCount, _error) => {
      // Don't retry on provider/network errors
      if (failureCount >= 2) {
        return false;
      }
      return true;
    },
    retryDelay: attemptIndex => Math.min(1000 * 2 ** attemptIndex, 30000),
    // Use cached data as initial data
    initialData: () => {
      if (!episodesLink) {
        return undefined;
      }

      const durable = readDurableEpisodes();
      const cached = durable
        ? undefined
        : readPersistedCache<EpisodeLink[]>(cacheStorage, episodesCacheKey);
      perfTrace('episodes_cache', {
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
      episodesCacheKey
        ? (() => {
            const durable = readDurableEpisodes();
            if (durable) {
              return (!catalogRevision || durable.catalogRevision === catalogRevision) &&
                (origin || durable.providerVersion === providerVersion)
                ? durable.checkedAt
                : 0;
            }
            return isIncrementalProvider
              ? 0
              : readPersistedCache<EpisodeLink[]>(
                  cacheStorage,
                  episodesCacheKey,
                )?.updatedAt;
          })()
        : undefined,
    // Prevent background refetches unless data is stale
    refetchOnMount: true,
    refetchOnWindowFocus: false,
    refetchOnReconnect: 'always',
  });
};

export const useEpisodes = (
  episodesLink: string | undefined,
  providerValue: string,
  enabled = true,
  contentInfo?: Info,
) => {
  const catalogKey = getEpisodeCatalogKey(providerValue, episodesLink);
  const subscribe = useCallback(
    (listener: () => void) => catalogKey && enabled
      ? subscribeProviderKvKey(catalogKey, listener)
      : () => {},
    [catalogKey, enabled],
  );
  const getRevision = useCallback(() => readCatalogRevision(catalogKey), [catalogKey]);
  const catalogRevision = useSyncExternalStore(subscribe, getRevision);
  return useQuery(episodeQueryOptions(
    episodesLink, providerValue, enabled, contentInfo, catalogKey, catalogRevision,
  ));
};

export const loadSeasonEpisodes = (episodesLink: string, providerValue: string, contentInfo?: Info) => {
  const catalogKey = getEpisodeCatalogKey(providerValue, episodesLink);
  return queryClient.fetchQuery(episodeQueryOptions(
    episodesLink, providerValue, true, contentInfo, catalogKey,
    readCatalogRevision(catalogKey), true,
  ));
};

// Hook for managing streams for external player
export const useStreamData = () => {
  const fetchStreams = async (
    link: string,
    type: string,
    providerValue: string,
  ) => {
    const controller = new AbortController();

    try {
      const stream = await providerManager.getStream({
        link,
        type,
        signal: controller.signal,
        providerValue,
      });

      return stream || [];
    } catch (error) {
      console.error('Error fetching streams:', error);
      const errorMessage =
        error instanceof Error && error.message
          ? error.message
          : i18n.t('Failed to fetch streams');
      throw new Error(errorMessage);
    }
  };

  return {fetchStreams};
};
