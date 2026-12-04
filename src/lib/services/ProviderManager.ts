import {Alert, Platform, ToastAndroid} from 'react-native';
import axios from 'axios';
import {createProviderContext} from '../providers/providerContext';
import {
  ArchiveFilters,
  Catalog,
  ContentInventory,
  EpisodeInventory,
  SeriesEpisodeInventory,
  EpisodeLink,
  Info,
  Post,
  ProviderContext,
  SettingsField,
  Stream,
} from '../providers/types';
import {extensionManager} from './ExtensionManager';
import i18n from '../../i18n';
import {extensionStorage} from '../storage/extensionStorage';
import {clearProviderKvStore} from '../providers/providerKvStore';
import {usesAppTmdbApiKey} from '../storage/tmdbApiKeyStorage';
import {installPerfAxiosTrace, measurePerfSync, perfTrace, traceAsync} from '../utils/perfTrace';

export class ProviderManager {
  private readonly moduleExportsCache = new Map<string, any>();
  private readonly settingsSchemaCache = new Map<string, SettingsField[]>();
  private readonly providerContextCache = new Map<
    string,
    {version?: string; metaModule?: string; context: ProviderContext}
  >();

  clearRuntimeCaches = (): void => {
    this.providerContextCache.clear();
  };

  private getProviderContext(
    providerValue: string,
    sourceAuthor?: string,
  ): ProviderContext {
    const module = extensionManager.getProviderModules(
      providerValue,
      sourceAuthor,
    );
    const author = module?.sourceAuthor || sourceAuthor;
    const key = `${author || 'legacy'}:${providerValue}`;
    const cached = this.providerContextCache.get(key);
    if (
      cached &&
      cached.version === module?.version &&
      cached.metaModule === module?.modules.meta
    ) {
      return cached.context;
    }
    const context = createProviderContext(providerValue, author);
    if (providerValue === 'animeunity' || providerValue === 'streamcenter') {
      context.animeUnityUnifiedEpisodes = true;
    }
    this.providerContextCache.set(key, {
      version: module?.version,
      metaModule: module?.modules.meta,
      context,
    });
    return context;
  }

  private getProviderErrorMessage(
    error: unknown,
    fallbackKey: string,
    params: Record<string, string>,
  ): string {
    if (error instanceof Error && error.message) {
      return error.message;
    }

    if (typeof error === 'string' && error.trim()) {
      return error.trim();
    }

    return i18n.t(fallbackKey, params);
  }

  private createExecutionContext() {
    return {
      exports: {},
      require: () => ({}), // Mock require function
      module: {exports: {}},
      console,
      Promise,
      __awaiter: (thisArg: any, _arguments: any, P: any, generator: any) => {
        function adopt(value: any) {
          return value instanceof P
            ? value
            : new P(function (resolve: any) {
                resolve(value);
              });
        }
        return new (P || (P = Promise))(function (resolve: any, reject: any) {
          function fulfilled(value: any) {
            try {
              step(generator.next(value));
            } catch (e) {
              reject(e);
            }
          }
          function rejected(value: any) {
            try {
              step(generator.throw(value));
            } catch (e) {
              reject(e);
            }
          }
          function step(result: any) {
            result.done
              ? resolve(result.value)
              : adopt(result.value).then(fulfilled, rejected);
          }
          step((generator = generator.apply(thisArg, _arguments || [])).next());
        });
      },
      Object,
    };
  }

