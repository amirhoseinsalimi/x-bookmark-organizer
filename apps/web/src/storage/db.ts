import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  SCHEMA_VERSION,
  type AccountWorkspace,
  type AvailabilityStatus,
  type BookmarkRecord,
  type TagEntity,
  type UserAnnotation,
  type UserPreferencesRecord,
} from '@xbm/shared';

export const DEFAULT_DB_NAME = 'xbm-local-db' as const;

export interface XbmDbSchema extends DBSchema {
  accounts: {
    key: string;
    value: AccountWorkspace;
  };
  bookmarks: {
    key: [string, string];
    value: BookmarkRecord;
    indexes: {
      'by-account': string;
      'by-account-status': [string, AvailabilityStatus];
    };
  };
  userAnnotations: {
    key: [string, string];
    value: UserAnnotation;
    indexes: {
      'by-account': string;
    };
  };
  tags: {
    key: [string, string];
    value: TagEntity;
    indexes: {
      'by-account': string;
      'by-account-normalized-name': [string, string];
    };
  };
  preferences: {
    key: 'singleton';
    value: UserPreferencesRecord;
  };
}

export type XbmDatabase = IDBPDatabase<XbmDbSchema>;

export function createDefaultPreferences(nowIso: string = new Date().toISOString()): UserPreferencesRecord {
  return {
    id: 'singleton',
    schemaVersion: SCHEMA_VERSION,
    theme: 'system',
    privacyMode: false,
    slowSync: true,
    browseMode: 'pagination',
    pageSize: 50,
    activeAccountId: null,
    lastExportedAt: null,
    updatedAt: nowIso,
  };
}

export async function openXbmDb(dbName: string = DEFAULT_DB_NAME): Promise<XbmDatabase> {
  return openDB<XbmDbSchema>(dbName, SCHEMA_VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        if (!db.objectStoreNames.contains('accounts')) {
          db.createObjectStore('accounts', { keyPath: 'accountId' });
        }

        if (!db.objectStoreNames.contains('bookmarks')) {
          const bookmarksStore = db.createObjectStore('bookmarks', {
            keyPath: ['accountId', 'tweetId'],
          });
          bookmarksStore.createIndex('by-account', 'accountId');
          bookmarksStore.createIndex('by-account-status', ['accountId', 'availabilityStatus']);
        }

        if (!db.objectStoreNames.contains('userAnnotations')) {
          const annotationsStore = db.createObjectStore('userAnnotations', {
            keyPath: ['accountId', 'tweetId'],
          });
          annotationsStore.createIndex('by-account', 'accountId');
        }

        if (!db.objectStoreNames.contains('tags')) {
          const tagsStore = db.createObjectStore('tags', {
            keyPath: ['accountId', 'tagId'],
          });
          tagsStore.createIndex('by-account', 'accountId');
          tagsStore.createIndex('by-account-normalized-name', ['accountId', 'normalizedName'], {
            unique: true,
          });
        }

        if (!db.objectStoreNames.contains('preferences')) {
          db.createObjectStore('preferences', { keyPath: 'id' });
        }
      }
    },
  });
}
