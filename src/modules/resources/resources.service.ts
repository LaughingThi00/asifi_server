import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { AuditService } from '../audit/audit.service.js';
import { MediaService } from '../media/media.service.js';
import type { CreateResourceDto, UpdateResourceDto } from './resource.dto.js';
import { ResourceCounter, ResourcePost } from './resource.schema.js';

type ResourceRecord = ResourcePost & { createdAt?: Date; updatedAt?: Date };

export function normalizeTags(tags: string[]): string[] {
  return [...new Set(tags.map((tag) => tag.trim().toLocaleLowerCase()).filter(Boolean))].slice(
    0,
    12,
  );
}

@Injectable()
export class ResourcesService {
  constructor(
    @InjectModel(ResourcePost.name) private readonly resources: Model<ResourcePost>,
    @InjectModel(ResourceCounter.name) private readonly counters: Model<ResourceCounter>,
    private readonly media: MediaService,
    private readonly audit: AuditService,
  ) {}

  async publicList(input: { page?: string; query?: string; category?: string; tag?: string }) {
    const page = this.page(input.page);
    const filter: Record<string, unknown> = { status: 'published' };
    if (input.category) filter.category = input.category;
    if (input.tag) filter.tags = input.tag.trim().toLocaleLowerCase();
    this.addSearch(filter, input.query);
    const [items, total] = await Promise.all([
      this.resources
        .find(filter)
        .sort({ publishedAt: -1, publicId: -1 })
        .skip((page - 1) * 24)
        .limit(24)
        .lean(),
      this.resources.countDocuments(filter),
    ]);
    return {
      items: items.map((item) => this.view(item)),
      page,
      pageSize: 24,
      total,
      totalPages: Math.max(1, Math.ceil(total / 24)),
    };
  }

  async publicDetail(code: string) {
    const item = await this.resources
      .findOne({ code: code.toUpperCase(), status: 'published' })
      .lean();
    if (!item) throw new NotFoundException();
    return this.view(item);
  }

  async assertPublishedMedia(code: string, mediaId: string) {
    const item = await this.resources
      .findOne({ code: code.toUpperCase(), status: 'published', 'media.mediaId': mediaId })
      .select('publicId')
      .lean();
    if (!item) throw new NotFoundException();
  }

  async adminList(input: { page?: string; query?: string; status?: string; category?: string }) {
    const page = this.page(input.page);
    const filter: Record<string, unknown> = {};
    if (input.status) filter.status = input.status;
    if (input.category) filter.category = input.category;
    this.addSearch(filter, input.query);
    const [items, total] = await Promise.all([
      this.resources
        .find(filter)
        .sort({ updatedAt: -1, publicId: -1 })
        .skip((page - 1) * 50)
        .limit(50)
        .lean(),
      this.resources.countDocuments(filter),
    ]);
    return {
      items: items.map((item) => this.view(item)),
      page,
      pageSize: 50,
      total,
      totalPages: Math.max(1, Math.ceil(total / 50)),
    };
  }

  async adminDetail(id: string) {
    const item = await this.resources.findOne({ publicId: id }).lean();
    if (!item) throw new NotFoundException();
    return this.view(item);
  }

