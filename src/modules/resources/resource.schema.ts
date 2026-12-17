import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { publicId } from '../../common/public-id.js';

export const resourceCategories = ['portrait', 'editorial', 'lifestyle', 'video'] as const;
export const resourceStatuses = ['draft', 'published', 'archived'] as const;

@Schema({ _id: false })
export class ResourceMedia {
  @Prop({ required: true }) mediaId!: string;
  @Prop({ required: true, enum: ['image', 'video'] }) kind!: 'image' | 'video';
  @Prop({ required: true, maxlength: 180 }) alt!: string;
}

const ResourceMediaSchema = SchemaFactory.createForClass(ResourceMedia);

@Schema({ timestamps: true, collection: 'resources', optimisticConcurrency: true })
export class ResourcePost {
  @Prop({ default: () => publicId('res'), unique: true, immutable: true }) publicId!: string;
  @Prop({ required: true, unique: true, immutable: true, uppercase: true, trim: true })
  code!: string;
  @Prop({ required: true, maxlength: 120, trim: true }) title!: string;
  @Prop({ required: true, maxlength: 500, trim: true }) excerpt!: string;
  @Prop({ required: true, enum: resourceCategories, index: true }) category!: string;
  @Prop({ type: [String], default: [], index: true }) tags!: string[];
  @Prop({ type: [ResourceMediaSchema], default: [] }) media!: ResourceMedia[];
  @Prop({ enum: resourceStatuses, default: 'draft', index: true }) status!: string;
  @Prop({ required: true, immutable: true }) createdBy!: string;
  @Prop({ required: true }) updatedBy!: string;
  @Prop() publishedAt?: Date;
  @Prop() archivedAt?: Date;
  @Prop() adultConsentAttestedAt?: Date;
  @Prop() adultConsentAttestedBy?: string;
}

export const ResourcePostSchema = SchemaFactory.createForClass(ResourcePost);
ResourcePostSchema.index({ status: 1, publishedAt: -1, publicId: -1 });
ResourcePostSchema.index({ status: 1, category: 1, publishedAt: -1 });
ResourcePostSchema.index(
  { title: 'text', excerpt: 'text', tags: 'text' },
  { default_language: 'none' },
);

@Schema({ collection: 'counters' })
export class ResourceCounter {
  @Prop({ type: String, required: true }) _id!: string;
  @Prop({ required: true, default: 0 }) value!: number;
}

export const ResourceCounterSchema = SchemaFactory.createForClass(ResourceCounter);
