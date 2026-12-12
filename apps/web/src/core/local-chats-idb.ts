import type { LocalChat, LocalChatStorage } from "./local-chats";

const DB_NAME = "omp-remote.local-chats";
const STORE = "chats";

function settled<T>(request: IDBRequest<T>): Promise<T> {
  const { promise, resolve, reject } = Promise.withResolvers<T>();
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
  return promise;
}

/**
 * The phone's local chats in IndexedDB: one record per chat, keyed by its
 * `chatId`. Chat copies outgrow `localStorage`. The database opens on first
 * use; a browser that refuses it rejects each call, which `LocalChats` shows
 * as "not saved".
 */
export class IdbChatStorage implements LocalChatStorage {
  readonly #factory: IDBFactory;
  #db: Promise<IDBDatabase> | undefined;

  constructor(factory: IDBFactory) {
    this.#factory = factory;
  }

  async loadAll(): Promise<unknown[]> {
    const records: unknown[] = await settled(
      (await this.#store("readonly")).getAll(),
    );
    return records;
  }

  async put(chat: LocalChat): Promise<void> {
    await settled((await this.#store("readwrite")).put(chat));
  }

  async remove(chatId: string): Promise<void> {
    await settled((await this.#store("readwrite")).delete(chatId));
  }

  async #store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
    this.#db ??= this.#open();
    const db = await this.#db;
    return db.transaction(STORE, mode).objectStore(STORE);
  }

  #open(): Promise<IDBDatabase> {
    const request = this.#factory.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE))
        request.result.createObjectStore(STORE, { keyPath: "chatId" });
    };
    return settled(request);
  }
}
