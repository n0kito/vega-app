import * as SQLite from 'expo-sqlite';
import {extensionStorage} from './extensionStorage';
import {measurePerfSync} from '../utils/perfTrace';

export type MetadataRecord<T> = {
  value: T;
  updatedAt: number;
  checkedAt: number;
  providerVersion: string;
  catalogRevision?: string;
};

type MetadataRow = {
  value_json: string;
  updated_at: number;
  checked_at: number;
  provider_version: string;
  catalog_revision: string | null;
};

let database: SQLite.SQLiteDatabase | undefined;
let initializationFailed = false;

const providerNamespace = (provider: string): string => {
  if (!provider) {
    return '';
  }
  const installed = extensionStorage
    .getInstalledProviders()
    .find(item => item.value === provider);
  return `${
    installed?.source?.author || extensionStorage.getProviderSource()?.author ||
    'default'
  }:${provider}`;
};

const openDatabase = (): SQLite.SQLiteDatabase | undefined => {
  if (database || initializationFailed) {
    return database;
  }
  try {
    const opened = SQLite.openDatabaseSync('vega-metadata.db');
    opened.execSync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS metadata_records (
        kind TEXT NOT NULL,
        provider TEXT NOT NULL,
        identity TEXT NOT NULL,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL,
        checked_at INTEGER NOT NULL,
        provider_version TEXT NOT NULL DEFAULT '',
        catalog_revision TEXT,
        PRIMARY KEY (kind, provider, identity)
      );
    `);
    const columns = opened.getAllSync<{name: string}>(
      'PRAGMA table_info(metadata_records)',
    );
    if (!columns.some(column => column.name === 'catalog_revision')) {
      opened.execSync('ALTER TABLE metadata_records ADD COLUMN catalog_revision TEXT');
    }
    database = opened;
  } catch (error) {
    initializationFailed = true;
    console.warn('Metadata database unavailable; using existing cache:', error);
  }
  return database;
};

/** Stable identity across provider domain and package revisions. */
export const metadataIdentity = (provider: string, link: string): string => {
  const value = String(link || '').trim();
  if (provider === 'animeunity') {
    const id = value.match(/\/(?:anime|info_api)\/(\d+)(?:\D|$)/i)?.[1];
    if (id) {
      return `anime:${id}`;
    }
  }
  if (provider === 'streamingunity') {
    const id = value.match(/\/titles\/(\d+)(?:\D|$)/i)?.[1];
    if (id) {
      const season = value.match(/\/season-(\d+)(?:\D|$)/i)?.[1];
      return season ? `title:${id}:season:${season}` : `title:${id}`;
    }
  }
  return value;
};

// Inventory keys encode the exact window, language and route. Metadata aliases
// that coalesce title URLs must never coalesce these inventories.
const storageIdentity = (kind: string, provider: string, identity: string): string =>
  kind === 'episodeInventory' ? identity : metadataIdentity(provider, identity);

export const readMetadata = <T>(
  kind: string,
  provider: string,
  identity: string,
): MetadataRecord<T> | undefined => {
  return measurePerfSync('metadata.read', {kind, provider}, () => {
    const db = openDatabase();
    if (!db || !identity) {
      return undefined;
    }
    try {
      const row = db.getFirstSync<MetadataRow>(
        'SELECT value_json, updated_at, checked_at, provider_version, catalog_revision FROM metadata_records WHERE kind = ? AND provider = ? AND identity = ?',
        [kind, providerNamespace(provider), storageIdentity(kind, provider, identity)],
      );
      if (!row) {
        return undefined;
      }
      return {
        value: JSON.parse(row.value_json) as T,
        updatedAt: row.updated_at,
        checkedAt: row.checked_at,
        providerVersion: row.provider_version,
        ...(row.catalog_revision ? {catalogRevision: row.catalog_revision} : {}),
      };
    } catch (error) {
      console.warn('Metadata database read failed:', error);
      return undefined;
    }
  });
};

export const writeMetadata = <T>(
  kind: string,
  provider: string,
  identity: string,
  value: T,
  providerVersion = '',
  catalogRevision?: string,
): void => {
  measurePerfSync('metadata.write', {kind, provider}, () => {
    const db = openDatabase();
    if (!db || !identity) {
      return;
    }
    const now = Date.now();
    try {
      db.runSync(
      `INSERT INTO metadata_records
       (kind, provider, identity, value_json, updated_at, checked_at, provider_version, catalog_revision)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(kind, provider, identity) DO UPDATE SET
         value_json = excluded.value_json,
         updated_at = excluded.updated_at,
         checked_at = excluded.checked_at,
         provider_version = excluded.provider_version,
         catalog_revision = excluded.catalog_revision`,
      [
        kind,
        providerNamespace(provider),
        storageIdentity(kind, provider, identity),
        JSON.stringify(value),
        now,
        now,
        providerVersion,
        catalogRevision ?? null,
      ],
      );
    } catch (error) {
      console.warn('Metadata database write failed:', error);
    }
  });
};

export const markMetadataChecked = (
  kind: string,
  provider: string,
  identity: string,
  providerVersion?: string,
): void => {
  measurePerfSync('metadata.check', {kind, provider}, () => {
    const db = openDatabase();
    if (!db || !identity) {
      return;
    }
    try {
      db.runSync(
      `UPDATE metadata_records SET checked_at = ?,
       provider_version = COALESCE(?, provider_version)
       WHERE kind = ? AND provider = ? AND identity = ?`,
      [
        Date.now(),
        providerVersion ?? null,
        kind,
        providerNamespace(provider),
        storageIdentity(kind, provider, identity),
      ],
      );
    } catch (error) {
      console.warn('Metadata database check timestamp update failed:', error);
    }
  });
};

export const removeMetadata = (
  kind: string,
  provider: string,
  identity: string,
): void => {
  measurePerfSync('metadata.delete', {kind, provider}, () => {
    const db = openDatabase();
    if (!db || !identity) {
      return;
    }
    try {
      db.runSync(
      'DELETE FROM metadata_records WHERE kind = ? AND provider = ? AND identity = ?',
      [kind, providerNamespace(provider), storageIdentity(kind, provider, identity)],
      );
    } catch (error) {
      console.warn('Metadata database delete failed:', error);
    }
  });
};

/** Only provider-derived metadata is removed; watch state lives elsewhere. */
export const clearTmdbProviderMetadata = (): void => {
  const db = openDatabase();
  if (!db) {
    return;
  }
  try {
    db.runSync(
      `DELETE FROM metadata_records WHERE
       provider LIKE ? OR provider LIKE ? OR provider LIKE ? OR provider LIKE ?`,
      ['%:animeunity', '%:altadefinizionez', '%:streamingunity', '%:streamcenter'],
    );
  } catch (error) {
    console.warn('TMDB metadata cache invalidation failed:', error);
  }
};
