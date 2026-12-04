import type {EpisodeLink, Link} from '../providers/types';
import {readMetadata, writeMetadata} from '../storage/MetadataDatabase';
import {getSeriesCatalog, type SeriesCatalogEpisode} from '../storage/SeriesCompletionStorage';
import {getEpisodesThroughTarget} from '../utils/episodesThroughTarget';
import {getProviderCacheScope} from '../utils/providerCacheScope';
import {startPerfSpan} from '../utils/perfTrace';
import {providerManager} from './ProviderManager';

type Options = {
  contentLink: string;
  providerValue: string;
  groups: Link[];
  activeSeasonLink?: string;
  activeEpisodes?: EpisodeLink[];
  targetLink: string;
};

type ResolvedMarkThrough = {
  episodes: SeriesCatalogEpisode[];
  completeCatalog?: SeriesCatalogEpisode[];
};

const isUsableInventory = (episodes: unknown): episodes is EpisodeLink[] =>
  Array.isArray(episodes) &&
  episodes.length > 0 &&
  episodes.every(episode => typeof episode?.link === 'string' && !!episode.link.trim());

const INVENTORY_MAX_AGE_MS = 15 * 60 * 1000;
const MIN_MISSING_SEASONS_TO_PREFETCH = 4;

type SeasonInventories = Map<string, EpisodeLink[]>;
type InventoryRequest = {result: Promise<SeasonInventories>; useInForeground: () => void};
const pendingInventories = new Map<string, InventoryRequest>();
let prefetchRunning = false;

const readInventory = (provider: string, scope: string, url: string) => {
  const record = readMetadata<EpisodeLink[]>('episodeInventory', provider, url);
  if (record?.providerVersion === scope &&
      Date.now() - record.updatedAt < INVENTORY_MAX_AGE_MS &&
      isUsableInventory(record.value)) {
    return record.value;
  }
};

const rememberInventory = (provider: string, scope: string, url: string, episodes: EpisodeLink[]) => {
  // Keep only the fields used for ordering and identifying watched episodes.
  const inventory = episodes.map(({link, title, episodeNumber, seasonNumber}) =>
    ({link, title, episodeNumber, seasonNumber}));
  writeMetadata('episodeInventory', provider, url, inventory, scope);
};

const loadSeriesInventories = async (
  providerValue: string, scope: string, urls: Set<string>, backgroundSignal?: AbortSignal,
): Promise<SeasonInventories> => {
  if (backgroundSignal?.aborted) {return new Map();}
  const key = (url: string) => JSON.stringify([scope, url]);
  const requests = new Map<string, Promise<SeasonInventories>>();
  const missing = new Set<string>();
  for (const url of urls) {
    const pending = pendingInventories.get(key(url));
    if (pending) {
      if (!backgroundSignal) {pending.useInForeground();}
      requests.set(url, pending.result);
    } else {
      missing.add(url);
    }
  }
  if (missing.size > 1) {
    const controller = backgroundSignal && new AbortController();
    let neededInForeground = false;
    const release = () => {
      for (const url of missing) {
        const id = key(url);
        if (pendingInventories.get(id) === entry) {pendingInventories.delete(id);}
      }
    };
    const cancel = () => {
      if (neededInForeground) {return;}
      release();
      controller?.abort();
    };
    const result = providerManager.getSeriesEpisodeInventory({
      urls: [...missing], providerValue,
      ...(controller && {signal: controller.signal}),
    }).then(inventory => {
      const byUrl: SeasonInventories = new Map();
      if (!controller?.signal.aborted &&
          inventory?.complete === true && Array.isArray(inventory.seasons) &&
          inventory.seasons.length === missing.size) {
        for (const season of inventory.seasons) {
          if (!missing.has(season?.url) || byUrl.has(season.url) ||
              !isUsableInventory(season.episodes)) {
            return new Map<string, EpisodeLink[]>();
          }
          byUrl.set(season.url, season.episodes);
        }
        for (const [url, episodes] of byUrl) {
          rememberInventory(providerValue, scope, url, episodes);
        }
      }
      return byUrl;
    }).catch(() => new Map<string, EpisodeLink[]>()).finally(() => {
      backgroundSignal?.removeEventListener('abort', cancel);
      release();
    });
    const entry: InventoryRequest = {
      result,
      useInForeground: () => {neededInForeground = true;},
    };
    for (const url of missing) {
      pendingInventories.set(key(url), entry);
      requests.set(url, result);
    }
    backgroundSignal?.addEventListener('abort', cancel, {once: true});
  }
  const result: SeasonInventories = new Map();
  await Promise.all([...requests].map(async ([url, request]) => {
    const episodes = (await request).get(url);
    if (episodes) {result.set(url, episodes);}
  }));
  return result;
};

