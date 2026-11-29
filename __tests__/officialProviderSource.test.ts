import axios from 'axios';
import {beforeEach, describe, expect, it, jest} from '@jest/globals';
import {OFFICIAL_PROVIDER_SOURCE} from '../src/lib/providers/officialProviderSource';
import {createProviderKvStore} from '../src/lib/providers/providerKvStore';
import {extensionManager} from '../src/lib/services/ExtensionManager';
import useContentStore from '../src/lib/zustand/contentStore';
import {
  extensionStorage,
  type ProviderExtension,
} from '../src/lib/storage/extensionStorage';
import {
  mainStorage,
  providerKvStorage,
} from '../src/lib/storage/StorageService';

const legacySource = {
  author: 'Nokitomo',
  url: 'https://raw.githubusercontent.com/Nokitomo/vega-providers/refs/heads/main',
};
const customSource = {
  author: 'Custom',
  url: 'https://raw.githubusercontent.com/Custom/vega-providers/refs/heads/main',
};
const installed: ProviderExtension = {
  value: 'animeunity',
  display_name: 'AnimeUnity',
  source: legacySource,
  version: '1.3.38',
  icon: 'https://cdn.jsdelivr.net/gh/Nokitomo/vega-providers@main/assets/animeunity.png',
  disabled: false,
  type: 'anime',
  installed: true,
  installedAt: 123,
};

describe('official provider source migration', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    mainStorage.clearAll();
    providerKvStorage.clearAll();
  });

  it('uses the new endpoint on a fresh install', async () => {
    const get = jest.spyOn(axios, 'get').mockResolvedValue({data: []});
    await extensionManager.initialize();
    expect(extensionStorage.getProviderSource()).toEqual(
      OFFICIAL_PROVIDER_SOURCE,
    );
    expect(get).toHaveBeenCalledWith(
      `${OFFICIAL_PROVIDER_SOURCE.url}/manifest.json`,
      expect.anything(),
    );
  });

  it.each(['Nokitomo', 'nokitom0'])(
    'updates stored endpoints and icons from %s while preserving settings and source selection',
    async owner => {
      const previousSource = {
        ...legacySource,
        url: `https://raw.githubusercontent.com/${owner}/vega-providers/refs/heads/main`,
      };
      const legacyProvider = {
        ...installed,
        source: previousSource,
        icon: `https://cdn.jsdelivr.net/gh/${owner}/vega-providers@main/assets/animeunity.png`,
      };
      const otherProvider = {...installed, source: customSource, icon: ''};
      extensionStorage.addProviderSources(
        previousSource.author,
        previousSource.url,
      );
      extensionStorage.addProviderSources(
        customSource.author,
        customSource.url,
      );
      extensionStorage.setDefaultProviderSource(customSource.author);
      extensionStorage.setInstalledProviders([legacyProvider, otherProvider]);
      extensionStorage.setAvailableProviders(previousSource.author, [
        legacyProvider,
      ]);
      extensionStorage.setManifestCache([legacyProvider], previousSource.author);
      extensionStorage.setManifestCache([otherProvider], customSource.author);
      const settings = createProviderKvStore(
        installed.value,
        previousSource.author,
      );
      await settings.set('savedOption', 'saved-value');

      await extensionManager.initialize();
      await extensionManager.initialize();

      const updated = {
        ...legacyProvider,
        source: {...previousSource, url: OFFICIAL_PROVIDER_SOURCE.url},
        icon: 'https://cdn.jsdelivr.net/gh/n0kito/vega-providers@main/assets/animeunity.png',
      };
      expect(extensionStorage.getInstalledProviders()).toEqual([
        updated,
        otherProvider,
      ]);
      expect(
        extensionStorage.getAvailableProviders(previousSource.author),
      ).toEqual([updated]);
      expect(extensionStorage.getManifestCache(previousSource.author)).toEqual([
        updated,
      ]);
      expect(extensionStorage.getProviderSource()).toEqual({
        ...customSource,
        isDefault: true,
      });
      expect(extensionStorage.getProviderSources()[0]).toEqual({
        ...OFFICIAL_PROVIDER_SOURCE,
        isDefault: false,
      });
      await expect(settings.get('savedOption')).resolves.toBe('saved-value');
    },
  );

  it('migrates the selected provider saved by version 1 of the content store', async () => {
    const provider = {
      ...installed,
      source: {
        ...legacySource,
        url: 'https://raw.githubusercontent.com/nokitom0/vega-providers/refs/heads/main',
      },
    };
    const options = useContentStore.persist.getOptions();
    expect(options.version).toBe(2);
    const migrated = await options.migrate?.(
      {provider, activeExtensionProvider: provider},
      1,
    );
    const expected = expect.objectContaining({
      source: {...legacySource, url: OFFICIAL_PROVIDER_SOURCE.url},
    });
    expect(migrated).toEqual({
      provider: expected,
      activeExtensionProvider: expected,
    });
  });

  it('redirects a legacy source passed directly to a refresh', async () => {
    const get = jest.spyOn(axios, 'get').mockResolvedValue({data: []});
    await extensionManager.fetchManifest(legacySource, true);
    expect(get).toHaveBeenCalledWith(
      `${OFFICIAL_PROVIDER_SOURCE.url}/manifest.json`,
      expect.anything(),
    );
  });
});
