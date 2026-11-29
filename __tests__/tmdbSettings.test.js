const mockRunSync = jest.fn();
const mockExecSync = jest.fn();
jest.mock('expo-sqlite', () => ({
  openDatabaseSync: jest.fn(() => ({
    execSync: mockExecSync,
    getAllSync: () => [{name: 'kind'}, {name: 'provider_version'}],
    runSync: mockRunSync,
  })),
}));

const {mainStorage, secureStorage} = require('../src/lib/storage/StorageService');
const {saveAppTmdbApiKey} = require('../src/lib/services/appTmdbSettings');
const {providerManager} = require('../src/lib/services/ProviderManager');

beforeEach(() => {
  mainStorage.clearAll();
  secureStorage.clearAll();
  mockRunSync.mockClear();
});

test('changing or removing the key invalidates only provider metadata', () => {
  const clearRuntime = jest.spyOn(providerManager, 'clearRuntimeCaches');
  try {
    expect(saveAppTmdbApiKey('first-key')).toBe(true);
    expect(mockExecSync).toHaveBeenCalledWith(
      'ALTER TABLE metadata_records ADD COLUMN catalog_revision TEXT',
    );
    expect(mockRunSync).toHaveBeenCalledWith(
      expect.stringContaining('DELETE FROM metadata_records'),
      ['%:animeunity', '%:altadefinizionez', '%:streamingunity', '%:streamcenter'],
    );
    expect(clearRuntime).toHaveBeenCalledTimes(1);
    expect(saveAppTmdbApiKey('first-key')).toBe(false);
    expect(clearRuntime).toHaveBeenCalledTimes(1);
    expect(saveAppTmdbApiKey('')).toBe(true);
    expect(mockRunSync).toHaveBeenCalledTimes(2);
    expect(clearRuntime).toHaveBeenCalledTimes(2);
  } finally {
    clearRuntime.mockRestore();
  }
});
