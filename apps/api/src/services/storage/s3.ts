import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { assertSafeKey, type ObjectStorage } from "./types.js";

export interface S3StorageConfig {
  bucket: string;
  region: string;
  endpoint?: string | undefined;
  forcePathStyle: boolean;
  accessKeyId?: string | undefined;
  secretAccessKey?: string | undefined;
  autoCreateBucket: boolean;
}

const isStatus = (err: unknown, status: number) =>
  err instanceof S3ServiceException && err.$metadata.httpStatusCode === status;

export class S3Storage implements ObjectStorage {
  readonly driver = "s3" as const;
  readonly #client: S3Client;
  readonly #cfg: S3StorageConfig;

  constructor(cfg: S3StorageConfig) {
    this.#cfg = cfg;
    this.#client = new S3Client({
      region: cfg.region,
      ...(cfg.endpoint ? { endpoint: cfg.endpoint } : {}),
      forcePathStyle: cfg.forcePathStyle,
      ...(cfg.accessKeyId && cfg.secretAccessKey
        ? { credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey } }
        : {}),
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.#client.send(
      new PutObjectCommand({ Bucket: this.#cfg.bucket, Key: assertSafeKey(key), Body: body, ContentType: contentType }),
    );
  }

  async get(key: string): Promise<Buffer> {
    const res = await this.#client.send(new GetObjectCommand({ Bucket: this.#cfg.bucket, Key: assertSafeKey(key) }));
    if (!res.Body) throw new Error("S3 object has no body");
    return Buffer.from(await res.Body.transformToByteArray());
  }

  async delete(key: string): Promise<void> {
    await this.#client.send(new DeleteObjectCommand({ Bucket: this.#cfg.bucket, Key: assertSafeKey(key) }));
  }

  async ping(): Promise<void> {
    await this.#client.send(new HeadBucketCommand({ Bucket: this.#cfg.bucket }));
  }

  async init(): Promise<void> {
    try {
      await this.ping();
    } catch (err) {
      if (!this.#cfg.autoCreateBucket || !(isStatus(err, 404) || (err as Error).name === "NotFound")) throw err;
      try {
        await this.#client.send(new CreateBucketCommand({ Bucket: this.#cfg.bucket }));
      } catch (createErr) {
        // Another process may have created it between the check and the create.
        if (!["BucketAlreadyOwnedByYou", "BucketAlreadyExists"].includes((createErr as Error).name)) throw createErr;
      }
    }
  }

  destroy(): void {
    this.#client.destroy();
  }
}
