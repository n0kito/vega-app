import {afterEach, beforeEach, expect, it, jest} from '@jest/globals';
import {
  createSeasonPrefetchQueue,
  getSeasonPrefetchLinks,
  resolveManualSeriesResume,
  updateSeriesCatalogFromCache,
} from '../src/lib/services/seriesCatalogSync';
import {providerManager} from '../src/lib/services/ProviderManager';
import * as metadata from '../src/lib/storage/MetadataDatabase';
import {getSeriesCatalog, setSeriesCatalog} from '../src/lib/storage/SeriesCompletionStorage';
import {cacheStorage, mainStorage} from '../src/lib/storage/StorageService';
import {setEpisodeManuallyWatched} from '../src/lib/storage/ManualEpisodeCompletionStorage';
import type {EpisodeLink, Link} from '../src/lib/providers/types';

const groups = Array.from({length: 5}, (_, index) => ({
  title: `Season ${index + 1}`,
  seasonNumber: index + 1,
  episodesLink: `season-${index + 1}`,
}));
const episode = (season: number, number = 1): EpisodeLink => ({
  title: `Episode ${number}`, episodeNumber: number, link: `s${season}e${number}`,
});
const records = new Map<string, metadata.MetadataRecord<EpisodeLink[]>>();
const options = {contentLink: 'show', providerValue: 'fixture', groups};