  private executeModule(moduleCode: string, ...args: any[]): any {
    const cached = this.moduleExportsCache.get(moduleCode);
    if (cached) {
      return cached;
    }
    perfTrace('provider_module_cache_miss', {codeBytes: moduleCode.length});
    return measurePerfSync('provider_module_eval', {}, () => {
      const context = this.createExecutionContext();

      const executeModule = new Function(
        'context',
        ...Array.from({length: args.length}, (_, i) => `arg${i}`),
        `
        const exports = context.exports;
        const __awaiter = context.__awaiter;
        const Object = context.Object;
        const console = context.console;
        const Promise = context.Promise;

        ${moduleCode}

        return exports;
        `,
      );
      const moduleExports = executeModule(context, ...args);
      this.moduleExportsCache.set(moduleCode, moduleExports);
      return moduleExports;
    });
  }
  getCatalog = ({providerValue}: {providerValue: string}): Catalog[] => {
    // Use extensionManager which now handles test mode automatically
    const catalogModule =
      extensionManager.getProviderModules(providerValue)?.modules.catalog;
    if (!catalogModule) {
      return [];
    }
    try {
      const moduleExports = this.executeModule(catalogModule);

      // Return the catalog array directly from exports
      return moduleExports.catalog || [];
    } catch (error) {
      console.error('Error loading catalog:', error);
      console.error('Module content:', catalogModule);
      throw new Error(
        i18n.t('Invalid catalog module for provider: {{provider}}', {
          provider: providerValue,
        }),
      );
    }
  };
  getGenres = ({providerValue}: {providerValue: string}): Catalog[] => {
    // Use extensionManager which now handles test mode automatically
    const catalogModule =
      extensionManager.getProviderModules(providerValue)?.modules.catalog;
    if (!catalogModule) {
      return [];
    }
    try {
      const moduleExports = this.executeModule(catalogModule);

      // Return the genres array directly from exports
      return moduleExports.genres || [];
    } catch (error) {
      console.error('Error loading genres:', error);
      console.error('Module content:', catalogModule);
      throw new Error(
        i18n.t('Invalid catalog module for provider: {{provider}}', {
          provider: providerValue,
        }),
      );
    }
  };
  getArchiveFilters = ({
    providerValue,
  }: {
    providerValue: string;
  }): ArchiveFilters => {
    const catalogModule =
      extensionManager.getProviderModules(providerValue)?.modules.catalog;
    if (!catalogModule) {
      return {};
    }
    try {
      const moduleExports = this.executeModule(catalogModule);
      const filters = moduleExports.archiveFilters;
      return filters && typeof filters === 'object' ? filters : {};
    } catch (error) {
      console.error('Error loading archive filters:', error);
      throw new Error(
        i18n.t('Invalid catalog module for provider: {{provider}}', {
          provider: providerValue,
        }),
      );
    }
  };
  getPosts = async ({
    filter,
    page,
    providerValue,
    signal,
    limit,
  }: {
    filter: string;
    page: number;
    providerValue: string;
    signal: AbortSignal;
    limit?: number;
  }): Promise<Post[]> => {
    const providerContext = this.getProviderContext(providerValue);
    // Use extensionManager which now handles test mode automatically
    const getPostsModule =
      extensionManager.getProviderModules(providerValue)?.modules.posts;
    if (!getPostsModule) {
      throw new Error(
        i18n.t('No posts module found for provider: {{provider}}', {
          provider: providerValue,
        }),
      );
    }
    try {
      const moduleExports = this.executeModule(
        getPostsModule,
        filter,
        page,
        providerValue,
        signal,
        providerContext,
      );

      // Call the getPosts function
      return await traceAsync('provider.posts', {provider: providerValue}, () =>
        moduleExports.getPosts({
          filter,
          page,
          providerValue,
          signal,
          providerContext,
          ...(limit === undefined ? {} : {limit}),
        }),
      );
    } catch (error) {
      console.error('Error in posts function:', error);
      throw new Error(
        this.getProviderErrorMessage(
          error,
          'Failed to get posts from provider: {{provider}}',
          {provider: providerValue},
        ),
      );
    }
  };
  getSearchPosts = async ({
    searchQuery,
    page,
    providerValue,
    signal,
  }: {
    searchQuery: string;
    page: number;
    providerValue: string;
    signal: AbortSignal;
  }): Promise<Post[]> => {
    const providerContext = this.getProviderContext(providerValue);
    // Use extensionManager which now handles test mode automatically
    const getPostsModule =
      extensionManager.getProviderModules(providerValue)?.modules.posts;
    if (!getPostsModule) {
      throw new Error(
        i18n.t('No posts module found for provider: {{provider}}', {
          provider: providerValue,
        }),
      );
    }
    try {
      const moduleExports = this.executeModule(
        getPostsModule,
        searchQuery,
        page,
        providerValue,
        signal,
        providerContext,
      );

      // Call the getSearchPosts function
      return await moduleExports.getSearchPosts({
        searchQuery,
        page,
        providerValue,
        signal,
        providerContext,
      });
    } catch (error) {
      console.error('Error in search posts function:', error);
      throw new Error(
        this.getProviderErrorMessage(
          error,
          'Failed to search posts from provider: {{provider}}',
          {provider: providerValue},
        ),
      );
    }
  };
  getMetaData = async ({
    link,
    provider,
    purpose = 'full',
  }: {
    link: string;
    provider: string;
    purpose?: 'full' | 'hero';
  }): Promise<Info> => {
    const providerContext = this.getProviderContext(provider);
    // Use extensionManager which now handles test mode automatically
    const getMetaDataModule =
      extensionManager.getProviderModules(provider)?.modules.meta;
    if (!getMetaDataModule) {
      throw new Error(
        i18n.t('No meta data module found for provider: {{provider}}', {
          provider,
        }),
      );
    }
    try {
      const moduleExports = this.executeModule(
        getMetaDataModule,
        link,
        provider,
        purpose,
        providerContext,
      );

      // Call the getMetaData function
      return await traceAsync(
        'provider.meta',
        {provider, purpose},
        () =>
          moduleExports.getMeta({
            link,
            provider,
            purpose,
            deferTrailer: true,
            providerContext,
          }),
      );
    } catch (error) {
      console.error('Error in meta data function:', error);
      throw new Error(
        this.getProviderErrorMessage(
          error,
          'Failed to get metadata from provider: {{provider}}',
          {provider},
        ),
      );
    }
  };
  getContentInventory = async ({
    link,
    providerValue,
  }: {
    link: string;
    providerValue: string;
  }): Promise<ContentInventory | undefined> => {
    const moduleCode =
      extensionManager.getProviderModules(providerValue)?.modules.meta;
    if (!moduleCode) {
      return undefined;
    }
    const providerContext = this.getProviderContext(providerValue);
    const moduleExports = this.executeModule(moduleCode);
    if (typeof moduleExports.getContentInventory !== 'function') {
      return undefined;
    }
    return moduleExports.getContentInventory({
      link,
      provider: providerValue,
      providerContext,
    });
  };
  getArtwork = async ({
    link,
    provider,
    fields = ['poster'],
    failedUrls,
    hints,
    imageSize = 'original',
  }: {
    link: string;
    provider: string;
    fields?: Array<'logo' | 'poster' | 'background'>;
    failedUrls?: string[];
    hints?: Post['artworkHints'];
    imageSize?: 'original' | 'w300' | 'w780';
  }): Promise<{
    logo?: string;
    poster?: string;
    background?: string;
    resolved?: boolean;
  }> => {
    const providerContext = this.getProviderContext(provider);
    const metaModule =
      extensionManager.getProviderModules(provider)?.modules.meta;
    if (!metaModule) {
      return {};
    }
    try {
      const moduleExports = this.executeModule(
        metaModule,
        link,
        provider,
        providerContext,
      );
      if (typeof moduleExports.getArtwork === 'function') {
        return await traceAsync('provider.artwork', {provider}, () =>
          moduleExports.getArtwork({
            link,
            fields,
            failedUrls,
            hints,
            imageSize,
            providerContext,
          }),
        );
      }
      return {};
    } catch (error) {
      console.warn('Artwork lookup failed:', error);
      return {};
    }
  };
  getEpisodeThumbnail = async ({
    link,
    provider,
    seasonNumber,
    episodeNumber,
    failedUrls,
  }: {
    link: string;
    provider: string;
    seasonNumber: number;
    episodeNumber: number;
    failedUrls: string[];
  }): Promise<string | undefined> => {
    const metaModule = extensionManager.getProviderModules(provider)?.modules.meta;
    if (!metaModule) {return undefined;}
    const providerContext = this.getProviderContext(provider);
    const moduleExports = this.executeModule(metaModule, link, provider, providerContext);
    if (typeof moduleExports.getEpisodeThumbnail !== 'function') {return undefined;}
    const result: unknown = await traceAsync('provider.episodeArtwork', {provider}, () =>
      moduleExports.getEpisodeThumbnail({link, seasonNumber, episodeNumber, failedUrls, providerContext}),
    );
    return result && typeof result === 'object' && 'thumbnail' in result &&
      typeof result.thumbnail === 'string' ? result.thumbnail : undefined;
  };

