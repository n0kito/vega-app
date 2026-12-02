import React, {act} from 'react';
import renderer from 'react-test-renderer';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import {afterEach, beforeEach, describe, expect, it, jest} from '@jest/globals';
import {loadSeasonEpisodes, useEpisodes} from '../src/lib/hooks/useEpisodes';
import {queryClient as appQueryClient} from '../src/lib/client';
import {createProviderKvStore} from '../src/lib/providers/providerKvStore';
import type {EpisodeLink} from '../src/lib/providers/types';
import {providerManager} from '../src/lib/services/ProviderManager';
import * as metadata from '../src/lib/storage/MetadataDatabase';
import {providerKvStorage} from '../src/lib/storage/StorageService';

jest.mock('../src/lib/services', () => ({
  extensionManager: {getProviderModules: () => ({version: '1', sourceAuthor: 'test', modules: {episodes: 'code'}})},
}));
jest.mock('../src/lib/services/ProviderManager', () => ({
  providerManager: {getEpisodes: jest.fn(), getEpisodeInventory: jest.fn()},
}));
jest.mock('../src/lib/utils/providerCacheScope', () => ({
  getProviderCacheScope: (provider: string) => provider,
  buildProviderCacheKey: (...parts: string[]) => parts.join(':'),
}));
jest.mock('../src/lib/storage/MetadataDatabase', () => ({
  readMetadata: jest.fn(),
  writeMetadata: jest.fn(),
  markMetadataChecked: jest.fn(),
  removeMetadata: jest.fn(),
}));
jest.mock('../src/lib/services/animeMetadataSharing', () => {
  const store = jest.requireMock('../src/lib/storage/MetadataDatabase') as typeof metadata;
  return {
    readSharedAnimeEpisodes: (provider: string, link: string) =>
      store.readMetadata('episodes', provider, link),
    writeSharedAnimeEpisodes: (provider: string, link: string, value: EpisodeLink[], version: string, revision?: string) =>
      store.writeMetadata('episodes', provider, link, value, version, revision),
    markSharedAnimeEpisodesChecked: jest.fn(),
  };
});

const activeKey = 'streamingunity-catalog-v1:active';
const oldRevision = 'a'.repeat(64);
const newRevision = 'b'.repeat(64);
const sourceSeason = 'https://streamingunity.test/it/titles/13065-series/season-3';
const route = (kind: string, url: string) =>
  `streamcenter:v1:${kind}:streamingunity:${encodeURIComponent(JSON.stringify({url}))}`;
const read = jest.mocked(metadata.readMetadata);
const write = jest.mocked(metadata.writeMetadata);
const details = jest.mocked(providerManager.getEpisodes);
const inventory = jest.mocked(providerManager.getEpisodeInventory);

