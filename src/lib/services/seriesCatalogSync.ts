import type {EpisodeLink, Link} from '../providers/types';
import {readSharedAnimeEpisodes} from './animeMetadataSharing';
import {setSeriesCatalog, type SeriesCatalogEpisode} from '../storage/SeriesCompletionStorage';
import {getEpisodeProgressSnapshot, WATCH_COMPLETION_PERCENT} from '../storage/ManualEpisodeCompletionStorage';
import {sameWatchEpisode} from '../storage/SharedAnimeWatchIdentity';
import {perfTrace, startPerfSpan} from '../utils/perfTrace';

type CatalogOptions = {
  contentLink: string;
  providerValue: string;
  groups: Link[];
  activeSeasonLink?: string;
  activeEpisodes?: EpisodeLink[];
};

export const getSeasonPrefetchLinks = (
  groups: Link[],
  activeIndex: number,
  seasonLoading?: string,
): string[] => {
  if (activeIndex < 0 || activeIndex >= groups.length) {return [];}
  const activeLink = groups[activeIndex].episodesLink;
  const lazy = seasonLoading === 'lazy';
  const candidates = lazy
    ? [groups[activeIndex + 1], groups[activeIndex - 1]]
    : groups;
  const links = new Set<string>();
  for (const group of candidates) {
    if (group?.episodesLink && group.episodesLink !== activeLink &&
      group.availabilityStatus !== 'upcoming' &&
      (!lazy || !group.directLinks?.some(episode => episode.link))) {
      links.add(group.episodesLink);
    }
  }
  return [...links];
};

export const getUnwatchedEpisodeInGroup = (
  contentLink: string, group: Link, episodes: EpisodeLink[], after?: string,
): SeriesCatalogEpisode | undefined => {
  const index = after ? episodes.findIndex(episode => sameWatchEpisode(contentLink, episode.link, after)) : -1;
  if (after && index < 0) {return;}
  const candidates = episodes.slice(index + 1).filter(episode => !!episode.link);
  const progress = getEpisodeProgressSnapshot(contentLink, candidates.map(episode => episode.link));
  const next = candidates.find(episode => (progress.get(episode.link) || 0) < WATCH_COMPLETION_PERCENT);
  if (!next) {return;}
  return {
    link: next.link, title: next.title, episodeNumber: next.episodeNumber,
    seasonNumber: next.seasonNumber ?? group.seasonNumber,
    seasonEpisodesLink: group.episodesLink,
  };
};

/** Resolve a manual resume on demand, in viewing order, without skipping an unknown group. */
export const resolveManualSeriesResume = async (
  contentLink: string, groups: Link[], start: Link, markedLink: string,
  loadGroup: (group: Link) => Promise<EpisodeLink[]>, isActive: () => boolean,
): Promise<{group: Link; episode: SeriesCatalogEpisode} | undefined> => {
  const available = groups.filter(group => group.availabilityStatus !== 'upcoming');
  const index = available.indexOf(start);
  if (index < 0) {return;}
  const startingEpisodes = await loadGroup(start);
  if (!startingEpisodes.some(episode => sameWatchEpisode(contentLink, episode.link, markedLink))) {return;}
  for (const group of [...available.slice(index), ...available.slice(0, index)]) {
    if (!isActive()) {return;}
    const episodes = group === start ? startingEpisodes : await loadGroup(group);
    if (!isActive() || !episodes.some(episode => !!episode.link)) {return;}
    const episode = getUnwatchedEpisodeInGroup(contentLink, group, episodes,
      group === start ? markedLink : undefined);
    if (episode) {return {group, episode};}
  }
  const earlier = getUnwatchedEpisodeInGroup(contentLink, start, startingEpisodes);
  return earlier ? {group: start, episode: earlier} : undefined;
};

/** Info can complete a catalog from local data. Full network refreshes belong to Continue Watching. */
export const updateSeriesCatalogFromCache = ({
  contentLink, providerValue, groups, activeSeasonLink, activeEpisodes,
}: CatalogOptions): boolean => {
  const finish = startPerfSpan('series.catalog.local', {provider: providerValue});
  let cacheHits = 0;
  let complete = true;
  const episodes: SeriesCatalogEpisode[] = [];
  try {
    for (const group of groups) {
      if (group.availabilityStatus === 'upcoming') {continue;}
      let groupEpisodes: EpisodeLink[] | undefined;
      if (group.episodesLink) {
        if (group.episodesLink === activeSeasonLink && activeEpisodes?.length) {
          groupEpisodes = activeEpisodes;
        } else {
          groupEpisodes = readSharedAnimeEpisodes(providerValue, group.episodesLink)?.value;
          if (groupEpisodes?.length) {cacheHits += 1;}
        }
      } else {
        groupEpisodes = group.directLinks;
      }
      const playable = groupEpisodes?.filter(episode => !!episode.link);
      if (!playable?.length) {
        complete = false;
        // Stop at the first gap. Never displace a complete catalog with a subset.
        return false;
      }
      episodes.push(...playable.map(episode => ({
        link: episode.link,
        title: episode.title,
        episodeNumber: episode.episodeNumber,
        seasonNumber: episode.seasonNumber ?? group.seasonNumber,
        seasonEpisodesLink: group.episodesLink,
      })));
    }
    complete = episodes.length > 0;
    return complete && setSeriesCatalog(contentLink, episodes, true);
  } finally {
    perfTrace('series_catalog_summary', {provider: providerValue, groups: groups.length, cacheHits, fetches: 0, complete});
    finish();
  }
};