  getTrailerLookup = (provider: string, link: string) => {
    const metaModule = extensionManager.getProviderModules(provider)?.modules.meta;
    if (!metaModule) {return undefined;}
    try {
      const {getTrailer, supportsTrailerLookup} = this.executeModule(metaModule);
      if (typeof getTrailer !== 'function' ||
          (typeof supportsTrailerLookup === 'function' && !supportsTrailerLookup(link))) {
        return undefined;
      }
      return (info: Info): Promise<string | undefined> =>
        traceAsync('provider.trailer', {provider}, () => getTrailer({
          link,
          info,
          providerContext: this.getProviderContext(provider),
        }));
    } catch {
      return undefined;
    }
  };

  getStream = async ({
    link,
    type,
    signal,
    providerValue,
  }: {
    link: string;
    type: string;
    signal: AbortSignal;
    providerValue: string;
  }): Promise<any[]> => {
    const providerContext = this.getProviderContext(providerValue);
    // Use extensionManager which now handles test mode automatically
    const getStreamModule =
      extensionManager.getProviderModules(providerValue)?.modules.stream;
    if (!getStreamModule) {
      throw new Error(
        i18n.t('No stream module found for provider: {{provider}}', {
          provider: providerValue,
        }),
      );
    }
    try {
      const moduleExports = this.executeModule(
        getStreamModule,
        link,
        type,
        signal,
        providerContext,
      );

      // Call the getStream function
      return await moduleExports.getStream({
        link,
        type,
        signal,
        providerContext,
      });
    } catch (error) {
      console.error('Error in stream function:', error);
      throw new Error(
        this.getProviderErrorMessage(
          error,
          'Failed to get stream from provider: {{provider}}',
          {provider: providerValue},
        ),
      );
    }
  };
  refreshVidSrcPkPlayback = async ({
    stream,
    previousUrl,
    signal,
    providerValue,
  }: {
    stream: Stream;
    previousUrl?: string;
    signal: AbortSignal;
    providerValue: string;
  }): Promise<Stream | undefined | null> => {
    const moduleCode =
      extensionManager.getProviderModules(providerValue)?.modules.stream;
    if (!stream.vidsrcPk || !moduleCode) {
      return null;
    }
    const {refreshVidSrcPkPlayback} = this.executeModule(moduleCode);
    if (typeof refreshVidSrcPkPlayback !== 'function') {
      return null;
    }
    return refreshVidSrcPkPlayback({
      stream,
      previousUrl,
      signal,
      providerContext: this.getProviderContext(providerValue),
    });
  };
  getEpisodes = async ({
    url,
    providerValue,
    knownEpisodes,
    silent = false,
  }: {
    url: string;
    providerValue: string;
    knownEpisodes?: EpisodeLink[];
    silent?: boolean;
  }): Promise<EpisodeLink[]> => {
    const providerContext = this.getProviderContext(providerValue);
    // Use extensionManager which now handles test mode automatically
    const getEpisodeLinksModule =
      extensionManager.getProviderModules(providerValue)?.modules.episodes;
    if (!getEpisodeLinksModule) {
      throw new Error(
        i18n.t('No episode links module found for provider: {{provider}}', {
          provider: providerValue,
        }),
      );
    }
    try {
      const moduleExports = this.executeModule(
        getEpisodeLinksModule,
        url,
        providerContext,
      );

      // Call the getEpisodes function
      return await traceAsync(
        'provider.episodes',
        {provider: providerValue},
        () => moduleExports.getEpisodes({url, providerContext, knownEpisodes}),
      );
    } catch (error) {
      console.error('Error in episodes function:', error);
      const errorMessage = this.getProviderErrorMessage(
        error,
        'Failed to get episodes from provider: {{provider}}',
        {provider: providerValue},
      );
      if (!silent) {
        if (Platform.OS === 'android') {
          ToastAndroid.show(errorMessage, ToastAndroid.LONG);
        } else {
          Alert.alert(i18n.t('Error'), errorMessage);
        }
      }
      throw new Error(errorMessage);
    }
  };
  getEpisodeInventory = async ({
    url,
    providerValue,
  }: {
    url: string;
    providerValue: string;
  }): Promise<EpisodeInventory | undefined> => {
    const moduleCode =
      extensionManager.getProviderModules(providerValue)?.modules.episodes;
    if (!moduleCode) {
      return undefined;
    }
    const providerContext = this.getProviderContext(providerValue);
    const moduleExports = this.executeModule(moduleCode);
    if (typeof moduleExports.getEpisodeInventory !== 'function') {
      return undefined;
    }
    return moduleExports.getEpisodeInventory({url, providerContext});
  };

