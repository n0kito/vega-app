import {mainStorage, providerKvStorage} from './StorageService';
import {clearProviderKvStore} from '../providers/providerKvStore';
import {clearAnimeUnityFileCache} from '../providers/providerFileCache';
import {measurePerfSync} from '../utils/perfTrace';
import {
  redirectOfficialProvider,
  redirectOfficialProviderSource,
} from '../providers/officialProviderSource';

/**
 * Provider source metadata.
 */
export interface ProviderSource {
  author: string;
  url: string;
  isDefault?: boolean;
}

/**
 * Provider extension metadata.
 */
export interface ProviderExtension {
  value: string;
  display_name: string;
  source?: {author: string; url: string};
  version: string;
  icon: string;
  disabled: boolean;
  type: 'global' | 'english' | 'india' | 'italy' | 'anime' | 'drama';
  installed: boolean;
  hasSettings?: boolean;
  installedAt?: number;
  lastUpdated?: number;
}

/**
 * Provider module cache.
 */
export interface ProviderModule {
  value: string;
  sourceAuthor?: string;
  version: string;
  modules: {
    posts?: string;
    meta?: string;
    stream?: string;
    catalog?: string;
    episodes?: string;
    settings?: string;
  };
  cachedAt: number;
  cacheRevision?: number;
}

export const PROVIDER_MODULE_CACHE_REVISION = 2;

/**
 * Storage keys for extensions.
 */
export enum ExtensionKeys {
  INSTALLED_PROVIDERS = 'installedProviders',
  AVAILABLE_PROVIDERS = 'availableProviders',
  PROVIDER_SOURCES = 'providerSources',
  PROVIDER_MODULES = 'providerModules',
  MANIFEST_CACHE = 'manifestCache',
  LAST_MANIFEST_FETCH = 'lastManifestFetch',
}

/**
 * Extension storage manager.
 */
export class ExtensionStorage {
  private providerModulesSnapshot?: {
    revision: number;
    modules: ProviderModule[];
  };

  private readProviderModules(): ProviderModule[] {
    const revision = mainStorage.getKeyRevision(ExtensionKeys.PROVIDER_MODULES);
    if (this.providerModulesSnapshot?.revision === revision) {
      return this.providerModulesSnapshot.modules;
    }

    const modules =
      mainStorage.getArray<ProviderModule>(ExtensionKeys.PROVIDER_MODULES) ||
      [];
    this.providerModulesSnapshot = {revision, modules};
    return modules;
  }

  private normalizeUrl(url: string): string {
    return url.trim().replace(/\/+$/, '');
  }

  private scopedKey(baseKey: string, author?: string): string {
    if (!author) {
      return baseKey;
    }
    return `${baseKey}_${author}`;
  }

  private isProviderMatch(
    provider: ProviderExtension,
    providerValue: string,
    sourceAuthor?: string,
  ): boolean {
    if (provider.value !== providerValue) {
      return false;
    }
    if (!sourceAuthor) {
      return true;
    }
    return provider.source?.author === sourceAuthor;
  }

  private isModuleMatch(
    module: ProviderModule,
    providerValue: string,
    sourceAuthor?: string,
  ): boolean {
    if (module.value !== providerValue) {
      return false;
    }
    if (!sourceAuthor) {
      return true;
    }
    return module.sourceAuthor === sourceAuthor;
  }

  /**
   * Add or update a provider source.
   */
  addProviderSources(author: string, url: string): void {
    const normalizedAuthor = author.trim();
    const normalizedUrl = this.normalizeUrl(url);
    if (!normalizedAuthor || !normalizedUrl) {
      return;
    }

    const sources =
      mainStorage.getArray<ProviderSource>(ExtensionKeys.PROVIDER_SOURCES) ||
      [];

    const existingIndex = sources.findIndex(s => s.author === normalizedAuthor);
    if (existingIndex >= 0) {
      sources[existingIndex] = {
        ...sources[existingIndex],
        url: normalizedUrl,
      };
    } else {
      sources.push({
        author: normalizedAuthor,
        url: normalizedUrl,
        isDefault: sources.length === 0,
      });
    }

    if (!sources.some(s => s.isDefault) && sources.length > 0) {
      sources[0].isDefault = true;
    }

    mainStorage.setArray(ExtensionKeys.PROVIDER_SOURCES, sources);
  }