const canMarkGroup = (group: Link): boolean =>
  group.availabilityStatus !== 'upcoming' && group.seasonNumber !== 0;

/** Speculatively fetch identifiers only where the provider supports a batch. */
export const prefetchMarkThroughInventory = async ({
  contentLink, providerValue, groups, activeSeasonNumber, activeSeasonLink, signal,
}: Omit<Options, 'targetLink' | 'activeEpisodes'> & {
  activeSeasonNumber: number; signal?: AbortSignal;
}): Promise<void> => {
  if (prefetchRunning || signal?.aborted) {return;}
  const urls = new Set<string>();
  for (const group of groups) {
    if (canMarkGroup(group) && group.seasonNumber != null &&
        group.seasonNumber < activeSeasonNumber &&
        group.episodesLink && group.episodesLink !== activeSeasonLink) {
      urls.add(group.episodesLink);
    }
  }
  if (urls.size < MIN_MISSING_SEASONS_TO_PREFETCH) {return;}
  const catalog = getSeriesCatalog(contentLink);
  if (catalog?.complete) {
    for (const episode of catalog.episodes || []) {
      if (episode.seasonEpisodesLink) {urls.delete(episode.seasonEpisodesLink);}
    }
  }
  if (urls.size < MIN_MISSING_SEASONS_TO_PREFETCH) {return;}

  const scope = getProviderCacheScope(providerValue);
  for (const url of urls) {
    if (readMetadata<EpisodeLink[]>('episodes', providerValue, url)?.value?.length ||
        readInventory(providerValue, scope, url)) {
      urls.delete(url);
    }
  }
  if (urls.size < MIN_MISSING_SEASONS_TO_PREFETCH) {return;}
  prefetchRunning = true;
  const finish = startPerfSpan('episodes.mark_through.prefetch', {provider: providerValue, groups: urls.size});
  try {
    const inventories = await loadSeriesInventories(providerValue, scope, urls, signal);
    finish(inventories.size === urls.size ? 'ready' : signal?.aborted ? 'cancelled' : 'unavailable');
  } finally {
    prefetchRunning = false;
  }
};