beforeEach(() => {
  mainStorage.clearAll();
  cacheStorage.clearAll();
  records.clear();
  jest.spyOn(metadata, 'readMetadata').mockImplementation((kind, provider, link) =>
    kind === 'episodes' && provider === 'fixture' ? records.get(link) : undefined,
  );
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const createTestPrefetchQueue = () => createSeasonPrefetchQueue(run => {
  const timer = setTimeout(run, 0);
  return () => clearTimeout(timer);
});

it('preloads only the immediate neighbors in selector order', () => {
  expect(getSeasonPrefetchLinks(groups, 0, 'lazy')).toEqual(['season-2']);
  expect(getSeasonPrefetchLinks(groups, 2, 'lazy')).toEqual(['season-4', 'season-2']);
  expect(getSeasonPrefetchLinks(groups, 4, 'lazy')).toEqual(['season-4']);
  expect(getSeasonPrefetchLinks(groups, -1, 'lazy')).toEqual([]);
});

it('skips upcoming and direct-link neighbors without moving the window', () => {
  expect(getSeasonPrefetchLinks([
    groups[0], {...groups[1], availabilityStatus: 'upcoming'}, groups[2],
    {...groups[3], directLinks: [episode(4)]}, groups[4],
  ], 2, 'lazy')).toEqual([]);
});

it('preloads every other available remote season in order of distance in eager mode', () => {
  const mixed: Link[] = [
    groups[0], {...groups[1], availabilityStatus: 'upcoming'}, groups[2],
    {...groups[3], directLinks: [episode(4)]}, groups[4], groups[0],
    {title: 'Local season', directLinks: [episode(6)]},
  ];
  const expected = ['season-4', 'season-5', 'season-1'];
  expect(getSeasonPrefetchLinks(mixed, 2)).toEqual(expected);
  expect(getSeasonPrefetchLinks(mixed, 2, 'eager')).toEqual(expected);
  expect(getSeasonPrefetchLinks(mixed, 2, 'unknown')).toEqual(expected);
  expect(getSeasonPrefetchLinks(groups, 4)).toEqual([
    'season-4', 'season-3', 'season-2', 'season-1',
  ]);
  expect(getSeasonPrefetchLinks(groups, 2)).toEqual([
    'season-4', 'season-2', 'season-5', 'season-1',
  ]);
});

it('runs only the latest queue after the in-flight preload, even if a later load fails', async () => {
  jest.useFakeTimers();
  const queue = createTestPrefetchQueue();
  let finishFirst!: () => void;
  const first = new Promise<void>(resolve => {finishFirst = resolve;});
  const load = jest.fn(async (link: string) => {
    if (link === 'season-2') {return first;}
    if (link === 'season-4') {throw new Error('Unavailable');}
  });
  const oldComplete = jest.fn();
  queue.replace({links: ['season-2', 'season-3'], load, onComplete: oldComplete});
  await jest.runOnlyPendingTimersAsync();
  queue.clear();
  queue.replace({links: ['season-5'], load, onComplete: oldComplete});
  const completed = new Promise<void>(onComplete => {
    queue.replace({links: ['season-4', 'season-1'], load, onComplete});
  });
  expect(load.mock.calls).toEqual([['season-2']]);
  finishFirst();
  await jest.runAllTimersAsync();
  await completed;
  expect(load.mock.calls).toEqual([['season-2'], ['season-4'], ['season-1']]);
  expect(oldComplete).not.toHaveBeenCalled();
});

it('discards queued work and catalog updates when leaving Info', async () => {
  jest.useFakeTimers();
  const queue = createTestPrefetchQueue();
  let finishFirst!: () => void;
  const first = new Promise<void>(resolve => {finishFirst = resolve;});
  const load = jest.fn(() => first);
  const onComplete = jest.fn();
  queue.replace({links: ['season-2', 'season-3'], load, onComplete});
  await jest.runOnlyPendingTimersAsync();
  queue.clear();
  finishFirst();
  await first;
  expect(load.mock.calls).toHaveLength(1);
  expect(onComplete).not.toHaveBeenCalled();
});

it('pauses between seasons while the picker is in use, then resumes the same plan', async () => {
  jest.useFakeTimers();
  const queue = createTestPrefetchQueue();
  let finishFirst!: () => void;
  const first = new Promise<void>(resolve => {finishFirst = resolve;});
  const load = jest.fn(async (link: string) => {
    if (link === 'season-2') {await first;}
  });
  const onComplete = jest.fn();
  queue.replace({links: ['season-2', 'season-3'], load, onComplete});
  queue.setPaused(true);
  await jest.runAllTimersAsync();
  expect(load).not.toHaveBeenCalled();

  queue.setPaused(false);
  await jest.runOnlyPendingTimersAsync();
  queue.setPaused(true);
  finishFirst();
  await jest.runAllTimersAsync();
  expect(load.mock.calls).toEqual([['season-2']]);
  expect(onComplete).not.toHaveBeenCalled();

  queue.setPaused(false);
  await jest.runAllTimersAsync();
  expect(load.mock.calls).toEqual([['season-2'], ['season-3']]);
  expect(onComplete).toHaveBeenCalledTimes(1);
});

it('uses local seasons to complete the catalog without remote fetches', () => {
  const request = jest.spyOn(providerManager, 'getEpisodes');
  for (const [index, group] of groups.entries()) {
    records.set(group.episodesLink, {
      value: [episode(index + 1)], updatedAt: 0, checkedAt: 0, providerVersion: '',
    });
  }
  expect(updateSeriesCatalogFromCache({
    ...options, activeSeasonLink: 'season-3', activeEpisodes: [episode(3), episode(3, 2)],
  })).toBe(true);
  expect(getSeriesCatalog('show')).toMatchObject({
    episodeLinks: ['s1e1', 's2e1', 's3e1', 's3e2', 's4e1', 's5e1'], complete: true,
  });
  expect(request).not.toHaveBeenCalled();
});

it('keeps the previous complete catalog when local coverage is incomplete', () => {
  setSeriesCatalog('show', ['old'], true);
  expect(updateSeriesCatalogFromCache({
    ...options, activeSeasonLink: 'season-1', activeEpisodes: [episode(1)],
  })).toBe(false);
  expect(getSeriesCatalog('show')).toMatchObject({episodeLinks: ['old'], complete: true});
});

it('resumes after a manual mark without an eagerly loaded catalog', async () => {
  setEpisodeManuallyWatched('show', 's2e1', true);
  const load = jest.fn(async (group: Link) => [episode(group.seasonNumber ?? 1)]);
  const result = await resolveManualSeriesResume('show', groups, groups[1], 's2e1', load,
    () => true);
  expect(result).toMatchObject({group: groups[2], episode: {link: 's3e1'}});
  expect(load.mock.calls.map(([group]) => group.episodesLink)).toEqual(['season-2', 'season-3']);
});

it('does not resume from an unrelated season if an intervening group is unavailable', async () => {
  setEpisodeManuallyWatched('show', 's2e1', true);
  const load = jest.fn(async (group: Link) =>
    group.seasonNumber === 3 ? [] : [episode(group.seasonNumber ?? 1)]);
  expect(await resolveManualSeriesResume('show', groups, groups[1], 's2e1', load,
    () => true)).toBeUndefined();
  expect(load.mock.calls.map(([group]) => group.episodesLink)).toEqual(['season-2', 'season-3']);
});
