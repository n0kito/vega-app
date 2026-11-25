import axios from 'axios';
import {beforeEach, describe, expect, it, jest} from '@jest/globals';
import {OFFICIAL_PROVIDER_SOURCE} from '../src/lib/providers/officialProviderSource';
import {createProviderKvStore} from '../src/lib/providers/providerKvStore';
import {extensionManager} from '../src/lib/services/ExtensionManager';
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

  it('updates stored endpoints and icons while preserving provider identity and the selected source', async () => {
    const otherProvider = {...installed, source: customSource, icon: ''};
    extensionStorage.addProviderSources(legacySource.author, legacySource.url);
    extensionStorage.addProviderSources(customSource.author, customSource.url);
    extensionStorage.setDefaultProviderSource(customSource.author);
    extensionStorage.setInstalledProviders([installed, otherProvider]);
    extensionStorage.setAvailableProviders(legacySource.author, [installed]);
    extensionStorage.setManifestCache([installed], legacySource.author);
    extensionStorage.setManifestCache([otherProvider], customSource.author);
    const settings = createProviderKvStore(
      installed.value,
      legacySource.author,
    );
    await settings.set('savedOption', 'saved-value');

    await extensionManager.initialize();
    await extensionManager.initialize();

    const updated = {
      ...installed,
      source: {...legacySource, url: OFFICIAL_PROVIDER_SOURCE.url},
      icon: 'https://cdn.jsdelivr.net/gh/nokitom0/vega-providers@main/assets/animeunity.png',
    };
    expect(extensionStorage.getInstalledProviders()).toEqual([
      updated,
      otherProvider,
    ]);
    expect(extensionStorage.getAvailableProviders(legacySource.author)).toEqual(
      [updated],
    );
    expect(extensionStorage.getManifestCache(legacySource.author)).toEqual([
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