/** Resolve only the seasons needed for this action; never save a partial series catalog. */
export const resolveEpisodesThroughTarget = async ({
  contentLink, providerValue, groups, activeSeasonLink, activeEpisodes, targetLink,
}: Options): Promise<ResolvedMarkThrough | null> => {
  const available = groups.filter(canMarkGroup);
  const targetGroup = available.find(group =>
    group.directLinks?.some(episode => episode.link === targetLink) ||
    (group.episodesLink === activeSeasonLink &&
      activeEpisodes?.some(episode => episode.link === targetLink)));
  if (!targetGroup) {
    return null;
  }

  const targetSeason = targetGroup.seasonNumber;
  const required = targetSeason != null && available.every(group => group.seasonNumber != null)
    ? available.filter(group => group.seasonNumber! <= targetSeason)
    : available;
  const cachedCatalog = getSeriesCatalog(contentLink);
  const cachedLinks = new Set(cachedCatalog?.episodes?.map(episode => episode.link));
  const cachedSeasons = new Set(cachedCatalog?.episodes?.map(episode => episode.seasonEpisodesLink));
  const catalogCoversRequired = required.every(group => group.episodesLink
    ? cachedSeasons.has(group.episodesLink)
    : group.directLinks?.every(episode => cachedLinks.has(episode.link)));
  if (cachedCatalog?.complete && cachedLinks.has(targetLink) && catalogCoversRequired) {
    const resolved = getEpisodesThroughTarget(cachedCatalog, targetLink);
    if (resolved) {
      return {episodes: resolved};
    }
  }

  const localEpisodes = new Map<string, EpisodeLink[]>();
  const missing = new Set<string>();
  const providerScope = getProviderCacheScope(providerValue);
  for (const {episodesLink: url} of required) {
    if (!url || localEpisodes.has(url) || missing.has(url)) {
      continue;
    }
    const cached = url === activeSeasonLink && activeEpisodes?.length
      ? activeEpisodes
      : readMetadata<EpisodeLink[]>('episodes', providerValue, url)?.value;
    if (cached?.length) {
      localEpisodes.set(url, cached);
      continue;
    }
    const inventory = readInventory(providerValue, providerScope, url);
    if (inventory) {
      localEpisodes.set(url, inventory);
      continue;
    }
    missing.add(url);
  }
  if (missing.size) {
    const inventories = await loadSeriesInventories(providerValue, providerScope, missing);
    for (const [url, episodes] of inventories) {
      localEpisodes.set(url, episodes);
    }
  }

  const catalogEntries = (group: Link, episodes: EpisodeLink[]): SeriesCatalogEpisode[] =>
    episodes.filter(episode => !!episode.link).map(episode => ({
      link: episode.link,
      title: episode.title,
      episodeNumber: episode.episodeNumber,
      seasonNumber: episode.seasonNumber ?? group.seasonNumber,
      seasonEpisodesLink: group.episodesLink,
    }));

  const loadGroup = async (group: Link): Promise<SeriesCatalogEpisode[]> => {
    let episodes: EpisodeLink[] = [];
    if (group.episodesLink === activeSeasonLink && activeEpisodes?.length) {
      episodes = activeEpisodes;
    } else if (group.episodesLink) {
      const cached = localEpisodes.get(group.episodesLink) ??
        readMetadata<EpisodeLink[]>('episodes', providerValue, group.episodesLink)?.value;
      if (cached?.length) {
        episodes = cached;
      } else {
        const url = group.episodesLink;
        const inventory = await providerManager.getEpisodeInventory({url, providerValue})
          .catch(() => undefined);
        if (inventory?.complete === true && isUsableInventory(inventory.episodes)) {
          episodes = inventory.episodes;
          rememberInventory(providerValue, providerScope, url, episodes);
        } else {
          episodes = await providerManager.getEpisodes({url, providerValue, silent: true});
          if (episodes.length) {
            writeMetadata('episodes', providerValue, url, episodes);
          }
        }
      }
    }
    if (!episodes.length) {
      episodes = group.directLinks || [];
    }
    if (!episodes.some(episode => !!episode.link)) {
      throw new Error('Season episodes unavailable');
    }
    return catalogEntries(group, episodes);
  };
  const groupEpisodes: SeriesCatalogEpisode[][] = [];
  for (let index = 0; index < required.length; index += 3) {
    groupEpisodes.push(...await Promise.all(required.slice(index, index + 3).map(loadGroup)));
  }
  const episodes = groupEpisodes.flat();
  const selected = getEpisodesThroughTarget({
    episodeLinks: episodes.map(episode => episode.link),
    episodes,
    complete: true,
    fullyWatched: false,
    updatedAt: Date.now(),
  }, targetLink);
  if (!selected) {return null;}
  if (required.length !== available.length) {return {episodes: selected};}

  // Specials are not marked by this action. They still count toward a complete
  // catalog, so include them only when their episode list is already available.
  const completeCatalog: SeriesCatalogEpisode[] = [];
  let regularIndex = 0;
  for (const group of groups) {
    if (group.availabilityStatus === 'upcoming') {continue;}
    if (group.seasonNumber !== 0) {
      for (const episode of groupEpisodes[regularIndex++]) {completeCatalog.push(episode);}
      continue;
    }
    const specialEpisodes = group.episodesLink
      ? readMetadata<EpisodeLink[]>('episodes', providerValue, group.episodesLink)?.value
      : group.directLinks;
    if (!isUsableInventory(specialEpisodes)) {return {episodes: selected};}
    for (const episode of catalogEntries(group, specialEpisodes)) {completeCatalog.push(episode);}
  }
  return {episodes: selected, completeCatalog};
};
