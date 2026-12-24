import type { Env } from "../../config/env.js";
import { LocalStorage } from "./local.js";
import { S3Storage } from "./s3.js";
import type { ObjectStorage } from "./types.js";

export type { ObjectStorage } from "./types.js";
export { documentSourceKey } from "./keys.js";

export function createStorage(env: Env): ObjectStorage {
  if (env.STORAGE_DRIVER === "local") return new LocalStorage(env.LOCAL_STORAGE_DIR);
  return new S3Storage({
    bucket: env.S3_BUCKET,
    region: env.S3_REGION,
    endpoint: env.S3_ENDPOINT,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    autoCreateBucket: env.STORAGE_AUTO_CREATE_BUCKET,
  });
}
