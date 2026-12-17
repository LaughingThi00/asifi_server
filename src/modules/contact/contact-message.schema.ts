import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { publicId } from '../../common/public-id.js';

@Schema({ timestamps: true, collection: 'contact_messages' })
export class ContactMessage {
  @Prop({ default: () => publicId('msg'), unique: true, immutable: true }) publicId!: string;
  @Prop({ required: true, maxlength: 80 }) name!: string;
  @Prop({ required: true, lowercase: true, trim: true }) email!: string;
  @Prop({ maxlength: 32, uppercase: true, trim: true }) resourceCode?: string;
  @Prop({ required: true, maxlength: 1000 }) message!: string;
  @Prop({ enum: ['pending', 'resolved'], default: 'pending', index: true }) status!: string;
  @Prop() resolvedAt?: Date;
  @Prop() resolvedBy?: string;
  @Prop({ maxlength: 500 }) resolutionNote?: string;
}

export const ContactMessageSchema = SchemaFactory.createForClass(ContactMessage);
ContactMessageSchema.index({ status: 1, createdAt: -1, publicId: -1 });
ContactMessageSchema.index({ resourceCode: 1, createdAt: -1 });