  async create(actorId: string, dto: CreateResourceDto) {
    const sequence = await this.counters.findOneAndUpdate(
      { _id: 'resource_code' },
      { $inc: { value: 1 } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
    if (!sequence) throw new Error('Resource code counter failed');
    const code = `ASN-${String(sequence.value).padStart(6, '0')}`;
    const item = await this.resources.create({
      code,
      title: dto.title.trim(),
      excerpt: dto.excerpt.trim(),
      category: dto.category,
      tags: normalizeTags(dto.tags),
      createdBy: actorId,
      updatedBy: actorId,
    });
    await this.audit.append({
      actorId,
      action: 'resource.create',
      targetType: 'resource',
      targetId: item.publicId,
      metadata: { code },
    });
    return this.view(item.toObject() as ResourceRecord);
  }

  async update(actorId: string, id: string, dto: UpdateResourceDto) {
    const update: Record<string, unknown> = { updatedBy: actorId, status: 'draft' };
    if (dto.title !== undefined) update.title = dto.title.trim();
    if (dto.excerpt !== undefined) update.excerpt = dto.excerpt.trim();
    if (dto.category !== undefined) update.category = dto.category;
    if (dto.tags !== undefined) update.tags = normalizeTags(dto.tags);
    const item = await this.resources
      .findOneAndUpdate(
        { publicId: id, status: { $ne: 'archived' } },
        {
          $set: update,
          $inc: { __v: 1 },
          $unset: { adultConsentAttestedAt: 1, adultConsentAttestedBy: 1 },
        },
        { returnDocument: 'after' },
      )
      .lean();
    if (!item) throw new NotFoundException();
    await this.audit.append({
      actorId,
      action: 'resource.update',
      targetType: 'resource',
      targetId: id,
      metadata: { fields: Object.keys(dto) },
    });
    return this.view(item);
  }

  async upload(
    actorId: string,
    id: string,
    alt: string,
    file: Parameters<MediaService['upload']>[2],
  ) {
    const item = await this.resources.findOne({ publicId: id, status: { $ne: 'archived' } });
    if (!item) throw new NotFoundException();
    if (item.media.length >= 20)
      throw new BadRequestException('A resource supports at most 20 media items');
    const uploaded = await this.media.upload(actorId, 'resource', file);
    item.media.push({
      mediaId: uploaded.mediaId,
      kind: uploaded.kind,
      alt: alt.trim().slice(0, 180),
    });
    item.updatedBy = actorId;
    if (item.status === 'published') {
      item.status = 'draft';
      item.set({ adultConsentAttestedAt: undefined, adultConsentAttestedBy: undefined });
    }
    try {
      await item.save();
    } catch (error) {
      if ((error as { name?: string }).name === 'VersionError') {
        await this.media.removeManaged(uploaded.mediaId);
        throw new ConflictException('Resource changed. Reload it and retry the upload.');
      }
      throw error;
    }
    await this.audit.append({
      actorId,
      action: 'resource.media.add',
      targetType: 'resource',
      targetId: id,
      metadata: { mediaId: uploaded.mediaId, kind: uploaded.kind },
    });
    return this.view(item.toObject() as ResourceRecord);
  }

  async removeMedia(actorId: string, id: string, mediaId: string) {
    const item = await this.resources.findOne({
      publicId: id,
      'media.mediaId': mediaId,
      status: { $ne: 'archived' },
    });
    if (!item) throw new NotFoundException();
    item.media = item.media.filter((entry) => entry.mediaId !== mediaId);
    item.updatedBy = actorId;
    if (item.status === 'published') {
      item.status = 'draft';
      item.set({ adultConsentAttestedAt: undefined, adultConsentAttestedBy: undefined });
    }
    await item.save();
    await this.media.removeManaged(mediaId);
    await this.audit.append({
      actorId,
      action: 'resource.media.remove',
      targetType: 'resource',
      targetId: id,
      metadata: { mediaId },
    });
    return { removed: true };
  }

  async publish(actorId: string, id: string, confirmed: boolean, reason: string) {
    if (!confirmed)
      throw new BadRequestException('Adult consent and distribution rights must be confirmed');
    const existing = await this.resources.findOne({ publicId: id, status: { $ne: 'archived' } });
    if (!existing) throw new NotFoundException();
    if (!existing.media.length)
      throw new BadRequestException('Add at least one preview before publishing');
    const now = new Date();
    const item = await this.resources
      .findOneAndUpdate(
        { publicId: id, status: { $ne: 'archived' }, __v: existing.get('__v') as number },
        {
          $set: {
            status: 'published',
            publishedAt: existing.publishedAt ?? now,
            adultConsentAttestedAt: now,
            adultConsentAttestedBy: actorId,
            updatedBy: actorId,
          },
          $inc: { __v: 1 },
        },
        { returnDocument: 'after' },
      )
      .lean();
    if (!item) throw new ConflictException('Resource changed. Reload it and review the previews.');
    await this.audit.append({
      actorId,
      action: 'resource.publish',
      targetType: 'resource',
      targetId: id,
      reason,
      metadata: { code: item.code, mediaCount: item.media.length },
    });
    return this.view(item);
  }

  async archive(actorId: string, id: string, reason: string) {
    const item = await this.resources
      .findOneAndUpdate(
        { publicId: id, status: { $ne: 'archived' } },
        {
          $set: { status: 'archived', archivedAt: new Date(), updatedBy: actorId },
          $inc: { __v: 1 },
        },
        { returnDocument: 'after' },
      )
      .lean();
    if (!item) throw new NotFoundException();
    await this.audit.append({
      actorId,
      action: 'resource.archive',
      targetType: 'resource',
      targetId: id,
      reason,
      metadata: { code: item.code },
    });
    return this.view(item);
  }

  private addSearch(filter: Record<string, unknown>, value?: string) {
    const query = value?.trim().slice(0, 80);
    if (!query) return;
    if (/^ASN-\d{6,}$/i.test(query)) filter.code = query.toUpperCase();
    else filter.$text = { $search: query };
  }

  private page(value?: string): number {
    return Math.min(1000, Math.max(1, Number.parseInt(value ?? '1', 10) || 1));
  }

  private view(item: ResourceRecord) {
    return {
      id: item.publicId,
      code: item.code,
      title: item.title,
      excerpt: item.excerpt,
      category: item.category,
      tags: item.tags,
      media: item.media.map(({ mediaId, kind, alt }) => ({ mediaId, kind, alt })),
      status: item.status,
      publishedAt: item.publishedAt,
      createdAt: item.createdAt ?? new Date(),
      updatedAt: item.updatedAt ?? new Date(),
    };
  }
}
