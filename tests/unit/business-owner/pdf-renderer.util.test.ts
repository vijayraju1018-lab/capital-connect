import { describe, expect, it } from 'vitest';
import { UnconfiguredEmailDeliveryProvider } from '../../../src/modules/business-owner/notifications/notification-delivery.interface';
import { formatDateKeyInTimezone } from '../../../src/modules/business-owner/services/reminder-scheduler.service';
import { renderStructuredReportPdf } from '../../../src/modules/business-owner/utils/pdf-renderer.util';

describe('Phase 10 PDF Renderer, Email Delivery & Timezone Helpers', () => {
  it('generates a valid multi-page PDF 1.4 binary with escaped text, page numbers, and disclaimers', () => {
    const manyRows = Array.from({ length: 65 }, (_, i) => [
      `ITEM-${i + 1}`,
      `Sample Material (${i + 1}) \\ Backslash`,
      `${i + 10}.000`,
      '120.00',
    ]);

    const { buffer, pageCount } = renderStructuredReportPdf({
      title: 'Inventory Valuation (WAC) Report',
      subtitle: 'Multi-page verification test',
      businessName: 'Deccan Precision (India) Pvt Ltd',
      generatedAt: '2026-12-18T18:00:00.000Z',
      reportingPeriodLabel: 'FY2026-27',
      currency: 'INR',
      units: 'Scale 3 / Scale 2',
      sections: [
        {
          heading: 'Summary',
          keyValues: [
            { label: 'Total Inventory Value', value: '₹ 95000.00' },
            { label: 'Total Items', value: '65' },
          ],
          table: {
            headers: ['Code', 'Name', 'Qty', 'Cost'],
            rows: manyRows,
          },
        },
      ],
      notesAndDisclaimers: [
        'Inventory valuation is separate from profit & cash flow.',
        'All quantities computed with BigInt precision.',
      ],
    });

    const text = buffer.toString('latin1');
    expect(pageCount).toBeGreaterThanOrEqual(2);
    expect(text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('Page 1 of ');
    expect(text).toContain(`Page ${pageCount} of ${pageCount}`);
    expect(text).toContain('Deccan Precision \\(India\\) Pvt Ltd');
    expect(text).toContain('INR 95000.00');
  });

  it('keeps UnconfiguredEmailDeliveryProvider honest without pretending delivery', async () => {
    const provider = new UnconfiguredEmailDeliveryProvider();
    expect(provider.isConfigured()).toBe(false);
    const res = await provider.sendEmail();
    expect(res.delivered).toBe(false);
    expect(res.status).toBe('unconfigured');
  });

  it('formats business timezone date keys accurately', () => {
    // 2026-04-01T20:00:00.000Z is already 2026-04-02 in Asia/Kolkata (UTC+5:30)!
    const d = new Date('2026-04-01T20:00:00.000Z');
    expect(formatDateKeyInTimezone(d, 'UTC')).toBe('2026-04-01');
    expect(formatDateKeyInTimezone(d, 'Asia/Kolkata')).toBe('2026-04-02');
  });
});
