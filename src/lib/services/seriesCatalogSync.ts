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
  const links = new Set<string>();
  const add = (group: Link | undefined) => {
    if (group?.episodesLink && group.episodesLink !== activeLink &&
      group.availabilityStatus !== 'upcoming' &&
      (!lazy || !group.directLinks?.some(episode => episode.link))) {
      links.add(group.episodesLink);
    }
  };
  const distanceLimit = lazy ? 1 : Math.max(activeIndex, groups.length - 1 - activeIndex);
  for (let distance = 1; distance <= distanceLimit; distance += 1) {
    add(groups[activeIndex + distance]);
    add(groups[activeIndex - distance]);
  }
  return [...links];
};

type SeasonPrefetchPlan = {
  links: string[];
  load: (link: string) => Promise<unknown>;
  onComplete: () => void;
};

const scheduleSeasonPrefetch = (run: () => void) => {
  const timers = globalThis as typeof globalThis & {
    requestIdleCallback?: (callback: () => void, options: {timeout: number}) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (timers.requestIdleCallback && timers.cancelIdleCallback) {
    const id = timers.requestIdleCallback(run, {timeout: 500});
    const cancel = timers.cancelIdleCallback;
    return () => cancel(id);
  }
  const timer = setTimeout(run, 0);
  return () => clearTimeout(timer);
};

/** Yields between seasons while letting the current query finish in the shared cache. */
export const createSeasonPrefetchQueue = (scheduleWork = scheduleSeasonPrefetch) => {
  let pending: SeasonPrefetchPlan | undefined;
  let cancelScheduled: (() => void) | undefined;
  let running = false;
  let paused = false;

  const runNext = async () => {
    const plan = pending;
    if (!plan || paused) {return;}
    const link = plan.links.shift();
    if (link === undefined) {
      pending = undefined;
      plan.onComplete();
      return;
    }
    running = true;
    try {
      await plan.load(link);
    } catch {
      // A failed preload must still allow the season to be opened or retried.
    } finally {
      running = false;
      scheduleNext();
    }
  };

  const scheduleNext = () => {
    if (!pending || paused || running || cancelScheduled) {return;}
    cancelScheduled = scheduleWork(() => {
      cancelScheduled = undefined;
      runNext().catch(error => console.warn('Failed to update local series catalog:', error));
    });
  };

  const cancelNext = () => {
    cancelScheduled?.();
    cancelScheduled = undefined;
  };

  return {
    replace(plan: SeasonPrefetchPlan) {
      pending = {...plan, links: [...plan.links]};
      scheduleNext();
    },
    setPaused(value: boolean) {
      if (paused === value) {return;}
      paused = value;
      perfTrace('season_prefetch_pause_changed', {paused});
      if (paused) {cancelNext();}
      else {scheduleNext();}
    },
    clear() {
      pending = undefined;
      cancelNext();
    },
  };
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
