import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module.js';
import { PermissionsGuard } from '../authorization/permissions.guard.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { UsersModule } from '../users/users.module.js';
import { ContactMessage, ContactMessageSchema } from './contact-message.schema.js';
import { AdminMessagesController, ContactController } from './contact.controller.js';

@Module({
  imports: [
    AuthModule,
    NotificationsModule,
    UsersModule,
    MongooseModule.forFeature([{ name: ContactMessage.name, schema: ContactMessageSchema }]),
  ],
  controllers: [ContactController, AdminMessagesController],
  providers: [PermissionsGuard],
})
export class ContactModule {}
