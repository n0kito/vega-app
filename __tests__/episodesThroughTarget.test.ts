import {afterEach, beforeEach, expect, it, jest} from '@jest/globals';
import {prefetchMarkThroughInventory, resolveEpisodesThroughTarget} from '../src/lib/services/episodesThroughTarget';
import {providerManager} from '../src/lib/services/ProviderManager';
import * as metadata from '../src/lib/storage/MetadataDatabase';
import {getEpisodeProgressPercent, getEpisodeProgressSnapshot, markEpisodesManuallyWatched} from '../src/lib/storage/ManualEpisodeCompletionStorage';
import {getSeriesCatalog, setSeriesCatalog} from '../src/lib/storage/SeriesCompletionStorage';
import {cacheStorage, mainStorage} from '../src/lib/storage/StorageService';
import {getProviderCacheScope} from '../src/lib/utils/providerCacheScope';
import {
  createSharedWatchEpisodeKeyResolver,
  sharedWatchEpisodeKey,
} from '../src/lib/storage/SharedAnimeWatchIdentity';

beforeEach(() => {
  mainStorage.clearAll();
  cacheStorage.clearAll();
  jest.spyOn(providerManager, 'getEpisodeInventory').mockResolvedValue(undefined);
  jest.spyOn(providerManager, 'getSeriesEpisodeInventory').mockResolvedValue(undefined);
  jest.spyOn(metadata, 'writeMetadata').mockImplementation(() => {});
});
afterEach(() => {
  jest.restoreAllMocks();
});

it('uses the complete inventory for cold seasons without persisting it as episode details', async () => {
  jest.spyOn(metadata, 'readMetadata').mockReturnValue(undefined);
  const write = jest.spyOn(metadata, 'writeMetadata').mockImplementation(() => {});
  const details = jest.spyOn(providerManager, 'getEpisodes');
  jest.mocked(providerManager.getEpisodeInventory).mockImplementation(async ({url}) => ({
    complete: true,
    episodes: [{title: 'Episode 1', link: url === 'season-1' ? 's1e1' : 's2e1', episodeNumber: 1}],
  }));
  const selected = await resolveEpisodesThroughTarget({
    contentLink: 'show', providerValue: 'fixture', groups,
    activeSeasonLink: 'season-3',
    activeEpisodes: [{title: 'Episode 1', link: 's3e1', episodeNumber: 1}],
    targetLink: 's3e1',
  });
  expect(selected?.episodes.map(episode => episode.link)).toEqual(['s1e1', 's2e1', 's3e1']);
  expect(selected?.completeCatalog?.map(episode => episode.link)).toEqual(['s1e1', 's2e1', 's3e1']);
  expect(providerManager.getEpisodeInventory).toHaveBeenCalledTimes(2);
  expect(details).not.toHaveBeenCalled();
  expect(write.mock.calls.map(([kind]) => kind)).toEqual(['episodeInventory', 'episodeInventory']);
  expect(getSeriesCatalog('show')).toBeUndefined();
});

const groups = [
  {title: 'Season 1', seasonNumber: 1, episodesLink: 'season-1'},
  {title: 'Season 2', seasonNumber: 2, episodesLink: 'season-2'},
  {title: 'Season 3', seasonNumber: 3, episodesLink: 'season-3'},
];
const longGroups = [...groups, ...[4, 5, 6].map(seasonNumber => ({
  title: `Season ${seasonNumber}`, seasonNumber, episodesLink: `season-${seasonNumber}`,
}))];

