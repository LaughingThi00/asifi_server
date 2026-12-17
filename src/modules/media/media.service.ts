import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { HydratedDocument, Model } from 'mongoose';
import { Storage } from '@google-cloud/storage';
import { createHash, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { MultipartFile } from '@fastify/multipart';
import type { FastifyReply } from 'fastify';
import { ConfigManagerService } from '../config-manager/config-manager.service.js';
import { User } from '../users/user.schema.js';
import { MediaAsset } from './media.schema.js';
import { JobsService } from '../jobs/jobs.service.js';
@Injectable()
export class MediaService implements OnModuleInit {
  constructor(
    @InjectModel(MediaAsset.name) private assets: Model<MediaAsset>,
    @InjectModel(User.name) private users: Model<User>,
    private config: ConfigManagerService,
    private jobs: JobsService,
  ) {}
  onModuleInit() {
    this.jobs.register('gcs-cleanup', async (data) => this.cleanup(String(data.assetId)));
  }
  async upload(userPublicId: string, purpose: string, file: MultipartFile) {
    const user = await this.users.findOne({ publicId: userPublicId }).lean();
    if (!user) throw new NotFoundException();
    const iterator = file.file[Symbol.asyncIterator]();
    const firstResult = await iterator.next();
    if (firstResult.done) throw new BadRequestException('Empty upload');
    const first = Buffer.from(firstResult.value as Uint8Array);
    this.validateMagic(first, file.mimetype);
    if (
      purpose === 'resource' &&
      !['image/png', 'image/jpeg', 'image/webp', 'video/mp4'].includes(file.mimetype)
    )
      throw new BadRequestException('Resource previews support JPEG, PNG, WebP, and MP4 only');
    const maxBytes = file.mimetype.startsWith('image/') ? 25 * 1024 * 1024 : 500 * 1024 * 1024;
    if (first.length > maxBytes) throw new BadRequestException('Upload exceeds the allowed size');
    const objectKey = `${purpose}/${new Date().toISOString().slice(0, 10)}/${randomUUID()}`;
    const asset = await this.assets.create({
      ownerUserId: user._id,
      purpose,
      objectKey,
      originalFilename: file.filename.slice(0, 255),
      contentType: file.mimetype,
    });
    const hash = createHash('sha256');
    let bytes = 0;
    const source = Readable.from(
      (async function* () {
        hash.update(first);
        bytes += first.length;
        yield first;
        for (;;) {
          const next = await iterator.next();
          if (next.done) break;
          const chunk = Buffer.from(next.value as Uint8Array);
          hash.update(chunk);
          bytes += chunk.length;
          if (bytes > maxBytes) throw new BadRequestException('Upload exceeds the allowed size');
          yield chunk;
        }
      })(),
    );
    try {
      const bucket = await this.bucket();
      const remote = bucket.file(objectKey);
      await pipeline(
        source,
        remote.createWriteStream({
          resumable: false,
          validation: 'crc32c',
          metadata: { contentType: file.mimetype, cacheControl: 'private, max-age=0' },
        }),
      );
      if (file.file.truncated) throw new BadRequestException('Upload exceeds the allowed size');
      const [metadata] = await remote.getMetadata();
      await this.assets.updateOne(
        { _id: asset._id },
        {
          $set: {
            status: 'ready',
            size: bytes,
            checksum: hash.digest('hex'),
            generation: metadata.generation,
          },
        },
      );
      const kind: 'image' | 'video' = file.mimetype.startsWith('image/') ? 'image' : 'video';
      return {
        mediaId: asset.publicId,
        kind,
        status: 'ready',
      };
    } catch (error) {
      await this.assets.updateOne({ _id: asset._id }, { $set: { status: 'failed' } });
      await this.bucket()
        .then((bucket) => bucket.file(objectKey).delete({ ignoreNotFound: true }))
        .catch(() => undefined);
      throw error;
    }
  }
  async replace(userPublicId: string, id: string, file: MultipartFile) {
    const user = await this.users.findOne({ publicId: userPublicId }).lean();
    if (!user) throw new NotFoundException();
    const existing = await this.assets
      .findOne({ publicId: id, ownerUserId: user._id, status: 'ready' })
      .lean();
    if (!existing) throw new NotFoundException();
    const replacement = await this.upload(userPublicId, existing.purpose, file);
    await this.remove(userPublicId, id);
    return replacement;
  }
  async stream(userPublicId: string, id: string, range: string | undefined, reply: FastifyReply) {
    const user = await this.users.findOne({ publicId: userPublicId }).lean();
    if (!user) throw new NotFoundException();
    const asset = await this.assets
      .findOne({ publicId: id, ownerUserId: user._id, status: 'ready' })
      .select('+objectKey')
      .lean();
    if (!asset) throw new NotFoundException();
    return this.streamAsset(asset, range, reply, 'private, no-store');
  }
  async streamPublished(id: string, range: string | undefined, reply: FastifyReply) {
    const asset = await this.assets
      .findOne({ publicId: id, status: 'ready', purpose: 'resource' })
      .select('+objectKey')
      .lean();
    if (!asset) throw new NotFoundException();
    reply.header('Cross-Origin-Resource-Policy', 'cross-origin');
    return this.streamAsset(asset, range, reply, 'private, no-store');
  }
  private async streamAsset(
    asset: Pick<MediaAsset, 'objectKey' | 'size' | 'contentType'>,
    range: string | undefined,
    reply: FastifyReply,
    cacheControl: string,
  ) {
    const size = asset.size;
    let start = 0,
      end = size - 1,
      status = 200;
    if (range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (!match) throw new BadRequestException('Only one byte range is supported');
      start = Number(match[1]);
      end = match[2] ? Number(match[2]) : Math.min(start + 4 * 1024 * 1024 - 1, size - 1);
      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start < 0 ||
        start > end ||
        end >= size
      )
        throw new BadRequestException('Invalid range');
      status = 206;
      reply.header('Content-Range', `bytes ${start}-${end}/${size}`);
    }
    reply.status(status).headers({
      'Accept-Ranges': 'bytes',
      'Content-Type': asset.contentType,
      'Content-Length': String(end - start + 1),
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    });
    const remote = (await this.bucket()).file(asset.objectKey);
    return reply.send(remote.createReadStream({ start, end }));
  }
  async remove(userPublicId: string, id: string) {
    const user = await this.users.findOne({ publicId: userPublicId }).lean();
    if (!user) throw new NotFoundException();
    const asset = await this.assets
      .findOneAndUpdate(
        { publicId: id, ownerUserId: user._id, status: { $in: ['ready', 'deletion_pending'] } },
        { $set: { status: 'deletion_pending' } },
        { returnDocument: 'after' },
      )
      .select('+objectKey');
    if (!asset) throw new NotFoundException();
    return this.removeAsset(asset);
  }
  async removeManaged(id: string) {
    const asset = await this.assets
      .findOneAndUpdate(
        { publicId: id, status: { $in: ['ready', 'deletion_pending'] } },
        { $set: { status: 'deletion_pending' } },
        { returnDocument: 'after' },
      )
      .select('+objectKey');
    if (!asset) throw new NotFoundException();
    return this.removeAsset(asset);
  }
  private async removeAsset(asset: HydratedDocument<MediaAsset>) {
    try {
      await this.deleteObject(asset);
      return { deleted: true };
    } catch {
      await asset.updateOne({ $set: { status: 'deletion_pending' } });
      let retryScheduled = true;
      try {
        await this.jobs.enqueue(
          'gcs-cleanup',
          'delete',
          { assetId: asset.publicId },
          asset.publicId,
          { attempts: 8 },
        );
      } catch {
        retryScheduled = false;
      }
      return { deleted: false, retryRequired: true, retryScheduled };
    }
  }
  private validateMagic(bytes: Buffer, mime: string) {
    const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const webp =
      bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP';
    const pdf = bytes.subarray(0, 5).toString() === '%PDF-';
    const mp4 = bytes.subarray(4, 8).toString() === 'ftyp';
    const webm = bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    const valid =
      (mime === 'image/png' && png) ||
      (mime === 'image/jpeg' && jpeg) ||
      (mime === 'image/webp' && webp) ||
      (mime === 'application/pdf' && pdf) ||
      (mime === 'video/mp4' && mp4) ||
      (mime === 'video/webm' && webm);
    if (!valid) throw new BadRequestException('File signature or type is not allowed');
  }
  private async cleanup(assetId: string) {
    const asset = await this.assets
      .findOne({ publicId: assetId, status: 'deletion_pending' })
      .select('+objectKey');
    if (asset) await this.deleteObject(asset);
  }
  private async deleteObject(asset: HydratedDocument<MediaAsset>) {
    const bucket = await this.bucket();
    const remote = asset.generation
      ? bucket.file(asset.objectKey, { generation: asset.generation })
      : bucket.file(asset.objectKey);
    await remote.delete({ ignoreNotFound: true });
    asset.status = 'deleted';
    asset.deletedAt = new Date();
    await asset.save();
  }
  private async bucket() {
    const projectId = await this.config.getRequired('GCS_PROJECT_ID');
    const bucket = await this.config.getRequired('GCS_BUCKET');
    const raw = await this.config.getRequired('GCS_CREDENTIALS_JSON');
    let credentials: Record<string, string>;
    try {
      credentials = JSON.parse(raw) as Record<string, string>;
    } catch {
      throw new Error('GCS_CREDENTIALS_JSON must be inline JSON');
    }
    return new Storage({ projectId, credentials }).bucket(bucket);
  }
}
