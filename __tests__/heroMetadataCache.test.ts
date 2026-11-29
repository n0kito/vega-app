import {beforeEach, describe, expect, it, jest} from '@jest/globals';
import {useHeroMetadata} from '../src/lib/hooks/useHomePageData';

let mockDurable: any;
let mockLegacy: any;
let mockPrevious: any;
let mockInfo: any;
const mockFetchBanner = jest.fn<(id: number) => Promise<string | undefined>>();
const mockWrite = jest.fn();
const mockWriteLegacy = jest.fn();
jest.mock('@tanstack/react-query', () => ({useQuery: (options: any) => options}));
jest.mock('../src/lib/services/ProviderManager', () => ({providerManager: {
  getMetaData: async () => mockInfo,
}}));
jest.mock('../src/lib/storage', () => ({cacheStorage: {}}));
jest.mock('../src/lib/client', () => ({queryClient: {getQueryData: () => mockPrevious}}));
jest.mock('../src/lib/storage/MetadataDatabase', () => ({
  readMetadata: (kind: string) =>
    kind === 'heroMetadata:providerPresentation' ? mockDurable : undefined,
  writeMetadata: (...args: any[]) => mockWrite(...args),
}));
jest.mock('../src/lib/utils/persistedCache', () => ({
  readPersistedCache: (_storage: unknown, key: string) =>
    key.startsWith('heroMetadata:providerPresentation:') ? mockLegacy : undefined,
  writePersistedCache: (...args: any[]) => mockWriteLegacy(...args),
}));
jest.mock('../src/lib/utils/providerCacheScope', () => ({
  getProviderCacheScope: (value: string) => value,
  buildProviderCacheKey: (...args: string[]) => args.join(':'),
}));
jest.mock('../src/lib/services/animeMeta', () => ({
  fetchAniListBanner: (id: number) => mockFetchBanner(id),
}));
jest.mock('../src/i18n', () => ({__esModule: true, default: {t: (key: string) => key}}));

const options = () => useHeroMetadata('/titles/1', 'streamingunity') as unknown as {
  initialData: () => any;
  initialDataUpdatedAt: () => number;
  queryFn: () => Promise<any>;
  staleTime: (query: any) => number;
};
const complete = {title: 'Title', synopsis: 'Synopsis', background: 'background',
  logo: 'logo', tags: ['Provider genre']};

beforeEach(() => {
  mockDurable = undefined;
  mockLegacy = undefined;
  mockPrevious = undefined;
  mockInfo = {...complete};
  mockFetchBanner.mockReset();
  mockWrite.mockClear();
  mockWriteLegacy.mockClear();
});

describe('hero cache recovery', () => {
  it('ignores old incomplete SQLite and MMKV results', () => {
    mockDurable = {value: {title: '', synopsis: ''}, updatedAt: 20};
    mockLegacy = {value: {title: 'Title'}, updatedAt: 10};
    expect(options().initialData()).toBeUndefined();
  });
  it('can still use a valid legacy cache when SQLite contains a partial fallback', () => {
    mockDurable = {value: {}, updatedAt: 20};
    mockLegacy = {value: complete, updatedAt: 10};
    expect(options().initialData()).toEqual(complete);
    expect(options().initialDataUpdatedAt()).toBe(10);
  });
  it('does not persist an empty successful provider response', async () => {
    mockInfo = {title: '', synopsis: '', image: 'poster'};
    await expect(options().queryFn()).rejects.toThrow('Unable to load details');
    expect(mockWrite).not.toHaveBeenCalled();
    expect(mockWriteLegacy).not.toHaveBeenCalled();
  });
  it('preserves a previously complete snapshot if a refresh loses the logo', async () => {
    mockPrevious = complete;
    mockInfo = {...complete, logo: undefined};
    await expect(options().queryFn()).rejects.toThrow();
    expect(mockWrite).not.toHaveBeenCalled();
  });
  it('persists eligible metadata and keeps provider tag and artwork priorities', async () => {
    mockInfo = {...complete, imdbId: 'tt123', type: 'series', runtime: '56 min',
      trailers: ['https://www.youtube.com/watch?v=on7JBj3WPww']};
    const value = await options().queryFn();
    expect(value.tags).toEqual(complete.tags);
    expect(value.background).toBe('background');
    expect(value.logo).toBe('logo');
    expect(value.runtime).toBe('56 min');
    expect(value.trailers).toEqual(mockInfo.trailers);
    expect(mockFetchBanner).not.toHaveBeenCalled();
    expect(mockWrite).toHaveBeenCalledTimes(1);
    expect(mockWriteLegacy).toHaveBeenCalledTimes(1);
  });
  it('keeps provider data on AniList banner failure, with bounded freshness', async () => {
    mockInfo = {...complete, extra: {ids: {anilistId: 42}}};
    mockFetchBanner.mockRejectedValue(new Error('network'));
    const query = useHeroMetadata('/anime/1', 'animeunity') as unknown as ReturnType<typeof options>;
    const value = await query.queryFn();
    expect(mockFetchBanner).toHaveBeenCalledWith(42);
    expect(value.title).toBe('Title');
    expect(value.heroRefreshNeeded).toBe(true);
    expect(options().staleTime({state: {data: value}})).toBe(300000);
  });
  it('uses a separate cache namespace from the old Cinemeta merge', () => {
    const query = options() as ReturnType<typeof options> & {queryKey: string[]};
    expect(query.queryKey[0]).toBe('heroMetadata:providerPresentation');
  });
  it('uses finite freshness even for rich data and does not require a logo', async () => {
    mockInfo = {...complete, logo: undefined};
    const value = await options().queryFn();
    expect(options().staleTime({state: {data: value}})).toBe(300000);
    expect(options().staleTime({state: {data: complete}})).toBe(86400000);
  });
});


describe('anime hero artwork provenance', () => {
  it('retains original image sources before the hero image merge', async () => {
    mockInfo = {...complete, image: 'provider-poster', imdbId: '',
      extra: {ids: {tmdbShowIds: [42]}, artworkSources: {background: 'tmdb'}}};
    const query = useHeroMetadata('/anime/1', 'animeunity') as unknown as {queryFn: () => Promise<any>};
    const result = await query.queryFn();
    expect(result.image).toBe('background');
    expect(result.heroArtworkOrigins).toEqual({background: 'tmdb', 'provider-poster': 'provider'});
    expect(result.extra.ids.tmdbShowIds).toEqual([42]);
    expect(result.artworkCandidates.background).toEqual(['background', 'provider-poster']);
  });
});
