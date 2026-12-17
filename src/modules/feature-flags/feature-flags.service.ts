import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigManagerService } from '../config-manager/config-manager.service.js';
export type FeatureKey =
  | 'signup'
  | 'googleOAuth'
  | 'organizations'
  | 'payments'
  | 'pay2s'
  | 'paddle'
  | 'credits'
  | 'actionPricing'
  | 'reports'
  | 'notifications'
  | 'twoFactor'
  | 'passkeys';
@Injectable()
export class FeatureFlagsService {
  constructor(private config: ConfigManagerService) {}
  async all(): Promise<Record<FeatureKey, boolean>> {
    const raw = (await this.config.get('FEATURE_FLAGS_JSON')) ?? '{}';
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('FEATURE_FLAGS_JSON is invalid');
    }
    const value = parsed as Partial<Record<FeatureKey, unknown>>;
    return {
      signup: value.signup === true,
      googleOAuth: value.googleOAuth === true,
      organizations: value.organizations === true,
      payments: value.payments === true,
      pay2s: value.pay2s === true,
      paddle: value.paddle === true,
      credits: value.credits === true,
      actionPricing: value.actionPricing === true,
      reports: value.reports === true,
      notifications: value.notifications === true,
      twoFactor: value.twoFactor === true,
      passkeys: value.passkeys === true,
    };
  }
  async require(key: FeatureKey) {
    if (!(await this.all())[key]) throw new NotFoundException();
  }
}
