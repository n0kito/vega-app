import {AxiosStatic} from 'axios';
import * as cheerio from 'cheerio';
import {Content} from '../zustand/contentStore';
import * as Crypto from 'expo-crypto';

export type I18nParams = Record<string, string | number>;

export interface ProvidersList {
  name: string;
  value: string;
  type: string;
  flag: string;
}

export interface Post {
  title: string;
  link: string;
  image: string;
  posterResolved?: boolean;
  provider?: string;
  day?: string;
  calendar?: {
    releaseTime?: string;
    nextEpisode?: string;
    airedEpisodes: Array<{number: string; videos: Array<{id: number}>}>;
    pausedUntil?: string;
    isLate: boolean;
    isAired: boolean;
    isNextAiring: boolean;
    isDailyRelease: boolean;
  };
  episodeLabel?: string;
  episodeLabelKey?: string;
  episodeLabelParams?: I18nParams;
  episodeId?: string | number;
  rating?: string;
  dubStatus?: 'subbed' | 'dubbed' | 'both';
  dubStatusKey?: 'Subbed' | 'Dubbed' | 'Subbed and dubbed';
  variants?: PostVariant[];
  artworkHints?: {
    anilistId?: number;
    malId?: number;
    isMovie?: boolean;
  };
}

export interface PostVariant {
  status: 'subbed' | 'dubbed';
  statusKey: 'Subbed' | 'Dubbed';
  title: string;
  link: string;
  image: string;
  episodeLabel?: string;
  episodeLabelKey?: string;
  episodeLabelParams?: I18nParams;
  episodeId?: string | number;
}

export declare enum TextTrackType {
  SUBRIP = 'application/x-subrip',
  TTML = 'application/ttml+xml',
  VTT = 'text/vtt',
}

export type TextTracks = {
  title: string;
  language: ISO639_1;
  type: TextTrackType;
  uri: string;
  inlineVtt?: string;
}[];

export interface SkipInterval {
  title?: string;
  from: number;
  to: number;
}

// getStream
export interface StreamDrm {
  type: 'widevine' | 'playready' | 'clearkey' | 'fairplay';
  licenseUrl?: string;
  licenseHeaders?: Record<string, string>;
  keyRequestParameters?: Record<string, string>;
  /** ClearKey KID/key pairs: 16-byte hex, UUID (KID), or base64/base64url. */
  clearKeys?: Array<{kid: string; key: string}>;
  multiSession?: boolean;
  /** FairPlay on iOS. */
  certificateUrl?: string;
  contentId?: string;
  base64Certificate?: boolean;
}

export interface Stream {
  server: string;
  audioLanguage?: string;
  link: string;
  type: string;
  quality?: '360' | '480' | '720' | '1080' | '2160';
  subtitles?: TextTracks;
  headers?: any;
  drm?: StreamDrm;
  vidsrcPk?: {
    id: string;
    episode?: {season: number; episode: number};
    upstream?: string;
    italianInPlaylist: boolean;
    standaloneSubtitleNames?: string[];
  };
}

// getInfo
export type ArtworkSource =
  | 'catalog'
  | 'tmdb'
  | 'cinemeta'
  | 'provider'
  | 'anizip'
  | 'tvdb';

export type ArtworkCandidate = {
  source: ArtworkSource;
  url: string;
};

