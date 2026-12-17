import {
  Body,
  Controller,
  Get,
  Logger,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { InjectModel } from '@nestjs/mongoose';
import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { Model } from 'mongoose';
import { AuthenticatedPrincipal, Principal } from '../../common/request-context.js';
import { AuditService } from '../audit/audit.service.js';
import { AuthGuard } from '../auth/auth.guard.js';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { PermissionsGuard } from '../authorization/permissions.guard.js';
import { RequirePermissions } from '../authorization/permissions.js';
import { ConfigManagerService } from '../config-manager/config-manager.service.js';
import { MailService } from '../mail/mail.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import { Turnstile, TurnstileGuard } from '../turnstile/turnstile.guard.js';
import { TurnstileInput } from '../turnstile/turnstile.dto.js';
import { User } from '../users/user.schema.js';
import { ContactMessage } from './contact-message.schema.js';

class ContactDto extends TurnstileInput {
  @ApiProperty({ minLength: 2, maxLength: 80 })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name!: string;

  @ApiProperty()
  @IsEmail()
  email!: string;

  @ApiPropertyOptional({ pattern: '^ASN-[0-9]{6}$' })
  @IsOptional()
  @IsString()
  @Matches(/^ASN-[0-9]{6}$/i)
  resourceCode?: string;

  @ApiProperty({ minLength: 5, maxLength: 1000 })
  @IsString()
  @MinLength(5)
  @MaxLength(1000)
  message!: string;
}

class ResolveMessageDto {
  @ApiProperty({ minLength: 3, maxLength: 500 })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  note!: string;
}

class ContactMessageView {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() email!: string;
  @ApiPropertyOptional() resourceCode?: string;
  @ApiProperty() message!: string;
  @ApiProperty({ enum: ['pending', 'resolved'] }) status!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: Date;
  @ApiPropertyOptional({ format: 'date-time' }) resolvedAt?: Date;
  @ApiPropertyOptional() resolutionNote?: string;
}

class ContactMessagePage {
  @ApiProperty({ type: [ContactMessageView] }) items!: ContactMessageView[];
  @ApiProperty() page!: number;
  @ApiProperty() total!: number;
  @ApiProperty() totalPages!: number;
}

@ApiTags('contact')
@Controller('contact')
export class ContactController {
  private readonly logger = new Logger(ContactController.name);
  constructor(
    @InjectModel(ContactMessage.name) private readonly messages: Model<ContactMessage>,
    @InjectModel(User.name) private readonly users: Model<User>,
    private readonly config: ConfigManagerService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
  ) {}

  @Post()
  @RateLimit({ category: 'contact', limit: 5, windowSeconds: 300 })
  @Turnstile('contact')
  @UseGuards(CsrfGuard, TurnstileGuard)
  async create(@Body() dto: ContactDto) {
    const item = await new this.messages({
      name: dto.name.trim(),
      email: dto.email.trim().toLocaleLowerCase(),
      ...(dto.resourceCode ? { resourceCode: dto.resourceCode.toUpperCase() } : {}),
      message: dto.message.trim(),
    }).save();
    const resourceLine = item.resourceCode ? `Resource: ${item.resourceCode}\n` : '';
    const email = this.config.getRequired('SUPPORT_EMAIL').then((recipient) =>
      this.mail.send({
        to: recipient,
        subject: `${item.resourceCode ? `${item.resourceCode} · ` : ''}Asianature contact`,
        text: `Reference: ${item.publicId}\n${resourceLine}From: ${item.name} <${item.email}>\n\n${item.message}`,
      }),
    );
    const notify = this.users
      .find({
        roles: 'admin',
        permissions: 'message.read',
        status: 'active',
        deletedAt: { $exists: false },
      })
      .select('_id publicId')
      .limit(100)
      .lean()
      .then((admins) =>
        Promise.all(
          admins.map((admin) =>
            this.notifications.create(
              admin._id,
              admin.publicId,
              'contact.received',
              {
                title: 'Tin nhắn mới',
                body: item.resourceCode ?? 'Mở hộp thư để xem yêu cầu.',
                href: '/admin/messages',
              },
              `contact:${item.publicId}:${admin.publicId}`,
            ),
          ),
        ),
      );
    const deliveries = await Promise.allSettled([email, notify]);
    if (deliveries.some((delivery) => delivery.status === 'rejected')) {
      this.logger.warn(`Contact saved with a delivery error: ${item.publicId}`);
    }
    return { accepted: true, reference: item.publicId };
  }
}

@ApiTags('admin-messages')
@Controller('admin/messages')
@UseGuards(AuthGuard, PermissionsGuard)
export class AdminMessagesController {
  constructor(
    @InjectModel(ContactMessage.name) private readonly messages: Model<ContactMessage>,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermissions('message.read')
  @ApiOkResponse({ type: ContactMessagePage })
  async list(
    @Query('page') pageInput?: string,
    @Query('status') status?: string,
    @Query('query') query?: string,
  ) {
    const page = Math.min(1000, Math.max(1, Number.parseInt(pageInput ?? '1', 10) || 1));
    const filter: Record<string, unknown> = {};
    if (status && ['pending', 'resolved'].includes(status)) filter.status = status;
    if (query) {
      const escaped = query.slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { email: { $regex: escaped, $options: 'i' } },
        { resourceCode: { $regex: escaped, $options: 'i' } },
        { name: { $regex: escaped, $options: 'i' } },
      ];
    }
    const [items, total] = await Promise.all([
      this.messages
        .find(filter)
        .sort({ createdAt: -1, publicId: -1 })
        .skip((page - 1) * 50)
        .limit(50)
        .lean(),
      this.messages.countDocuments(filter),
    ]);
    return {
      items: items.map((item) => this.view(item)),
      page,
      total,
      totalPages: Math.max(1, Math.ceil(total / 50)),
    };
  }

  @Patch(':messageId/resolve')
  @RequirePermissions('message.manage')
  @UseGuards(CsrfGuard)
  @ApiOkResponse({ type: ContactMessageView })
  async resolve(
    @Principal() principal: AuthenticatedPrincipal,
    @Param('messageId') messageId: string,
    @Body() dto: ResolveMessageDto,
  ) {
    const item = await this.messages
      .findOneAndUpdate(
        { publicId: messageId },
        {
          $set: {
            status: 'resolved',
            resolvedAt: new Date(),
            resolvedBy: principal.userId,
            resolutionNote: dto.note.trim(),
          },
        },
        { returnDocument: 'after' },
      )
      .lean();
    if (!item) throw new NotFoundException();
    await this.audit.append({
      actorId: principal.userId,
      action: 'contact.resolve',
      targetType: 'contact_message',
      targetId: messageId,
      reason: dto.note,
      metadata: { resourceCode: item.resourceCode },
    });
    return this.view(item);
  }

  private view(item: ContactMessage & { createdAt?: Date }) {
    return {
      id: item.publicId,
      name: item.name,
      email: item.email,
      resourceCode: item.resourceCode,
      message: item.message,
      status: item.status,
      createdAt: item.createdAt ?? new Date(),
      resolvedAt: item.resolvedAt,
      resolutionNote: item.resolutionNote,
    };
  }
}
