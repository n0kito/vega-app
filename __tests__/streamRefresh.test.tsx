import React, {act} from 'react';
import renderer from 'react-test-renderer';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import {afterEach, beforeEach, expect, it, jest} from '@jest/globals';
import {useStream} from '../src/lib/hooks/useStream';
import {providerManager} from '../src/lib/services/ProviderManager';

jest.mock('../src/lib/services/ProviderManager', () => ({
  providerManager: {getStream: jest.fn(), refreshVidSrcPkPlayback: jest.fn()},
}));
jest.mock('../src/lib/utils/providerCacheScope', () => ({
  getProviderCacheScope: () => 'test',
}));
jest.mock('../src/lib/storage', () => ({
  settingsStorage: {getExcludedQualities: () => []},
}));
jest.mock('../src/i18n', () => ({t: (key: string) => key}));

const original = {server: 'Original', type: 'mp4', link: 'https://media.test/movie.mp4'};
const vidSrc = {server: 'VidSrc.pk', type: 'm3u8', link: 'https://media.test/discovered'};
const fresh = {...vidSrc, link: 'https://media.test/fresh'};
const list = jest.mocked(providerManager.getStream);
const resolvePlayback = jest.mocked(providerManager.refreshVidSrcPkPlayback);

let client: QueryClient;
let view: renderer.ReactTestRenderer;
let observed: ReturnType<typeof useStream>;

async function waitForStreamCount(count: number) {
  for (let attempt = 0; attempt < 20 && observed.streamData.length !== count; attempt++) {
    await act(async () => {
      await new Promise(resolve => setTimeout(resolve, 10));
    });
  }
  expect(observed.streamData).toHaveLength(count);
}

function Subject() {
  observed = useStream({
    activeEpisode: {link: 'movie'},
    routeParams: {type: 'movie'},
    provider: 'altadefinizionez',
  });
  return null;
}

beforeEach(async () => {
  list.mockReset().mockResolvedValue([original]);
  resolvePlayback.mockReset().mockResolvedValue(null);
  client = new QueryClient();
  await act(async () => {
    view = renderer.create(
      <QueryClientProvider client={client}>
        <Subject />
      </QueryClientProvider>,
    );
  });
  await waitForStreamCount(1);
});

afterEach(async () => {
  await act(async () => view.unmount());
  client.clear();
});

it('adds newly available servers without replacing the current selection', async () => {
  const current = {...original, link: 'https://media.test/current.mp4'};
  await act(async () => observed.setSelectedStream(current));
  list.mockResolvedValue([original, vidSrc]);
  await act(async () => {
    await observed.refetch();
  });
  await waitForStreamCount(2);
  expect(observed.streamData).toEqual([original, vidSrc]);
  expect(observed.selectedStream).toBe(current);
});

it('uses targeted resolution without updating the menu or repeating discovery', async () => {
  const signal = new AbortController().signal;
  const callCount = list.mock.calls.length;
  resolvePlayback.mockResolvedValue(fresh);
  await expect(observed.resolveVidSrcPlayback(vidSrc, signal)).resolves.toBe(fresh);
  expect(resolvePlayback).toHaveBeenCalledWith(
    expect.objectContaining({signal, stream: vidSrc, providerValue: 'altadefinizionez'}),
  );
  expect(list).toHaveBeenCalledTimes(callCount);
  expect(observed.streamData).toEqual([original]);
});

it('rejects both previous URLs with a legacy provider', async () => {
  const signal = new AbortController().signal;
  list.mockResolvedValue([vidSrc, fresh]);
  await expect(
    observed.resolveVidSrcPlayback(vidSrc, signal, fresh.link),
  ).resolves.toBeUndefined();
  await expect(observed.resolveVidSrcPlayback(vidSrc, signal)).resolves.toBe(fresh);
});