export interface Info {
  seasonLoading?: 'eager' | 'lazy';
  titleKey?: string;
  titleParams?: I18nParams;
  title: string;
  image: string;
  logo?: string;
  background?: string;
  poster?: string;
  trailers?: string[];
  synopsis: string;
  imdbId: string;
  year?: string | number;
  runtime?: string;
  country?: string;
  director?: string;
  type: string;
  tags?: string[];
  tagKeys?: Record<string, string>;
  cast?: string[];
  rating?: string;
  genres?: string[];
  studio?: string;
  episodesCount?: number;
  extra?: {
    animeunity?: {unifiedEpisodes?: boolean};
    ids?: {
      malId?: number;
      anilistId?: number;
      malIds?: number[];
      anilistIds?: number[];
      anidbIds?: number[];
      imdbMovieIds?: string[];
      imdbShowIds?: string[];
      tmdbMovieIds?: number[];
      tmdbShowIds?: number[];
      tvdbMovieIds?: number[];
      tvdbShowIds?: number[];
      wikidataIds?: string[];
      traktSlugs?: string[];
      crunchyId?: number | string;
      disneyId?: number | string;
      netflixId?: number | string;
      primeId?: number | string;
    };
    mappings?: {
      source: 'anibridge-v3';
      schemaVersion: string;
      generatedOn?: string;
      sourceDescriptors: string[];
      imdbSource?: 'anibridge-v3' | 'plexanibridge-v2';
      targets: ExternalIdMapping[];
    };
    stats?: {
      scoreRaw?: string;
      favorites?: number;
      members?: number;
      views?: number;
      episodesCountRaw?: number | string;
      episodesLength?: number | string;
    };
    flags?: {
      dub?: number | boolean;
      alwaysHome?: boolean;
    };
    artworkSources?: {
      logo?: ArtworkSource;
      poster?: ArtworkSource;
      background?: ArtworkSource;
    };
    artworkCandidates?: {
      logo?: ArtworkCandidate[];
      poster?: ArtworkCandidate[];
      background?: ArtworkCandidate[];
    };
    meta?: {
      day?: string;
      season?: string;
      status?: string;
      type?: string;
      createdAt?: string;
      author?: string;
      userId?: number | string;
    };
  };
  related?: {
    title: string;
    link: string;
    image?: string;
    type?: string;
    year?: string;
    dubStatus?: 'subbed' | 'dubbed' | 'both';
    dubStatusKey?: 'Subbed' | 'Dubbed' | 'Subbed and dubbed';
    variants?: PostVariant[];
  }[];
  linkList: Link[];
}
// getEpisodeLinks
export interface EpisodeLink {
  animeunity?: {
    groupId: number;
    unified?: boolean;
    language: string;
    languages: string[];
    filler?: boolean;
    hasTimestamps?: boolean;
    notices?: unknown[];
  };
  title: string;
  titleKey?: string;
  titleParams?: I18nParams;
  episodeNumber?: number;
  sourceEpisodeNumber?: number;
  sourceEpisodeEndNumber?: number;
  seasonNumber?: number;
  synopsis?: string;
  thumbnail?: string;
  externalMappings?: ExternalEpisodeMapping[];
  link: string;
}

export interface EpisodeInventory {
  episodes: EpisodeLink[];
  complete: true;
}

export interface SeriesEpisodeInventory {
  complete: true;
  seasons: Array<{url: string; episodes: EpisodeLink[]}>;
}

export interface ContentInventory {
  complete: true;
  status?: string;
  episodesCount?: number;
  seasonsSignature?: string;
  availabilityStatus?: 'upcoming' | 'available';
}

export interface ExternalIdMapping {
  provider:
    | 'anidb'
    | 'anilist'
    | 'imdb_movie'
    | 'imdb_show'
    | 'mal'
    | 'tmdb_movie'
    | 'tmdb_show'
    | 'tvdb_movie'
    | 'tvdb_show';
  id: string;
  scope?: string;
  ranges?: Record<string, string>;
}

export interface ExternalEpisodeMapping {
  provider: ExternalIdMapping['provider'];
  id: string;
  scope?: string;
  seasonNumber?: number;
  episodeNumbers: number[];
}

export interface Link {
  title: string;
  titleKey?: string;
  titleParams?: I18nParams;
  quality?: string;
  seasonNumber?: number;
  availabilityStatus?: 'upcoming' | 'available';
  availabilityDate?: string;
  availabilityPrecision?: 'day' | 'year' | 'unknown';
  episodesLink?: string;
  directLinks?: {
    title: string;
    titleKey?: string;
    titleParams?: I18nParams;
    episodeNumber?: number;
    sourceEpisodeNumber?: number;
    sourceEpisodeEndNumber?: number;
    seasonNumber?: number;
    link: string;
    type?: 'movie' | 'series';
  }[];
}

// catalog
export interface Catalog {
  title: string;
  titleKey?: string;
  titleParams?: I18nParams;
  filter: string;
  staleTimeMs?: number;
}

