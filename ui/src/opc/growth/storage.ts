import { useCallback, useState } from "react";

export function readLocal<T>(key: string, fallback: T): T {
  try {
    const stored = localStorage.getItem(key);
    return stored === null ? fallback : (JSON.parse(stored) as T);
  } catch {
    return fallback;
  }
}

export function useLocal<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => readLocal(key, fallback));
  const [failed, setFailed] = useState(false);
  const update = useCallback(
    (next: T) => {
      setValue(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
        setFailed(false);
      } catch {
        setFailed(true);
      }
    },
    [key],
  );
  return [value, update, failed] as const;
}

export type Media = {
  name: string;
  kind: "image" | "video";
  fileId?: string;
  url?: string;
};

function openMediaDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("chuangqing-opc-growth", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("media");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function mediaTransaction<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openMediaDb();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction("media", mode);
      const request = run(transaction.objectStore("media"));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? request.error);
      transaction.onerror = () => reject(transaction.error ?? request.error);
    });
  } finally {
    db.close();
  }
}

export async function storeMedia(
  company: string,
  file: Blob,
  name: string,
): Promise<Media> {
  if (
    !/^(image\/(png|jpeg|webp|gif)|video\/(mp4|webm|quicktime))$/.test(
      file.type,
    )
  ) {
    throw new Error("请选择 PNG、JPEG、WebP、GIF、MP4、WebM 或 MOV 文件。");
  }
  if (file.size === 0 || file.size > 60 * 1024 * 1024)
    throw new Error("素材需大于 0 字节且不超过 60 MB。");
  const fileId = company + ":" + crypto.randomUUID();
  await mediaTransaction("readwrite", (store) => store.put(file, fileId));
  return {
    name,
    kind: file.type.startsWith("video/") ? "video" : "image",
    fileId,
  };
}

export async function getMedia(company: string, media: Media): Promise<Blob> {
  if (media.fileId?.startsWith(company + ":")) {
    const file: unknown = await mediaTransaction("readonly", (store) =>
      store.get(media.fileId!),
    );
    if (file instanceof Blob) return file;
    throw new Error("本地素材找不到，请重新导入。");
  }
  if (
    media.url?.startsWith(
      "/api/companies/" + company + "/opc/growth/generation/",
    )
  ) {
    const response = await fetch(media.url);
    if (response.ok) return response.blob();
  }
  throw new Error("无法读取素材，请检查生成服务或重新导入。");
}