it('shares a pending Info prefetch with the foreground mark action', async () => {
  jest.spyOn(metadata, 'readMetadata').mockReturnValue(undefined);
  const aggregate = jest.mocked(providerManager.getSeriesEpisodeInventory);
  const controller = new AbortController();
  let release!: () => void;
  const pending = new Promise<void>(resolve => {release = resolve;});
  aggregate.mockImplementation(async ({urls}) => {
    await pending;
    return {
      complete: true,
      seasons: urls.map((url, index) => ({
        url, episodes: [{link: `s${index + 1}e1`, title: 'Episode 1'}],
      })),
    };
  });
  const options = {contentLink: 'show', providerValue: 'fixture', groups: longGroups, activeSeasonLink: 'season-5'};
  const warming = prefetchMarkThroughInventory({
    ...options, activeSeasonNumber: 5, signal: controller.signal,
  });
  const selected = resolveEpisodesThroughTarget({
    ...options, activeEpisodes: [{link: 's5e1', title: 'Target'}], targetLink: 's5e1',
  });
  expect(aggregate).toHaveBeenCalledTimes(1);
  expect(aggregate).toHaveBeenCalledWith({
    providerValue: 'fixture', urls: ['season-1', 'season-2', 'season-3', 'season-4'],
    signal: expect.anything(),
  });
  controller.abort();
  expect(aggregate.mock.calls[0][0].signal?.aborted).toBe(false);
  release();
  await warming;
  expect((await selected)?.episodes.map(episode => episode.link)).toEqual(['s1e1', 's2e1', 's3e1', 's4e1', 's5e1']);
  expect(providerManager.getEpisodeInventory).not.toHaveBeenCalled();
});

it('abandons a cancelled prefetch and lets the next action request a fresh inventory', async () => {
  jest.spyOn(metadata, 'readMetadata').mockReturnValue(undefined);
  const aggregate = jest.mocked(providerManager.getSeriesEpisodeInventory);
  const controller = new AbortController();
  let release!: () => void;
  const pending = new Promise<void>(resolve => {release = resolve;});
  aggregate.mockImplementation(async ({urls, signal}) => {
    if (signal) {await pending;}
    return {
      complete: true,
      seasons: urls.map((url, index) => ({
        url, episodes: [{link: signal ? 'stale' : `s${index + 1}e1`, title: 'Episode 1'}],
      })),
    };
  });
  const options = {contentLink: 'show', providerValue: 'fixture', groups: longGroups, activeSeasonLink: 'season-5'};
  const warming = prefetchMarkThroughInventory({
    ...options, activeSeasonNumber: 5, signal: controller.signal,
  });
  controller.abort();
  expect(aggregate.mock.calls[0][0].signal?.aborted).toBe(true);
  const selected = await resolveEpisodesThroughTarget({
    ...options, activeEpisodes: [{link: 's5e1', title: 'Target'}], targetLink: 's5e1',
  });
  release();
  await warming;
  expect(aggregate).toHaveBeenCalledTimes(2);
  expect(selected?.episodes.map(episode => episode.link)).toEqual(['s1e1', 's2e1', 's3e1', 's4e1', 's5e1']);
  expect(jest.mocked(metadata.writeMetadata).mock.calls).toHaveLength(4);
});

it('does not request speculative details or persist a partial aggregate', async () => {
  jest.spyOn(metadata, 'readMetadata').mockReturnValue(undefined);
  jest.mocked(providerManager.getSeriesEpisodeInventory).mockResolvedValue({
    complete: true, seasons: [{url: 'season-1', episodes: [{link: 's1e1', title: 'One'}]}],
  });
  const details = jest.spyOn(providerManager, 'getEpisodes');
  await prefetchMarkThroughInventory({
    contentLink: 'show', providerValue: 'fixture', groups: longGroups,
    activeSeasonLink: 'season-5', activeSeasonNumber: 5,
  });
  expect(providerManager.getSeriesEpisodeInventory).toHaveBeenCalledTimes(1);
  expect(details).not.toHaveBeenCalled();
  expect(providerManager.getEpisodeInventory).not.toHaveBeenCalled();
  expect(metadata.writeMetadata).not.toHaveBeenCalled();
  expect(getSeriesCatalog('show')).toBeUndefined();
});