describe('catalogue revision in the episode cache', () => {
  let queryClient: QueryClient;
  let view: renderer.ReactTestRenderer | undefined;
  let observed: ReturnType<typeof useEpisodes>;
  const records = new Map<string, metadata.MetadataRecord<unknown>>();
  const key = (kind: string, provider: string, link: string) => JSON.stringify([kind, provider, link]);
  const flush = async () => {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 10));
    });
  };
  async function settle(predicate: () => boolean) {
    for (let attempt = 0; attempt < 20 && !predicate(); attempt++) {
      await flush();
    }
  }

  beforeEach(() => {
    jest.resetAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    providerKvStorage.clearAll();
    records.clear();
    queryClient = new QueryClient({defaultOptions: {queries: {gcTime: Infinity}}});
    read.mockImplementation((kind, provider, link) =>
      records.get(key(kind, provider, link)) as never);
    write.mockImplementation((kind, provider, link, value, providerVersion = '', catalogRevision) => {
      records.set(key(kind, provider, link), {
        value, providerVersion, catalogRevision, checkedAt: Date.now(), updatedAt: Date.now(),
      });
    });
    const remove = jest.mocked(metadata.removeMetadata);
    remove.mockImplementation((kind, provider, link) => {
      records.delete(key(kind, provider, link));
    });
  });

  afterEach(async () => {
    await act(async () => { view?.unmount(); });
    queryClient.clear();
    appQueryClient.clear();
    jest.restoreAllMocks();
  });

  async function mount(link: string, provider: string, client = queryClient) {
    function Subject() {
      observed = useEpisodes(link, provider);
      return null;
    }
    await act(async () => {
      view = renderer.create(
        <QueryClientProvider client={client}><Subject /></QueryClientProvider>,
      );
    });
  }

  it('joins an in-flight neighboring preload when the season becomes active', async () => {
    const episodes = [{link: 'next-episode', title: 'The next episode'}];
    let finish: (value: EpisodeLink[]) => void = () => {};
    details.mockReturnValue(new Promise(resolve => {finish = resolve;}));
    const preload = loadSeasonEpisodes(sourceSeason, 'streamingunity');

    await mount(sourceSeason, 'streamingunity', appQueryClient);
    expect(observed.isFetching).toBe(true);
    expect(details).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish(episodes);
      await preload;
    });
    await settle(() => observed.data?.[0].link === 'next-episode');
    expect(observed.data).toEqual(episodes);
    expect(details).toHaveBeenCalledTimes(1);
  });

  it.each(['streamingunity', 'streamcenter'])(
    'refreshes existing IDs on activation and keeps unconfirmed removals for %s',
    async provider => {
      const store = createProviderKvStore(provider, 'test');
      const link = provider === 'streamcenter' ? route('episodes', sourceSeason) : sourceSeason;
      const playable = (id: string) => provider === 'streamcenter' ? route('stream', id) : id;
      const old = [
        {link: playable('373221'), episodeNumber: 6, title: 'Episodio 6'},
        {link: playable('373220'), episodeNumber: 7, title: 'Famiglie e Famiglie'},
      ];
      const fresh = {...old[0], title: 'Ritorno a Loo Loo Land'};
      await store.set(activeKey, {revision: oldRevision});
      write('episodes', provider, link, old, '1', oldRevision);
      await mount(link, provider);
      expect(observed.data).toEqual(old);
      expect(details).not.toHaveBeenCalled();

      await act(async () => { await store.set(activeKey, {revision: oldRevision, checkedAt: 100}); });
      await flush();
      expect(details).not.toHaveBeenCalled();

      details.mockResolvedValue([fresh]);
      await act(async () => { await store.set(activeKey, {revision: newRevision}); });
      await settle(() => observed.data?.[0].title === fresh.title);
      expect(details).toHaveBeenCalledTimes(1);
      expect(details).toHaveBeenCalledWith({url: link, providerValue: provider});
      expect(observed.data).toEqual([fresh, old[1]]);
      expect(read('episodes', provider, link)).toMatchObject({catalogRevision: newRevision});
      expect(read('episodeMissing', provider, link)?.value).toEqual(['373220']);

      inventory.mockResolvedValue({complete: true, episodes: [fresh]});
      await act(async () => { await observed.refetch(); });
      await settle(() => observed.data?.length === 1);
      expect(observed.data).toEqual([fresh]);
      expect(details).toHaveBeenCalledTimes(1);
      expect(read('episodes', provider, link)).toMatchObject({catalogRevision: newRevision});
    },
  );

  it('refreshes an existing season without a revision after a Vega upgrade', async () => {
    const episode = {link: '373221', title: 'Episodio 6'};
    const store = createProviderKvStore('streamingunity', 'test');
    await store.set(activeKey, {revision: newRevision});
    write('episodes', 'streamingunity', sourceSeason, [episode], '1');
    details.mockResolvedValue([{...episode, title: 'Ritorno a Loo Loo Land'}]);
    await mount(sourceSeason, 'streamingunity');
    await flush();
    expect(observed.data?.[0].title).toBe('Ritorno a Loo Loo Land');
    expect(read('episodes', 'streamingunity', sourceSeason)?.catalogRevision).toBe(newRevision);
  });

  it('keeps the newer StreamingUnity record when StreamCenter still uses the old catalog', async () => {
    const old = {link: route('stream', '373221'), title: 'Episodio 6'};
    const fresh = {link: '373221', title: 'Ritorno a Loo Loo Land'};
    const centerLink = route('episodes', sourceSeason);
    await createProviderKvStore('streamcenter', 'test').set(activeKey, {revision: oldRevision});
    await createProviderKvStore('streamingunity', 'test').set(activeKey, {revision: newRevision});
    write('episodes', 'streamingunity', sourceSeason, [fresh], '1', newRevision);
    details.mockResolvedValue([old]);
    await mount(centerLink, 'streamcenter');
    await settle(() => read('episodes', 'streamcenter', centerLink)?.catalogRevision === oldRevision);
    expect(read('episodes', 'streamingunity', sourceSeason)).toMatchObject({
      value: [fresh], catalogRevision: newRevision,
    });
  });
});
