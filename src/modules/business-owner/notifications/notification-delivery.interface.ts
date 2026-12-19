import { NotificationCategory } from '../constants/phase10-reports-notifications.constants';

export interface EmailDeliveryRequest {
  idempotencyKey: string;
  to: string;
  subject: string;
  textBody: string;
  businessId: string;
  category: NotificationCategory;
  referenceId?: string;
}

export interface EmailDeliveryResult {
  delivered: boolean;
  status: 'delivered' | 'unconfigured' | 'failed';
  provider: string;
  messageId?: string;
  reason?: string;
}

/**
 * Injectable outbound notification delivery abstraction.
 * In-app notifications remain functional even when email delivery is unconfigured.
 */
export interface NotificationDeliveryProvider {
  readonly providerName: string;
  isConfigured(): boolean;
  sendEmail(input: EmailDeliveryRequest): Promise<EmailDeliveryResult>;
}

/**
 * Safe fail-honest default email provider used when SMTP/API email credentials are not configured.
 * Never pretends an email was delivered.
 */
export class UnconfiguredEmailDeliveryProvider implements NotificationDeliveryProvider {
  public readonly providerName = 'unconfigured';

  isConfigured(): boolean {
    return false;
  }

  async sendEmail(): Promise<EmailDeliveryResult> {
    return {
      delivered: false,
      status: 'unconfigured',
      provider: this.providerName,
      reason: 'Email delivery provider is not configured on this server environment',
    };
  }
}