  /**
   * Get the default provider source.
   */
  getProviderSource(getDefault = true): ProviderSource | undefined {
    const sources =
      mainStorage.getArray<ProviderSource>(ExtensionKeys.PROVIDER_SOURCES) ||
      [];
    if (sources.length === 0) {
      return undefined;
    }
    return getDefault
      ? sources.find(s => s.isDefault) || sources[0]
      : sources[0];
  }

  /**
   * Get all provider sources.
   */
  getProviderSources(): ProviderSource[] {
    return (
      mainStorage.getArray<ProviderSource>(ExtensionKeys.PROVIDER_SOURCES) || []
    );
  }

  migrateOfficialProviderSource(): void {
    const sources = this.getProviderSources();
    const updatedSources = sources.map(redirectOfficialProviderSource);
    if (updatedSources.some((source, index) => source !== sources[index])) {
      mainStorage.setArray(ExtensionKeys.PROVIDER_SOURCES, updatedSources);
    }

    const migrateProviders = (key: string) => {
      const providers = mainStorage.getArray<ProviderExtension>(key) || [];
      const updated = providers.map(redirectOfficialProvider);
      if (updated.some((provider, index) => provider !== providers[index])) {
        mainStorage.setArray(key, updated);
      }
    };
    migrateProviders(ExtensionKeys.INSTALLED_PROVIDERS);
    for (const author of ['', ...sources.map(source => source.author)]) {
      migrateProviders(this.scopedKey(ExtensionKeys.AVAILABLE_PROVIDERS, author));
      migrateProviders(this.scopedKey(ExtensionKeys.MANIFEST_CACHE, author));
    }
  }

  /**
   * Remove provider source.
   */
  removeProviderSource(author: string): void {
    const sources =
      mainStorage.getArray<ProviderSource>(ExtensionKeys.PROVIDER_SOURCES) ||
      [];
    const removedDefault = sources.find(s => s.author === author)?.isDefault;
    const filtered = sources.filter(s => s.author !== author);

    if (
      filtered.length > 0 &&
      (removedDefault || !filtered.some(s => s.isDefault))
    ) {
      filtered[0] = {...filtered[0], isDefault: true};
      for (let i = 1; i < filtered.length; i += 1) {
        filtered[i] = {...filtered[i], isDefault: false};
      }
    }

    mainStorage.setArray(ExtensionKeys.PROVIDER_SOURCES, filtered);
  }

  /**
   * Set default provider source.
   */
  setDefaultProviderSource(author: string): void {
    const sources =
      mainStorage.getArray<ProviderSource>(ExtensionKeys.PROVIDER_SOURCES) ||
      [];
    if (!sources.some(s => s.author === author)) {
      return;
    }

    const updated = sources.map(s => ({
      ...s,
      isDefault: s.author === author,
    }));
    mainStorage.setArray(ExtensionKeys.PROVIDER_SOURCES, updated);
  }

  /**
   * Get installed providers.
   */
  getInstalledProviders(): ProviderExtension[] {
    return (
      mainStorage.getArray<ProviderExtension>(
        ExtensionKeys.INSTALLED_PROVIDERS,
      ) || []
    );
  }

  /**
   * Set installed providers.
   */
  setInstalledProviders(providers: ProviderExtension[]): void {
    mainStorage.setArray(ExtensionKeys.INSTALLED_PROVIDERS, providers);
  }

  /**
   * Get available providers for a source.
   */
  getAvailableProviders(author = ''): ProviderExtension[] {
    const providers =
      mainStorage.getArray<ProviderExtension>(
        this.scopedKey(ExtensionKeys.AVAILABLE_PROVIDERS, author),
      ) || [];

    if (providers.length === 0 && author) {
      return (
        mainStorage.getArray<ProviderExtension>(
          ExtensionKeys.AVAILABLE_PROVIDERS,
        ) || []
      );
    }

    return providers;
  }

  /**
   * Set available providers for a source.
   */
  setAvailableProviders(
    authorOrProviders: string | ProviderExtension[],
    providers?: ProviderExtension[],
  ): void {
    if (Array.isArray(authorOrProviders)) {
      mainStorage.setArray(
        ExtensionKeys.AVAILABLE_PROVIDERS,
        authorOrProviders,
      );
      return;
    }

    mainStorage.setArray(
      this.scopedKey(ExtensionKeys.AVAILABLE_PROVIDERS, authorOrProviders),
      providers || [],
    );
  }

