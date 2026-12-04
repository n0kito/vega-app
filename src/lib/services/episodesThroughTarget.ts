import type {EpisodeLink, Link} from '../providers/types';
import {readMetadata, writeMetadata} from '../storage/MetadataDatabase';
import {getSeriesCatalog, type SeriesCatalogEpisode} from '../storage/SeriesCompletionStorage';
import {getEpisodesThroughTarget} from '../utils/episodesThroughTarget';
import {getProviderCacheScope} from '../utils/providerCacheScope';
import {providerManager} from './ProviderManager';

type Options = {
  contentLink: string;
  providerValue: string;
  groups: Link[];
  activeSeasonLink?: string;
  activeEpisodes?: EpisodeLink[];
  targetLink: string;
};

const isUsableInventory = (episodes: unknown): episodes is EpisodeLink[] =>
  Array.isArray(episodes) &&
  episodes.length > 0 &&
  episodes.every(episode => typeof episode?.link === 'string' && !!episode.link.trim());

const INVENTORY_MAX_AGE_MS = 15 * 60 * 1000;

/** Resolve only the seasons needed for this action; never save a partial series catalog. */
export const resolveEpisodesThroughTarget = async ({
  contentLink, providerValue, groups, activeSeasonLink, activeEpisodes, targetLink,
}: Options): Promise<SeriesCatalogEpisode[] | null> => {
  const available = groups.filter(group =>
    group.availabilityStatus !== 'upcoming' && group.seasonNumber !== 0);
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
      return resolved;
    }
  }

  const localEpisodes = new Map<string, EpisodeLink[]>();
  const missing = new Set<string>();
  const providerScope = getProviderCacheScope(providerValue);
  const rememberInventory = (url: string, episodes: EpisodeLink[]) => {
    // Keep only the fields used for ordering and identifying watched episodes.
    const inventory = episodes.map(({link, title, episodeNumber, seasonNumber}) =>
      ({link, title, episodeNumber, seasonNumber}));
    writeMetadata('episodeInventory', providerValue, url, inventory, providerScope);
  };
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
    const inventory = readMetadata<EpisodeLink[]>('episodeInventory', providerValue, url);
    if (inventory?.providerVersion === providerScope &&
        Date.now() - inventory.updatedAt < INVENTORY_MAX_AGE_MS &&
        isUsableInventory(inventory.value)) {
      localEpisodes.set(url, inventory.value);
      continue;
    }
    missing.add(url);
  }
  if (missing.size > 1) {
    const inventory = await providerManager.getSeriesEpisodeInventory({
      urls: [...missing], providerValue,
    }).catch(() => undefined);
    if (inventory?.complete === true && Array.isArray(inventory.seasons)) {
      const byUrl = new Map<string, EpisodeLink[]>();
      for (const season of inventory.seasons) {
        if (!missing.has(season?.url) || byUrl.has(season.url) ||
            !isUsableInventory(season.episodes)) {
          break;
        }
        byUrl.set(season.url, season.episodes);
      }
      if (inventory.seasons.length === missing.size && byUrl.size === missing.size) {
        for (const [url, episodes] of byUrl) {
          localEpisodes.set(url, episodes);
          rememberInventory(url, episodes);
        }
      }
    }
  }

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
          rememberInventory(url, episodes);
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
    return episodes.filter(episode => !!episode.link).map(episode => ({
      link: episode.link,
      title: episode.title,
      episodeNumber: episode.episodeNumber,
      seasonNumber: episode.seasonNumber ?? group.seasonNumber,
      seasonEpisodesLink: group.episodesLink,
    }));
  };
  const groupEpisodes: SeriesCatalogEpisode[][] = [];
  for (let index = 0; index < required.length; index += 3) {
    groupEpisodes.push(...await Promise.all(required.slice(index, index + 3).map(loadGroup)));
  }
  const episodes = groupEpisodes.flat();
  return getEpisodesThroughTarget({
    episodeLinks: episodes.map(episode => episode.link),
    episodes,
    complete: true,
    fullyWatched: false,
    updatedAt: Date.now(),
  }, targetLink);
};