it('skips speculative work when fewer than four preceding seasons are missing', async () => {
  const scope = getProviderCacheScope('fixture');
  jest.spyOn(metadata, 'readMetadata').mockImplementation((kind, _provider, url) =>
    kind === 'episodeInventory' && url === 'season-1' ? {
      value: [{link: 's1e1', title: 'One'}],
      providerVersion: scope, updatedAt: Date.now(), checkedAt: Date.now(),
    } : undefined);
  await prefetchMarkThroughInventory({
    contentLink: 'show', providerValue: 'fixture', groups: longGroups,
    activeSeasonLink: 'season-5', activeSeasonNumber: 5,
  });
  expect(providerManager.getSeriesEpisodeInventory).not.toHaveBeenCalled();
});

it('aggregates only missing seasons and keeps the original cutoff and local data', async () => {
  const listed = jest.spyOn(metadata, 'readMetadata').mockImplementation((_kind, _provider, url) =>
    url === 'season-2' ? {
      value: [{title: 'Cached episode', link: 's2e1', episodeNumber: 1}],
      updatedAt: 0, checkedAt: 0, providerVersion: '',
    } : undefined);
  const write = jest.spyOn(metadata, 'writeMetadata');
  const details = jest.spyOn(providerManager, 'getEpisodes');
  const aggregate = jest.mocked(providerManager.getSeriesEpisodeInventory);
  aggregate.mockResolvedValue({
    complete: true,
    seasons: [
      {url: 'season-3', episodes: [{title: 'Episode 1', link: 's3e1', episodeNumber: 1}]},
      {url: 'season-1', episodes: [{title: 'Episode 1', link: 's1e1', episodeNumber: 1}]},
    ],
  });
  const selected = await resolveEpisodesThroughTarget({
    contentLink: 'show', providerValue: 'fixture',
    groups: [{title: 'Specials', seasonNumber: 0, episodesLink: 'specials'}, ...groups,
      {title: 'Season 4', seasonNumber: 4, episodesLink: 'season-4'},
      {title: 'Future', seasonNumber: 5, episodesLink: 'future', availabilityStatus: 'upcoming'}],
    activeSeasonLink: 'season-4',
    activeEpisodes: [
      {title: 'Target', link: 's4e1', episodeNumber: 1},
      {title: 'Later', link: 's4e2', episodeNumber: 2},
    ],
    targetLink: 's4e1',
  });
  expect(selected?.episodes.map(episode => episode.link)).toEqual(['s1e1', 's2e1', 's3e1', 's4e1']);
  expect(selected?.completeCatalog).toBeUndefined();
  expect(aggregate).toHaveBeenCalledWith({urls: ['season-1', 'season-3'], providerValue: 'fixture'});
  expect(listed).not.toHaveBeenCalledWith('episodes', 'fixture', 'season-4');
  expect(providerManager.getEpisodeInventory).not.toHaveBeenCalled();
  expect(details).not.toHaveBeenCalled();
  expect(write.mock.calls.map(([kind]) => kind)).toEqual(['episodeInventory', 'episodeInventory']);
});

it('reuses only fresh verified inventory for the current provider scope', async () => {
  const providerValue = 'fixture';
  const scope = getProviderCacheScope(providerValue);
  const fresh = Date.now();
  const record = (providerVersion: string, updatedAt: number, link: string) => ({
    value: [{title: 'Episode 1', link, episodeNumber: 1}],
    updatedAt, checkedAt: updatedAt, providerVersion,
  });
  jest.spyOn(metadata, 'readMetadata').mockImplementation((kind, _provider, url) => {
    if (kind !== 'episodeInventory') {return undefined;}
    if (url === 'season-1') {return record(scope, fresh, 's1e1');}
    if (url === 'old-season') {return record(scope, 0, 'old');}
    return record('different-scope', fresh, 'different');
  });
  const inventory = jest.mocked(providerManager.getEpisodeInventory);
  inventory.mockImplementation(async ({url}) => ({
    complete: true, episodes: [{title: 'Episode 1', link: url === 'old-season' ? 's2e1' : 's3e1'}],
  }));
  const selected = await resolveEpisodesThroughTarget({
    contentLink: 'show', providerValue,
    groups: [...groups.slice(0, 1),
      {...groups[1], episodesLink: 'old-season'},
      groups[2],
      {title: 'Season 4', seasonNumber: 4, episodesLink: 'season-4'}],
    activeSeasonLink: 'season-4',
    activeEpisodes: [{title: 'Target', link: 's4e1'}],
    targetLink: 's4e1',
  });
  expect(selected?.episodes.map(episode => episode.link)).toEqual(['s1e1', 's2e1', 's3e1', 's4e1']);
  expect(providerManager.getSeriesEpisodeInventory)
    .toHaveBeenCalledWith({urls: ['old-season', 'season-3'], providerValue});
  expect(inventory.mock.calls.map(([request]) => request.url)).toEqual(['old-season', 'season-3']);
});

