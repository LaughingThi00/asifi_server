import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module.js';
import { PermissionsGuard } from '../authorization/permissions.guard.js';
import { MediaModule } from '../media/media.module.js';
import {
  ResourceCounter,
  ResourceCounterSchema,
  ResourcePost,
  ResourcePostSchema,
} from './resource.schema.js';
import { AdminResourcesController, PublicResourcesController } from './resources.controller.js';
import { ResourcesService } from './resources.service.js';

@Module({
  imports: [
    AuthModule,
    MediaModule,
    MongooseModule.forFeature([
      { name: ResourcePost.name, schema: ResourcePostSchema },
      { name: ResourceCounter.name, schema: ResourceCounterSchema },
    ]),
  ],
  controllers: [PublicResourcesController, AdminResourcesController],
  providers: [ResourcesService, PermissionsGuard],
  exports: [ResourcesService, MongooseModule],
})
export class ResourcesModule {}
