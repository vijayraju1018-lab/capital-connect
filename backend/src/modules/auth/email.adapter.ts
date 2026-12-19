export interface EmailVerificationDispatch {
  toEmail: string;
  fullName: string;
  verificationToken: string;
  expiresAt: Date;
}

export interface PasswordResetDispatch {
  toEmail: string;
  fullName: string;
  resetToken: string;
  expiresAt: Date;
}

export interface EmailDeliveryAdapter {
  sendVerificationEmail(payload: EmailVerificationDispatch): Promise<void>;
  sendPasswordResetEmail(payload: PasswordResetDispatch): Promise<void>;
}

/**
 * Default Phase 1 email adapter.
 * Never prints raw tokens, secrets, or sensitive credentials to stdout/logs.
 */
export class SafeNoopEmailAdapter implements EmailDeliveryAdapter {
  async sendVerificationEmail(payload: EmailVerificationDispatch): Promise<void> {
    if (process.env.NODE_ENV !== 'test') {
      console.log(
        JSON.stringify({
          event: 'email_verification_dispatched',
          recipientDomain: payload.toEmail.split('@')[1] ?? 'unknown',
          expiresAt: payload.expiresAt.toISOString(),
        }),
      );
    }
  }

  async sendPasswordResetEmail(payload: PasswordResetDispatch): Promise<void> {
    if (process.env.NODE_ENV !== 'test') {
      console.log(
        JSON.stringify({
          event: 'password_reset_dispatched',
          recipientDomain: payload.toEmail.split('@')[1] ?? 'unknown',
          expiresAt: payload.expiresAt.toISOString(),
        }),
      );
    }
  }
}

/**
 * In-memory capture adapter strictly for isolated automated tests (lbi_test).
 */
export class InMemoryEmailAdapter implements EmailDeliveryAdapter {
  public readonly verificationEmails: EmailVerificationDispatch[] = [];
  public readonly passwordResetEmails: PasswordResetDispatch[] = [];

  async sendVerificationEmail(payload: EmailVerificationDispatch): Promise<void> {
    this.verificationEmails.push(payload);
  }

  async sendPasswordResetEmail(payload: PasswordResetDispatch): Promise<void> {
    this.passwordResetEmails.push(payload);
  }

  clear(): void {
    this.verificationEmails.length = 0;
    this.passwordResetEmails.length = 0;
  }
}
