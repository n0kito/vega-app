import {beforeEach, describe, expect, it, jest} from '@jest/globals';
import {useContentDetails} from '../src/lib/hooks/useContentInfo';

type QueryOptions = {
  queryKey: string[];
  enabled: boolean;
  queryFn: () => Promise<unknown>;
  initialData: () => unknown;
};
let mockInfo: unknown;
const mockQueries: QueryOptions[] = [];
const mockAnime = jest.fn<(ids: unknown) => Promise<unknown>>();

jest.mock('react', () => ({
  ...jest.requireActual('react') as object,
  useRef: (current: unknown) => ({current}),
}));
jest.mock('@tanstack/react-query', () => ({
  useQuery: (query: QueryOptions) => {
    mockQueries.push(query);
    return {
      data: query.queryKey[0] === 'contentInfo' ? mockInfo : query.initialData(),
      refetch: jest.fn(),
    };
  },
}));
jest.mock('../src/lib/services/ProviderManager', () => ({providerManager: {}}));
jest.mock('../src/lib/services/ExtensionManager', () => ({
  extensionManager: {getProviderModules: () => undefined},
}));
jest.mock('../src/lib/storage', () => ({cacheStorage: {}}));
jest.mock('../src/lib/utils/persistedCache', () => ({
  readPersistedCache: () => undefined,
  writePersistedCache: jest.fn(),
}));
jest.mock('../src/lib/utils/providerCacheScope', () => ({
  getProviderCacheScope: (value: string) => value,
  buildProviderCacheKey: (...parts: string[]) => parts.join(':'),
}));
jest.mock('../src/lib/storage/MetadataDatabase', () => ({
  readMetadata: (_kind: string, _provider: string, key: string) =>
    key.startsWith('imdb:') ? {value: {name: 'Old Cinemeta title'}} : undefined,
  writeMetadata: jest.fn(),
}));
jest.mock('../src/lib/services/animeMetadataSharing', () => ({
  readSharedAnimeInfo: () => undefined,
}));
jest.mock('../src/lib/services/animeMeta', () => ({
  fetchAnimeMetadata: (ids: unknown) => mockAnime(ids),
}));
jest.mock('../src/i18n', () => ({__esModule: true, default: {t: (key: string) => key}}));

beforeEach(() => {
  mockQueries.length = 0;
  mockAnime.mockReset();
});

describe('content detail metadata sources', () => {
  it('keeps provider data and ignores an IMDb-only enrichment cache', async () => {
    mockInfo = {title: 'Provider title', imdbId: 'tt1234', type: 'series',
      trailers: ['https://www.youtube.com/watch?v=on7JBj3WPww']};
    const result = useContentDetails('/titles/77', 'streamingunity');
    expect(result.info).toBe(mockInfo);
    expect(result.meta).toBeUndefined();
    expect(mockQueries[1].enabled).toBe(false);
    await expect(mockQueries[1].queryFn()).resolves.toEqual({});
    expect(mockAnime).not.toHaveBeenCalled();
  });

  it('keeps AnimeUnity AniList lookup even with an IMDb ID', async () => {
    mockInfo = {title: 'Provider anime', imdbId: 'tt1234', type: 'series',
      extra: {ids: {anilistId: 42}}};
    mockAnime.mockResolvedValue({name: 'AniList name'});
    useContentDetails('/anime/10', 'animeunity');
    expect(mockQueries[1].enabled).toBe(true);
    expect(mockQueries[1].queryKey[1]).toBe('anilist:42');
    await expect(mockQueries[1].queryFn()).resolves.toEqual({name: 'AniList name'});
    expect(mockAnime).toHaveBeenCalledWith({anilistId: 42});
  });
});