  getSeriesEpisodeInventory = async ({
    urls,
    providerValue,
    signal,
  }: {
    urls: string[];
    providerValue: string;
    signal?: AbortSignal;
  }): Promise<SeriesEpisodeInventory | undefined> => {
    if (signal?.aborted) {return undefined;}
    const moduleCode =
      extensionManager.getProviderModules(providerValue)?.modules.episodes;
    if (!moduleCode) {
      return undefined;
    }
    const moduleExports = this.executeModule(moduleCode);
    if (typeof moduleExports.getSeriesEpisodeInventory !== 'function') {
      return undefined;
    }
    const providerContext = this.getProviderContext(providerValue);
    if (!signal) {return moduleExports.getSeriesEpisodeInventory({urls, providerContext});}

    // Scope the signal to this inventory, including calls from older providers.
    // Inherit the normal context and Axios helpers while keeping its client isolated.
    const client = providerContext.axios.create({signal});
    installPerfAxiosTrace(client);
    Object.setPrototypeOf(client, providerContext.axios);
    const requestContext = Object.create(providerContext, {axios: {value: client}});
    return moduleExports.getSeriesEpisodeInventory({urls, providerContext: requestContext});
  };

  getSettingsSchema = async ({
    providerValue,
    sourceAuthor,
  }: {
    providerValue: string;
    sourceAuthor?: string;
  }): Promise<SettingsField[]> => {
    let providerModule = extensionManager.getProviderModules(
      providerValue,
      sourceAuthor,
    );
    let settingsModule = providerModule?.modules.settings;

    if (!settingsModule) {
      const source = sourceAuthor
        ? extensionStorage
            .getProviderSources()
            .find(item => item.author === sourceAuthor)
        : extensionStorage.getProviderSource();

      if (source?.url) {
        try {
          const response = await axios.get(
            `${source.url}/dist/${providerValue}/settings.js`,
            {timeout: 6000},
          );
          if (typeof response.data === 'string' && response.data.trim()) {
            settingsModule = response.data;
            if (providerModule) {
              providerModule = {
                ...providerModule,
                modules: {...providerModule.modules, settings: settingsModule},
                cachedAt: Date.now(),
              };
              extensionStorage.cacheProviderModules(providerModule);
            }
          }
        } catch {
          return [];
        }
      }
    }

    if (!settingsModule) {
      return [];
    }

    const resolvedAuthor = providerModule?.sourceAuthor || sourceAuthor;
    const cacheKey = `${resolvedAuthor || 'legacy'}:${providerValue}:${
      providerModule?.cachedAt || settingsModule.length
    }`;
    const cached = this.settingsSchemaCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    try {
      const moduleExports = this.executeModule(settingsModule);
      if (typeof moduleExports.getSettingsSchema !== 'function') {
        return [];
      }
      const raw = await moduleExports.getSettingsSchema({
        providerContext: this.getProviderContext(
          providerValue,
          resolvedAuthor,
        ),
      });
      if (!Array.isArray(raw)) {
        return [];
      }

      const supportedTypes = new Set([
        'text',
        'toggle',
        'select',
        'multiselect',
        'number',
      ]);
      const schema = raw.filter(
        (field): field is SettingsField =>
          field &&
          typeof field === 'object' &&
          typeof field.key === 'string' &&
          field.key.trim().length > 0 &&
          typeof field.label === 'string' &&
          !(field.key === 'tmdbApiKey' && usesAppTmdbApiKey(providerValue)) &&
          supportedTypes.has(field.type),
      );
      this.settingsSchemaCache.set(cacheKey, schema);
      return schema;
    } catch (error) {
      console.warn(
        `Provider ${providerValue} settings schema failed:`,
        error,
      );
      return [];
    }
  };

  clearProviderStorage = async (
    providerValue: string,
    sourceAuthor?: string,
  ): Promise<void> => {
    await clearProviderKvStore(providerValue, sourceAuthor);
    for (const key of this.settingsSchemaCache.keys()) {
      if (key.includes(`:${providerValue}:`)) {
        this.settingsSchemaCache.delete(key);
      }
    }
  };
}

export const providerManager = new ProviderManager();