  /**
   * Install a provider.
   */
  installProvider(provider: ProviderExtension): void {
    const installed = this.getInstalledProviders();
    const existing = installed.find(
      p =>
        p.value === provider.value &&
        (p.source?.author || '') === (provider.source?.author || ''),
    );

    if (existing) {
      Object.assign(existing, {
        ...provider,
        installed: true,
        installedAt: existing.installedAt,
        lastUpdated: Date.now(),
      });
    } else {
      installed.push({
        ...provider,
        installed: true,
        installedAt: Date.now(),
      });
    }

    this.setInstalledProviders(installed);
  }

  /**
   * Uninstall a provider.
   */
  uninstallProvider(providerValue: string, sourceAuthor?: string): void {
    const installed = this.getInstalledProviders();
    const removed = installed.filter(p =>
      this.isProviderMatch(p, providerValue, sourceAuthor),
    );
    const filtered = installed.filter(
      p => !this.isProviderMatch(p, providerValue, sourceAuthor),
    );
    this.setInstalledProviders(filtered);

    // Also remove cached modules.
    this.removeProviderModules(providerValue, sourceAuthor);
    clearProviderKvStore(providerValue, sourceAuthor).catch(error => {
      console.warn('Failed to clear provider settings:', error);
    });
    if (providerValue === 'animeunity' || providerValue === 'streamcenter') {
      const removedAuthors = new Set(
        removed.map(provider => provider.source?.author || 'legacy'),
      );
      removedAuthors.forEach(author => {
        const stillNeeded = filtered.some(provider =>
          (provider.value === 'animeunity' || provider.value === 'streamcenter') &&
          (provider.source?.author || 'legacy') === author,
        );
        if (!stillNeeded) {
          clearAnimeUnityFileCache(author).catch(error => {
            console.warn('Failed to clear shared AniBridge file cache:', error);
          });
        }
      });
    }
  }

  /**
   * Check if provider is installed.
   */
  isProviderInstalled(providerValue: string, sourceAuthor?: string): boolean {
    const installed = this.getInstalledProviders();
    return installed.some(p =>
      this.isProviderMatch(p, providerValue, sourceAuthor),
    );
  }

  /**
   * Get provider modules cache.
   */
  getProviderModules(
    providerValue: string,
    sourceAuthor?: string,
  ): ProviderModule | undefined {
    return measurePerfSync('provider_modules.read', {provider: providerValue}, () => {
      const allModules = this.readProviderModules();
      const providerMatches = allModules.filter(m => m.value === providerValue);

      if (providerMatches.length === 0) {
        return undefined;
      }

      if (sourceAuthor) {
        const exactMatch = providerMatches.find(
          m => m.sourceAuthor === sourceAuthor,
        );
        if (exactMatch) {
          return exactMatch;
        }

        return providerMatches.find(m => !m.sourceAuthor);
      }

      const activeSourceAuthor = this.getProviderSource()?.author;
      if (activeSourceAuthor) {
        const activeSourceMatch = providerMatches.find(
          m => m.sourceAuthor === activeSourceAuthor,
        );
        if (activeSourceMatch) {
          return activeSourceMatch;
        }
      }

      // Prefer source-scoped cache over legacy unscoped entries.
      const scopedMatches = providerMatches.filter(m => !!m.sourceAuthor);
      if (scopedMatches.length > 0) {
        return scopedMatches.reduce((latest, current) =>
          current.cachedAt > latest.cachedAt ? current : latest,
        );
      }

      return providerMatches.reduce((latest, current) =>
        current.cachedAt > latest.cachedAt ? current : latest,
      );
    });
  }

  /**
   * Cache provider modules.
   */
  cacheProviderModules(modules: ProviderModule): void {
    const allModules =
      mainStorage.getArray<ProviderModule>(ExtensionKeys.PROVIDER_MODULES) ||
      [];

    const existingIndex = allModules.findIndex(
      m =>
        m.value === modules.value &&
        (m.sourceAuthor || '') === (modules.sourceAuthor || ''),
    );

    if (existingIndex >= 0) {
      allModules[existingIndex] = modules;
    } else {
      allModules.push(modules);
    }

    mainStorage.setArray(ExtensionKeys.PROVIDER_MODULES, allModules);
    this.providerModulesSnapshot = undefined;
  }

