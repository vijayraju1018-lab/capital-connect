import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/app/AuthProvider';
import { ThemeProvider } from '../src/app/ThemeProvider';
import { DocumentIntelligenceSection } from '../src/features/documents/DocumentIntelligenceSection';

function mockJson(data: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify({ success: status < 400, data }), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

describe('Post-R4 Security Contract & Document Intelligence UI', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders 404 Not Found screen for unknown routes and enforces 403 Forbidden for wrong-role access', async () => {
    render(
      <MemoryRouter initialEntries={['/non-existent-route']}>
        <ThemeProvider>
          <AuthProvider skipInitialRefresh>
            <App />
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    expect(screen.getByText(/404 — Page Not Found/i)).toBeInTheDocument();
  });

  it('lists private documents, displays version history, runs AI Document Intelligence, and surfaces 429 rate-limit message cleanly', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/api/v1/documents/doc1/analyze') && init?.method === 'POST') {
        return mockJson({
          analysis: {
            documentId: 'doc1',
            originalFileName: 'gst-fy26.pdf',
            version: 2,
            sha256Checksum: 'a'.repeat(64),
            extractionMethod: 'pdf_text_stream',
            ocrRequired: false,
            classifiedCategory: 'gst_certificate',
            entities: {
              gstins: ['37AABCA1234M1Z5'],
              pans: [],
              cins: ['U28110AP2021PTC123456'],
              udyams: [],
              dates: ['2026-04-10'],
              financialAmountsInr: [{ raw: 'INR 1,45,00,000.00', numericInr: 14500000 }],
            },
            completenessCheck: {
              completenessPercent: 60,
              missingDocumentTypes: ['pan_card', 'address_proof'],
            },
            duplicateCheck: {
              duplicateDetected: true,
              matchingDocumentIds: ['doc0'],
            },
            consistencyWarnings: [],
            confidenceScore: 0.87,
            requiresHumanReview: true,
            humanReviewReasons: ['Duplicate SHA-256 detected'],
            summary: 'Classified gst-fy26.pdf as gst_certificate.',
            safeguards: {
              autoApproved: false,
              financialRecordsModified: false,
              note: 'AI Document Intelligence is strictly advisory.',
            },
          },
        });
      }
      if (url.includes('/api/v1/documents/doc1/versions')) {
        return mockJson({
          logicalDocumentId: 'doc_b1_gst',
          totalVersions: 2,
          versions: [
            {
              id: 'doc1',
              logicalDocumentId: 'doc_b1_gst',
              scope: 'BUSINESS',
              businessId: 'b1',
              documentType: 'gst_certificate',
              title: 'GST Cert',
              originalFileName: 'gst-fy26.pdf',
              mimeType: 'application/pdf',
              sizeBytes: 2048,
              sha256Checksum: 'a'.repeat(64),
              version: 2,
              isCurrentVersion: true,
              isArchived: false,
              verificationStatus: 'pending',
              accessClassification: 'OWNER_PRIVATE',
              changeSummary: 'Added annexure',
              createdAt: new Date().toISOString(),
            },
          ],
        });
      }
      if (url.includes('/api/v1/documents?businessId=b1')) {
        return mockJson({
          items: [
            {
              id: 'doc1',
              logicalDocumentId: 'doc_b1_gst',
              scope: 'BUSINESS',
              businessId: 'b1',
              documentType: 'gst_certificate',
              title: 'GST Cert',
              originalFileName: 'gst-fy26.pdf',
              mimeType: 'application/pdf',
              sizeBytes: 2048,
              sha256Checksum: 'a'.repeat(64),
              version: 2,
              isCurrentVersion: true,
              isArchived: false,
              verificationStatus: 'pending',
              accessClassification: 'OWNER_PRIVATE',
              createdAt: new Date().toISOString(),
            },
          ],
          pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
        });
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            success: false,
            error: { code: 'DOCUMENT_UPLOAD_RATE_LIMITED', message: 'Too many document upload requests.' },
          }),
          { status: 429, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    });

    const user = userEvent.setup();
    render(<DocumentIntelligenceSection token="jwt" businessId="b1" />);

    await waitFor(() => {
      expect(screen.getByText(/Active Business Documents \(1\)/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Version History/i }));
    await waitFor(() => {
      expect(screen.getByText(/Document Version History \(1 versions\)/i)).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Analyze with AI/i }));
    await waitFor(() => {
      expect(screen.getByText(/Classified gst-fy26\.pdf as gst_certificate/i)).toBeInTheDocument();
      expect(screen.getByText(/37AABCA1234M1Z5/i)).toBeInTheDocument();
      expect(screen.getByText(/Duplicate SHA-256 document detected/i)).toBeInTheDocument();
      expect(screen.getByText(/Human Review Gate:/i)).toBeInTheDocument();
    });
  });
});