export interface ArchiveFilterOption {
  key?: string;
  type?: string;
  title?: string;
  titleKey?: string;
  name?: string;
  value?: string | number | boolean;
  providerValue?: string | number | boolean;
  id?: string | number;
  min?: number;
  max?: number;
  maxOffset?: number;
  values?: Array<string | number>;
}

export type ArchiveFilterDefinition =
  | ArchiveFilterOption
  | ArchiveFilterOption[];

export type ArchiveFilters = Record<string, ArchiveFilterDefinition>;

export interface ProviderType {
  searchFilter?: string;
  catalog: Catalog[];
  genres: Catalog[];
  archiveFilters?: ArchiveFilters;
  blurImage?: boolean;
  nonStreamableServer?: string[];
  nonDownloadableServer?: string[];
  GetStream: ({
    link,
    type,
    signal,
    providerContext,
  }: {
    link: string;
    type: string;
    signal: AbortSignal;
    providerContext: ProviderContext;
  }) => Promise<Stream[]>;
  GetHomePosts: ({
    filter,
    page,
    providerValue,
    signal,
    providerContext,
  }: {
    filter: string;
    page: number;
    providerValue: string;
    signal: AbortSignal;
    providerContext: ProviderContext;
  }) => Promise<Post[]>;
  GetEpisodeLinks?: ({
    url,
    providerContext,
  }: {
    url: string;
    providerContext: ProviderContext;
  }) => Promise<EpisodeLink[]>;
  GetMetaData: ({
    link,
    provider,
    providerContext,
  }: {
    link: string;
    provider: Content['provider'];
    providerContext: ProviderContext;
  }) => Promise<Info>;
  GetSearchPosts: ({
    searchQuery,
    page,
    providerValue,
    signal,
    providerContext,
  }: {
    searchQuery: string;
    page: number;
    providerValue: string;
    signal: AbortSignal;
    providerContext: ProviderContext;
  }) => Promise<Post[]>;
}

export interface OpenWebViewOptions {
  title?: string;
  description?: string;
  headers?: Record<string, string>;
  waitForCookie?: string;
  force?: boolean;
  timeoutMs?: number;
}

export interface OpenWebViewResult {
  data: string;
  cookies: string;
  cookieMap: Record<string, string>;
  userAgent: string;
  url: string;
}

export type SettingsFieldType =
  | 'text'
  | 'toggle'
  | 'select'
  | 'multiselect'
  | 'number';

export interface SelectOption {
  label: string;
  value: string;
}

export interface BaseSettingsField {
  key: string;
  label: string;
  description?: string;
  type: SettingsFieldType;
}

export interface TextSettingsField extends BaseSettingsField {
  type: 'text';
  placeholder?: string;
  defaultValue?: string;
  secure?: boolean;
}

export interface ToggleSettingsField extends BaseSettingsField {
  type: 'toggle';
  defaultValue?: boolean;
}

export interface SelectSettingsField extends BaseSettingsField {
  type: 'select';
  options: SelectOption[];
  defaultValue?: string;
}

export interface MultiSelectSettingsField extends BaseSettingsField {
  type: 'multiselect';
  options: SelectOption[];
  defaultValue?: string[];
}

export interface NumberSettingsField extends BaseSettingsField {
  type: 'number';
  min?: number;
  max?: number;
  step?: number;
  defaultValue?: number;
}

export type SettingsField =
  | TextSettingsField
  | ToggleSettingsField
  | SelectSettingsField
  | MultiSelectSettingsField
  | NumberSettingsField;

export interface ProviderKvStore {
  get: <T = unknown>(key: string) => Promise<T | undefined>;
  set: (key: string, value: unknown) => Promise<void>;
  delete: (key: string) => Promise<boolean>;
  keys: () => Promise<string[]>;
  clear: () => Promise<void>;
}

