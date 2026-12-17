import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiConsumes, ApiCreatedResponse, ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AuthenticatedPrincipal, Principal } from '../../common/request-context.js';
import { AuthGuard } from '../auth/auth.guard.js';
import { CsrfGuard } from '../auth/csrf.guard.js';
import { PermissionsGuard } from '../authorization/permissions.guard.js';
import { RequirePermissions } from '../authorization/permissions.js';
import { MediaService } from '../media/media.service.js';
import { RateLimit } from '../rate-limit/rate-limit.guard.js';
import {
  ArchiveResourceDto,
  CreateResourceDto,
  PublicResourcePage,
  PublishResourceDto,
  ResourceView,
  UpdateResourceDto,
} from './resource.dto.js';
import { ResourcesService } from './resources.service.js';

@ApiTags('resources')
@Controller('resources')
export class PublicResourcesController {
  constructor(
    private readonly resources: ResourcesService,
    private readonly media: MediaService,
  ) {}

  @Get()
  @ApiOkResponse({ type: PublicResourcePage })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'query', required: false })
  @ApiQuery({ name: 'category', required: false })
  @ApiQuery({ name: 'tag', required: false })
  @RateLimit({ category: 'resources', limit: 120, windowSeconds: 60 })
  list(
    @Query('page') page?: string,
    @Query('query') query?: string,
    @Query('category') category?: string,
    @Query('tag') tag?: string,
  ) {
    return this.resources.publicList({
      ...(page ? { page } : {}),
      ...(query ? { query } : {}),
      ...(category ? { category } : {}),
      ...(tag ? { tag } : {}),
    });
  }

  @Get(':code')
  @ApiOkResponse({ type: ResourceView })
  @RateLimit({ category: 'resources', limit: 120, windowSeconds: 60 })
  detail(@Param('code') code: string) {
    return this.resources.publicDetail(code);
  }

  @Get(':code/media/:mediaId')
  async content(
    @Param('code') code: string,
    @Param('mediaId') mediaId: string,
    @Req() request: FastifyRequest,
    @Res() reply: FastifyReply,
  ) {
    await this.resources.assertPublishedMedia(code, mediaId);
    return this.media.streamPublished(mediaId, request.headers.range, reply);
  }
}

@ApiTags('admin-resources')
@Controller('admin/resources')
@UseGuards(AuthGuard, PermissionsGuard)
export class AdminResourcesController {
  constructor(private readonly resources: ResourcesService) {}

  @Get()
  @RequirePermissions('resource.read')
  @ApiOkResponse({ type: PublicResourcePage })
  list(
    @Query('page') page?: string,
    @Query('query') query?: string,
    @Query('status') status?: string,
    @Query('category') category?: string,
  ) {
    return this.resources.adminList({
      ...(page ? { page } : {}),
      ...(query ? { query } : {}),
      ...(status ? { status } : {}),
      ...(category ? { category } : {}),
    });
  }

  @Get(':resourceId')
  @RequirePermissions('resource.read')
  @ApiOkResponse({ type: ResourceView })
  detail(@Param('resourceId') resourceId: string) {
    return this.resources.adminDetail(resourceId);
  }

  @Post()
  @RequirePermissions('resource.manage')
  @UseGuards(CsrfGuard)
  @ApiCreatedResponse({ type: ResourceView })
  create(@Principal() principal: AuthenticatedPrincipal, @Body() dto: CreateResourceDto) {
    return this.resources.create(principal.userId, dto);
  }

  @Patch(':resourceId')
  @RequirePermissions('resource.manage')
  @UseGuards(CsrfGuard)
  @ApiOkResponse({ type: ResourceView })
  update(
    @Principal() principal: AuthenticatedPrincipal,
    @Param('resourceId') resourceId: string,
    @Body() dto: UpdateResourceDto,
  ) {
    return this.resources.update(principal.userId, resourceId, dto);
  }

  @Post(':resourceId/media')
  @RequirePermissions('resource.manage')
  @UseGuards(CsrfGuard)
  @ApiConsumes('multipart/form-data')
  @ApiQuery({ name: 'alt', required: true })
  @ApiOkResponse({ type: ResourceView })
  async upload(
    @Principal() principal: AuthenticatedPrincipal,
    @Param('resourceId') resourceId: string,
    @Query('alt') alt: string,
    @Req() request: FastifyRequest,
  ) {
    if (!alt?.trim() || alt.length > 180) throw new BadRequestException('Alt text is required');
    const file = await request.file({ limits: { fileSize: 500 * 1024 * 1024, files: 1 } });
    if (!file) throw new BadRequestException('File is required');
    return this.resources.upload(principal.userId, resourceId, alt, file);
  }

  @Delete(':resourceId/media/:mediaId')
  @RequirePermissions('resource.manage')
  @UseGuards(CsrfGuard)
  removeMedia(
    @Principal() principal: AuthenticatedPrincipal,
    @Param('resourceId') resourceId: string,
    @Param('mediaId') mediaId: string,
  ) {
    return this.resources.removeMedia(principal.userId, resourceId, mediaId);
  }

  @Post(':resourceId/publish')
  @RequirePermissions('resource.publish')
  @UseGuards(CsrfGuard)
  @ApiOkResponse({ type: ResourceView })
  publish(
    @Principal() principal: AuthenticatedPrincipal,
    @Param('resourceId') resourceId: string,
    @Body() dto: PublishResourceDto,
  ) {
    return this.resources.publish(
      principal.userId,
      resourceId,
      dto.adultConsentConfirmed,
      dto.reason,
    );
  }

  @Post(':resourceId/archive')
  @RequirePermissions('resource.manage')
  @UseGuards(CsrfGuard)
  @ApiOkResponse({ type: ResourceView })
  archive(
    @Principal() principal: AuthenticatedPrincipal,
    @Param('resourceId') resourceId: string,
    @Body() dto: ArchiveResourceDto,
  ) {
    return this.resources.archive(principal.userId, resourceId, dto.reason);
  }
}