it('falls back for every requested season after receiving an incomplete aggregate', async () => {
  jest.spyOn(metadata, 'readMetadata').mockReturnValue(undefined);
  jest.mocked(providerManager.getSeriesEpisodeInventory).mockResolvedValue({
    complete: true,
    seasons: [{url: 'season-1', episodes: [{title: 'Unexpected', link: 'extra'}]}],
  });
  jest.mocked(providerManager.getEpisodeInventory).mockImplementation(async ({url}) => ({
    complete: true,
    episodes: [{title: 'Expected', link: url === 'season-1' ? 's1e1' : 's2e1'}],
  }));
  const selected = await resolveEpisodesThroughTarget({
    contentLink: 'show', providerValue: 'fixture', groups,
    activeSeasonLink: 'season-3',
    activeEpisodes: [{title: 'Target', link: 's3e1'}],
    targetLink: 's3e1',
  });
  expect(selected?.episodes.map(episode => episode.link)).toEqual(['s1e1', 's2e1', 's3e1']);
  expect(providerManager.getEpisodeInventory).toHaveBeenCalledTimes(2);
});

it('uses the complete catalog without requesting every season again', async () => {
  setSeriesCatalog('show', [
    {link: 's1e1', seasonNumber: 1, seasonEpisodesLink: 'season-1'},
    {link: 's2e1', seasonNumber: 2, seasonEpisodesLink: 'season-2'},
    {link: 's3e1', seasonNumber: 3, seasonEpisodesLink: 'season-3'},
  ], true);
  const request = jest.spyOn(providerManager, 'getEpisodes');
  const selected = await resolveEpisodesThroughTarget({
    contentLink: 'show', providerValue: 'fixture', groups,
    activeSeasonLink: 'season-2',
    activeEpisodes: [{title: 'Episode 1', link: 's2e1', episodeNumber: 1}],
    targetLink: 's2e1',
  });
  expect(selected?.episodes.map(episode => episode.link)).toEqual(['s1e1', 's2e1']);
  expect(request).not.toHaveBeenCalled();
});

it('loads only preceding seasons and keeps the persisted catalog untouched', async () => {
  jest.spyOn(metadata, 'readMetadata').mockReturnValue(undefined);
  jest.spyOn(metadata, 'writeMetadata').mockImplementation(() => {});
  jest.mocked(providerManager.getEpisodeInventory).mockRejectedValue(new Error('inventory unavailable'));
  const request = jest.spyOn(providerManager, 'getEpisodes').mockImplementation(async ({url}) => [
    {title: 'Episode 1', link: url === 'season-1' ? 's1e1' : 's3e1', episodeNumber: 1},
  ]);
  const selected = await resolveEpisodesThroughTarget({
    contentLink: 'show', providerValue: 'fixture', groups,
    activeSeasonLink: 'season-2',
    activeEpisodes: [{title: 'Episode 1', link: 's2e1', episodeNumber: 1}],
    targetLink: 's2e1',
  });
  expect(selected?.episodes.map(episode => episode.link)).toEqual(['s1e1', 's2e1']);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(expect.objectContaining({url: 'season-1', silent: true}));
  expect(selected?.completeCatalog).toBeUndefined();
  expect(getSeriesCatalog('show')).toBeUndefined();
});