export type ProviderContext = {
  animeUnityUnifiedEpisodes?: boolean;
  axios: AxiosStatic;
  Crypto: typeof Crypto;
  getBaseUrl: (providerValue: string) => Promise<string>;
  commonHeaders: Record<string, string>;
  cheerio: typeof cheerio;
  cache?: {
    getString: (key: string) => string | undefined;
    setString: (key: string, value: string) => void;
    delete?: (key: string) => void;
  };
  fileCache?: {
    read: (key: string) => Promise<{value: string; updatedAt: number} | undefined>;
    write: (key: string, value: string) => Promise<void>;
  };
  extractors: {
    hubcloudExtracter: (link: string, signal: AbortSignal) => Promise<Stream[]>;
    gofileExtracter: (id: string) => Promise<{
      link: string;
      token: string;
    }>;
    superVideoExtractor: (data: any) => Promise<string>;
    gdFlixExtracter: (link: string, signal: AbortSignal) => Promise<Stream[]>;
  };
  openWebView: (
    url: string,
    options?: OpenWebViewOptions,
  ) => Promise<OpenWebViewResult>;
  kvStore: ProviderKvStore;
};

export type ISO639_1 =
  | 'aa'
  | 'ab'
  | 'ae'
  | 'af'
  | 'ak'
  | 'am'
  | 'an'
  | 'ar'
  | 'as'
  | 'av'
  | 'ay'
  | 'az'
  | 'ba'
  | 'be'
  | 'bg'
  | 'bi'
  | 'bm'
  | 'bn'
  | 'bo'
  | 'br'
  | 'bs'
  | 'ca'
  | 'ce'
  | 'ch'
  | 'co'
  | 'cr'
  | 'cs'
  | 'cu'
  | 'cv'
  | 'cy'
  | 'da'
  | 'de'
  | 'dv'
  | 'dz'
  | 'ee'
  | 'el'
  | 'en'
  | 'eo'
  | 'es'
  | 'et'
  | 'eu'
  | 'fa'
  | 'ff'
  | 'fi'
  | 'fj'
  | 'fo'
  | 'fr'
  | 'fy'
  | 'ga'
  | 'gd'
  | 'gl'
  | 'gn'
  | 'gu'
  | 'gv'
  | 'ha'
  | 'he'
  | 'hi'
  | 'ho'
  | 'hr'
  | 'ht'
  | 'hu'
  | 'hy'
  | 'hz'
  | 'ia'
  | 'id'
  | 'ie'
  | 'ig'
  | 'ii'
  | 'ik'
  | 'io'
  | 'is'
  | 'it'
  | 'iu'
  | 'ja'
  | 'jv'
  | 'ka'
  | 'kg'
  | 'ki'
  | 'kj'
  | 'kk'
  | 'kl'
  | 'km'
  | 'kn'
  | 'ko'
  | 'kr'
  | 'ks'
  | 'ku'
  | 'kv'
  | 'kw'
  | 'ky'
  | 'la'
  | 'lb'
  | 'lg'
  | 'li'
  | 'ln'
  | 'lo'
  | 'lt'
  | 'lu'
  | 'lv'
  | 'mg'
  | 'mh'
  | 'mi'
  | 'mk'
  | 'ml'
  | 'mn'
  | 'mr'
  | 'ms'
  | 'mt'
  | 'my'
  | 'na'
  | 'nb'
  | 'nd'
  | 'ne'
  | 'ng'
  | 'nl'
  | 'nn'
  | 'no'
  | 'nr'
  | 'nv'
  | 'ny'
  | 'oc'
  | 'oj'
  | 'om'
  | 'or'
  | 'os'
  | 'pa'
  | 'pi'
  | 'pl'
  | 'ps'
  | 'pt'
  | 'qu'
  | 'rm'
  | 'rn'
  | 'ro'
  | 'ru'
  | 'rw'
  | 'sa'
  | 'sc'
  | 'sd'
  | 'se'
  | 'sg'
  | 'si'
  | 'sk'
  | 'sl'
  | 'sm'
  | 'sn'
  | 'so'
  | 'sq'
  | 'sr'
  | 'ss'
  | 'st'
  | 'su'
  | 'sv'
  | 'sw'
  | 'ta'
  | 'te'
  | 'tg'
  | 'th'
  | 'ti'
  | 'tk'
  | 'tl'
  | 'tn'
  | 'to'
  | 'tr'
  | 'ts'
  | 'tt'
  | 'tw'
  | 'ty'
  | 'ug'
  | 'uk'
  | 'ur'
  | 'uz'
  | 've'
  | 'vi'
  | 'vo'
  | 'wa'
  | 'wo'
  | 'xh'
  | 'yi'
  | 'yo'
  | 'za'
  | 'zh'
  | 'zu';