  /**
   * Remove provider modules from cache.
   */
  removeProviderModules(providerValue: string, sourceAuthor?: string): void {
    const allModules =
      mainStorage.getArray<ProviderModule>(ExtensionKeys.PROVIDER_MODULES) ||
      [];

    const filtered = allModules.filter(
      m => !this.isModuleMatch(m, providerValue, sourceAuthor),
    );
    mainStorage.setArray(ExtensionKeys.PROVIDER_MODULES, filtered);
    this.providerModulesSnapshot = undefined;
  }

  /**
   * Get manifest cache.
   */
  getManifestCache(author?: string): ProviderExtension[] {
    const manifest =
      mainStorage.getArray<ProviderExtension>(
        this.scopedKey(ExtensionKeys.MANIFEST_CACHE, author),
      ) || [];

    if (manifest.length === 0 && author) {
      return (
        mainStorage.getArray<ProviderExtension>(ExtensionKeys.MANIFEST_CACHE) ||
        []
      );
    }

    return manifest;
  }

  /**
   * Set manifest cache.
   */
  setManifestCache(manifest: ProviderExtension[], author?: string): void {
    mainStorage.setArray(
      this.scopedKey(ExtensionKeys.MANIFEST_CACHE, author),
      manifest,
    );
    mainStorage.setNumber(
      this.scopedKey(ExtensionKeys.LAST_MANIFEST_FETCH, author),
      Date.now(),
    );
  }

  /**
   * Get last manifest fetch time.
   */
  getLastManifestFetch(author?: string): number {
    const scopedFetch =
      mainStorage.getNumber(
        this.scopedKey(ExtensionKeys.LAST_MANIFEST_FETCH, author),
      ) || 0;

    if (!scopedFetch && author) {
      return mainStorage.getNumber(ExtensionKeys.LAST_MANIFEST_FETCH) || 0;
    }

    return scopedFetch;
  }

  /**
   * Check if manifest cache is expired (24 hours).
   */
  isManifestCacheExpired(author?: string): boolean {
    const lastFetch = this.getLastManifestFetch(author);
    const now = Date.now();
    const twentyFourHours = 24 * 60 * 60 * 1000;
    return now - lastFetch > twentyFourHours;
  }

  /**
   * Get providers that need updates.
   */
  getProvidersNeedingUpdate(author?: string): ProviderExtension[] {
    const activeAuthor = author || this.getProviderSource()?.author || '';
    const installed = activeAuthor
      ? this.getInstalledProviders().filter(
          p => p.source?.author === activeAuthor,
        )
      : this.getInstalledProviders();
    const available = this.getAvailableProviders(activeAuthor);

    return installed.filter(installedProvider => {
      const availableProvider = available.find(
        p => p.value === installedProvider.value,
      );
      return (
        availableProvider &&
        availableProvider.version !== installedProvider.version
      );
    });
  }

  /**
   * Clear all extension data.
   */
  clearAll(): void {
    const sources = this.getProviderSources();

    mainStorage.delete(ExtensionKeys.INSTALLED_PROVIDERS);
    mainStorage.delete(ExtensionKeys.AVAILABLE_PROVIDERS);
    mainStorage.delete(ExtensionKeys.PROVIDER_MODULES);
    this.providerModulesSnapshot = undefined;
    mainStorage.delete(ExtensionKeys.MANIFEST_CACHE);
    mainStorage.delete(ExtensionKeys.LAST_MANIFEST_FETCH);

    sources.forEach(source => {
      mainStorage.delete(
        this.scopedKey(ExtensionKeys.AVAILABLE_PROVIDERS, source.author),
      );
      mainStorage.delete(
        this.scopedKey(ExtensionKeys.MANIFEST_CACHE, source.author),
      );
      mainStorage.delete(
        this.scopedKey(ExtensionKeys.LAST_MANIFEST_FETCH, source.author),
      );
    });

    mainStorage.delete(ExtensionKeys.PROVIDER_SOURCES);
    providerKvStorage.clearAll();
  }
}

/**
 * Global extension storage instance.
 */
export const extensionStorage = new ExtensionStorage();