it('can mark all available installments and resets completion when the catalog gains an episode', async () => {
  const released = groups.map((group, index) => ({
    ...group, episodesLink: undefined, directLinks: [{link: `s${index + 1}e1`, title: 'Episode 1'}],
  }));
  const result = await resolveEpisodesThroughTarget({
    contentLink: 'show', providerValue: 'fixture', targetLink: 's3e1',
    groups: [...released, {title: 'Future', seasonNumber: 4, availabilityStatus: 'upcoming'}],
  });
  expect(result?.completeCatalog).toEqual(result?.episodes);
  markEpisodesManuallyWatched('show', result!.episodes.map(episode => episode.link));
  setSeriesCatalog('show', result!.completeCatalog!, true);
  expect(getSeriesCatalog('show')?.fullyWatched).toBe(true);
  setSeriesCatalog('show', [...result!.completeCatalog!, {link: 's4e1', seasonNumber: 4}], true);
  expect(getSeriesCatalog('show')?.fullyWatched).toBe(false);
});

it('does not load specials when marking episodes in a later season', async () => {
  jest.spyOn(metadata, 'readMetadata').mockReturnValue(undefined);
  jest.spyOn(metadata, 'writeMetadata').mockImplementation(() => {});
  const request = jest.spyOn(providerManager, 'getEpisodes').mockResolvedValue([
    {title: 'Episode 1', link: 's1e1', episodeNumber: 1},
  ]);
  const selected = await resolveEpisodesThroughTarget({
    contentLink: 'show', providerValue: 'fixture',
    groups: [{title: 'Specials', seasonNumber: 0, episodesLink: 'specials'}, ...groups],
    activeSeasonLink: 'season-2',
    activeEpisodes: [{title: 'Episode 1', link: 's2e1', episodeNumber: 1}],
    targetLink: 's2e1',
  });
  expect(selected?.episodes.map(episode => episode.link)).toEqual(['s1e1', 's2e1']);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).not.toHaveBeenCalledWith(expect.objectContaining({url: 'specials'}));
});

it('leaves all episodes unchanged if a necessary season fails to load', async () => {
  jest.spyOn(metadata, 'readMetadata').mockReturnValue(undefined);
  jest.spyOn(providerManager, 'getEpisodes').mockRejectedValue(new Error('network'));
  await expect(resolveEpisodesThroughTarget({
    contentLink: 'show', providerValue: 'fixture', groups,
    activeSeasonLink: 'season-2',
    activeEpisodes: [{title: 'Episode 1', link: 's2e1'}],
    targetLink: 's2e1',
  })).rejects.toThrow('network');
  expect(getEpisodeProgressPercent('show', 's2e1')).toBe(0);
  expect(getSeriesCatalog('show')).toBeUndefined();
});

it('reads bulk progress with the same values as individual progress reads', () => {
  markEpisodesManuallyWatched('show', ['manual']);
  mainStorage.setObject('seriesEpisodeProgress_show', {recorded: 96});
  const links = ['manual', 'recorded', 'unseen'];
  const snapshot = getEpisodeProgressSnapshot('show', links);
  expect(links.map(link => snapshot.get(link))).toEqual(
    links.map(link => getEpisodeProgressPercent('show', link)),
  );
});

it('keeps AnimeUnity and StreamCenter episode progress identities unchanged', () => {
  const source = 'https://www.animeunity.so/anime/123';
  const wrappedContent = `streamcenter:v1:meta:animeunity:${encodeURIComponent(JSON.stringify({url: source}))}`;
  const episode = 'https://www.animeunity.so/episode/456';
  const wrappedEpisode = `streamcenter:v1:stream:animeunity:${encodeURIComponent(JSON.stringify({url: episode}))}`;
  for (const content of [source, wrappedContent, 'https://www.streamingunity.so/titles/123']) {
    const resolve = createSharedWatchEpisodeKeyResolver(content);
    for (const link of [episode, wrappedEpisode]) {
      expect(resolve(link)).toBe(sharedWatchEpisodeKey(content, link));
    }
  }
  markEpisodesManuallyWatched(source, [episode]);
  expect(getEpisodeProgressSnapshot(wrappedContent, [wrappedEpisode]).get(wrappedEpisode))
    .toBe(100);
});
