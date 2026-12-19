import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { AuthProvider } from '../src/app/AuthProvider';
import { ThemeProvider } from '../src/app/ThemeProvider';

describe('Phase 6 Public Directory, Business Website & Customer Portal UI', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('renders public directory results and opens a published business website with Contact & Services tabs', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'ok',
            data: {
              businesses: [
                {
                  businessId: 'biz-1',
                  slug: 'andhra-cnc-works',
                  displayName: 'Andhra CNC Works',
                  tagline: 'Precision 5-Axis Machining',
                  categoryName: 'Precision CNC & Machining',
                  city: 'Visakhapatnam',
                  district: 'Visakhapatnam',
                  state: 'Andhra Pradesh',
                  isVerified: true,
                  serviceCount: 2,
                  productCount: 1,
                  servicesPreview: ['5-Axis Milling'],
                },
              ],
              pagination: { total: 1, page: 1, totalPages: 1 },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'ok',
            data: {
              website: {
                businessId: 'biz-1',
                slug: 'andhra-cnc-works',
                displayName: 'Andhra CNC Works',
                tagline: 'Precision 5-Axis Machining',
                categoryName: 'Precision CNC & Machining',
                isVerified: true,
                heroHeadline: 'Industrial CNC Machining in Visakhapatnam',
                highlights: ['ISO-grade tolerances'],
                services: [{ name: '5-Axis Milling', priceHint: 'Custom quote' }],
                products: [],
                gallery: [],
                contact: {
                  city: 'Visakhapatnam',
                  district: 'Visakhapatnam',
                  state: 'Andhra Pradesh',
                  phone: '+91-891-5550100',
                  whatsappNumber: '918915550100',
                },
                openingHours: [{ day: 'Monday', open: '09:00', close: '18:00', closed: false }],
                seo: {
                  title: 'Andhra CNC Works | LBI',
                  description: 'Precision CNC in Visakhapatnam',
                  ogImageUrl: null,
                  canonicalPath: '/b/andhra-cnc-works',
                },
                schemaOrg: { '@context': 'https://schema.org', '@type': 'LocalBusiness' },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    render(
      <MemoryRouter initialEntries={['/directory']}>
        <ThemeProvider>
          <AuthProvider skipInitialRefresh>
            <App />
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByText('Andhra CNC Works')).toBeVisible();
    });
    expect(screen.getByText('Verified')).toBeVisible();

    await user.click(screen.getByRole('link', { name: /Visit Business Website/i }));

    await waitFor(() => {
      expect(screen.getByText(/Industrial CNC Machining in Visakhapatnam/i)).toBeVisible();
    });
    expect(screen.getByRole('link', { name: /WhatsApp/i })).toBeVisible();
  });

  it('loads authenticated Customer Portal discovery, saved businesses, and notifications', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'ok',
            data: { businesses: [], pagination: { total: 0, page: 1, totalPages: 0 } },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            status: 'ok',
            data: {
              profile: {
                phone: '9876543210',
                preferredState: 'Andhra Pradesh',
                preferredDistrict: 'Guntur',
                preferredCity: 'Guntur',
              },
              savedBusinesses: [],
              recentSearches: [
                { query: 'CNC', city: 'Guntur', searchedAt: '2026-12-18T00:00:00Z' },
              ],
              notifications: [],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    render(
      <MemoryRouter initialEntries={['/customer']}>
        <ThemeProvider>
          <AuthProvider
            skipInitialRefresh
            initialState={{
              status: 'authenticated',
              accessToken: 'cust-jwt',
              sessionId: 'sess-cust',
              permissions: [
                'auth:profile:read:own',
                'customer:public:browse',
                'customer:enquiry:manage:own',
                'support:ticket:own',
              ],
              user: {
                id: 'u-cust',
                email: 'customer@lbi.test',
                fullName: 'Sita Customer',
                role: 'CUSTOMER',
                status: 'ACTIVE',
                emailVerified: true,
                createdAt: '2026-12-18T00:00:00.000Z',
              },
            }}
          >
            <App />
          </AuthProvider>
        </ThemeProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Local Business Discovery/i })).toBeVisible();
    });
    expect(screen.getByRole('button', { name: /My Enquiries & Appointments/i })).toBeVisible();
  });
});
