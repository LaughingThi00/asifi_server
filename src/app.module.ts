import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { MongooseModule } from '@nestjs/mongoose';
import { validateEnvironment } from './config/config.js';
import { InfrastructureModule } from './infrastructure/infrastructure.module.js';
import { ConfigManagerModule } from './modules/config-manager/config-manager.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { PlansModule } from './modules/plans/plans.module.js';
import { EntitlementsModule } from './modules/entitlements/entitlements.module.js';
import { PaymentsModule } from './modules/payments/payments.module.js';
import { WebhooksModule } from './modules/webhooks/webhooks.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { RateLimitModule } from './modules/rate-limit/rate-limit.module.js';
import { TurnstileModule } from './modules/turnstile/turnstile.module.js';
import { AdminModule } from './modules/admin/admin.module.js';
import { MediaModule } from './modules/media/media.module.js';
import { OrganizationsModule } from './modules/organizations/organizations.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { MailModule } from './modules/mail/mail.module.js';
import { FeatureFlagsModule } from './modules/feature-flags/feature-flags.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { LegalModule } from './modules/legal/legal.module.js';
import { ActionPricingModule } from './modules/action-pricing/action-pricing.module.js';
import { JobsModule } from './modules/jobs/jobs.module.js';
import { ContactModule } from './modules/contact/contact.module.js';
import { ResourcesModule } from './modules/resources/resources.module.js';
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnvironment }),
    MongooseModule.forRootAsync({
      useFactory: () => ({
        uri: process.env.MONGODB_URI!,
        serverSelectionTimeoutMS: 5000,
        connectTimeoutMS: 5000,
        maxPoolSize: 50,
        minPoolSize: 1,
        autoIndex:
          process.env.NODE_ENV !== 'production' && process.env.OPENAPI_GENERATION !== 'true',
        autoCreate: process.env.OPENAPI_GENERATION !== 'true',
        lazyConnection:
          process.env.NODE_ENV === 'test' && process.env.OPENAPI_GENERATION === 'true',
        retryAttempts: 0,
      }),
    }),
    InfrastructureModule,
    JobsModule,
    AuditModule,
    ConfigManagerModule,
    MailModule,
    RateLimitModule,
    TurnstileModule,
    FeatureFlagsModule,
    HealthModule,
    UsersModule,
    AuthModule,
    AdminModule,
    OrganizationsModule,
    PlansModule,
    EntitlementsModule,
    ActionPricingModule,
    PaymentsModule,
    WebhooksModule,
    MediaModule,
    NotificationsModule,
    ReportsModule,
    LegalModule,
    ContactModule,
    ResourcesModule,
  ],
})
export class AppModule {}
