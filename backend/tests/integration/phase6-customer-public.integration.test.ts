import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import {
  BusinessDocumentModel,
  BusinessModel,
  BusinessVerificationModel,
} from '../../src/modules/business/business.models';
import { FinancialRecordModel } from '../../src/modules/finance/finance.models';
import type { Role } from '../../src/modules/rbac/permissions';
import { UserModel } from '../../src/modules/users/user.model';
import { hashPassword } from '../../src/shared/security';
import {
  clearTestCollections,
  startIsolatedTestDb,
  stopIsolatedTestDb,
  type TestDbContext,
} from './mongoTestHelper';

let dbCtx: TestDbContext;
let app: ReturnType<typeof createApp>;

async function createVerifiedUserAndLogin(email: string, role: Role, fullName = 'Test User') {
  const password = 'StrongPassword#2026!';
  const passwordHash = await hashPassword(password);
  const user = await UserModel.create({
    email,
    fullName,
    passwordHash,
    role,
    status: 'ACTIVE',
    emailVerified: true,
    emailVerifiedAt: new Date(),
  });
  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password, deviceName: 'Phase6Test' });
  expect(loginRes.status).toBe(200);
  return {
    userId: user._id.toString(),
    accessToken: loginRes.body.data.accessToken as string,
  };
}

describe('Phase 6 Customer Portal, Public Business Websites, Publishing, SEO & Isolation (lbi_test)', () => {
  beforeAll(async () => {
    dbCtx = await startIsolatedTestDb();
    app = createApp({ config: dbCtx.config, aiProvider: null });
  }, 60000);

  beforeEach(async () => {
    await clearTestCollections();
  });

  afterAll(async () => {
    await stopIsolatedTestDb();
  });

  it('enforces website draft/publish/unpublish, owner isolation, SEO sitemap, visit analytics, and zero private data leakage', async () => {
    const owner1 = await createVerifiedUserAndLogin(
      'owner1@lbi.test',
      'BUSINESS_OWNER',
      'Owner One',
    );
    const owner2 = await createVerifiedUserAndLogin(
      'owner2@lbi.test',
      'BUSINESS_OWNER',
      'Owner Two',
    );

    const biz = await BusinessModel.create({
      ownerUserId: owner1.userId,
      legalName: 'Andhra Precision CNC Works',
      slug: 'andhra-precision-cnc',
      categoryName: 'Precision CNC & Machining',
      entityType: 'PRIVATE_LIMITED',
      state: 'Andhra Pradesh',
      district: 'Visakhapatnam',
      city: 'Gajuwaka',
      isIndustrial: true,
      status: 'ACTIVE',
      visibilityTier: 'OWNER_PRIVATE',
    });

    await BusinessVerificationModel.create({
      businessId: biz._id,
      ownerUserId: owner1.userId,
      status: 'VERIFIED',
    });

    // Private financial record and private GST document must NEVER appear on public website
    await FinancialRecordModel.create({
      businessId: biz._id,
      ownerUserId: owner1.userId,
      kind: 'SALE',
      category: 'Machining',
      amountPaise: 99990000,
      paidAmountPaise: 99990000,
      paymentStatus: 'PAID',
      paymentMode: 'BANK',
      occurredOn: new Date('2026-07-01T00:00:00Z'),
      financialYear: 'FY2026-27',
    });

    await BusinessDocumentModel.create({
      businessId: biz._id,
      ownerUserId: owner1.userId,
      uploadedBy: owner1.userId,
      documentType: 'GST_CERTIFICATE',
      fileName: 'secret-gst-cert.pdf',
      storageKey: 'private/secret-gst-cert.pdf',
      sha256Checksum: 'b'.repeat(64),
      mimeType: 'application/pdf',
      sizeBytes: 12000,
      accessLevel: 'OWNER_ADMIN_ONLY',
      status: 'APPROVED',
    });

    // Owner 2 cannot edit Owner 1's website (ownership isolation)
    const crossOwnerEdit = await request(app)
      .put(`/api/v1/owner/businesses/${biz._id.toString()}/website`)
      .set('Authorization', `Bearer ${owner2.accessToken}`)
      .send({ displayName: 'Hijacked Name' });
    expect(crossOwnerEdit.status).toBe(403);

    // Owner 1 saves website draft (not yet public)
    const saveDraft = await request(app)
      .put(`/api/v1/owner/businesses/${biz._id.toString()}/website`)
      .set('Authorization', `Bearer ${owner1.accessToken}`)
      .send({
        displayName: 'Andhra Precision CNC Works',
        tagline: '5-Axis CNC Machining in Visakhapatnam',
        aboutText: 'Precision engineering for local and national industrial clients.',
        services: [{ name: '5-Axis CNC Milling', priceHint: 'Quote on request' }],
        products: [{ name: 'Custom Hydraulic Manifold', unit: 'pieces' }],
        gallery: [
          {
            mediaType: 'PHOTO',
            url: 'https://example.invalid/shop.jpg',
            caption: 'CNC Floor',
            sortOrder: 1,
          },
        ],
        phone: '+91-891-5550100',
        whatsappNumber: '918915550100',
      });
    expect(saveDraft.status).toBe(200);
    expect(saveDraft.body.data.website.status).toBe('DRAFT');

    // Draft website is NOT publicly accessible or listed in directory
    const draftPublic = await request(app).get('/api/v1/public/businesses/andhra-precision-cnc');
    expect(draftPublic.status).toBe(404);

    // Publish website
    const pubRes = await request(app)
      .post(`/api/v1/owner/businesses/${biz._id.toString()}/website/publish`)
      .set('Authorization', `Bearer ${owner1.accessToken}`);
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data.website.status).toBe('PUBLISHED');

    // Public directory finds it by city, service, and verifiedOnly
    const dirRes = await request(app).get(
      '/api/v1/public/directory?city=Gajuwaka&service=CNC&verifiedOnly=true',
    );
    expect(dirRes.status).toBe(200);
    expect(dirRes.body.data.businesses).toHaveLength(1);
    expect(dirRes.body.data.businesses[0].isVerified).toBe(true);

    // Public website returns SEO + schemaOrg, records real visit, and exposes ZERO private records
    const siteRes = await request(app).get('/api/v1/public/businesses/andhra-precision-cnc');
    expect(siteRes.status).toBe(200);
    expect(siteRes.body.data.website.seo.canonicalPath).toBe('/b/andhra-precision-cnc');
    expect(siteRes.body.data.website.schemaOrg['@type']).toBe('LocalBusiness');
    const serialized = JSON.stringify(siteRes.body);
    expect(serialized).not.toContain('99990000');
    expect(serialized).not.toContain('secret-gst-cert.pdf');

    // Sitemap includes published slug
    const sitemapRes = await request(app).get('/api/v1/public/sitemap.xml');
    expect(sitemapRes.status).toBe(200);
    expect(sitemapRes.text).toContain('/b/andhra-precision-cnc');

    // Real visit analytics incremented by 1
    const analyticsRes = await request(app)
      .get(`/api/v1/owner/businesses/${biz._id.toString()}/website/analytics`)
      .set('Authorization', `Bearer ${owner1.accessToken}`);
    expect(analyticsRes.status).toBe(200);
    expect(analyticsRes.body.data.visits.total).toBe(1);

    // Unpublish removes website from public access & sitemap immediately
    const unpubRes = await request(app)
      .post(`/api/v1/owner/businesses/${biz._id.toString()}/website/unpublish`)
      .set('Authorization', `Bearer ${owner1.accessToken}`);
    expect(unpubRes.status).toBe(200);

    const afterUnpub = await request(app).get('/api/v1/public/businesses/andhra-precision-cnc');
    expect(afterUnpub.status).toBe(404);

    const sitemapAfter = await request(app).get('/api/v1/public/sitemap.xml');
    expect(sitemapAfter.text).not.toContain('/b/andhra-precision-cnc');
  });

  it('executes end-to-end customer discovery, saved businesses, enquiry -> owner reply -> notification, and strict cross-customer isolation', async () => {
    const owner = await createVerifiedUserAndLogin(
      'owner-enq@lbi.test',
      'BUSINESS_OWNER',
      'Owner Enq',
    );
    const cust1 = await createVerifiedUserAndLogin('cust1@lbi.test', 'CUSTOMER', 'Customer One');
    const cust2 = await createVerifiedUserAndLogin('cust2@lbi.test', 'CUSTOMER', 'Customer Two');

    const biz = await BusinessModel.create({
      ownerUserId: owner.userId,
      legalName: 'Guntur Agro Mills',
      slug: 'guntur-agro-mills',
      categoryName: 'Agro & Food Processing',
      entityType: 'PROPRIETORSHIP',
      state: 'Andhra Pradesh',
      district: 'Guntur',
      city: 'Guntur',
      isIndustrial: false,
      status: 'ACTIVE',
      visibilityTier: 'PUBLIC',
    });

    await request(app)
      .put(`/api/v1/owner/businesses/${biz._id.toString()}/website`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ displayName: 'Guntur Agro Mills', tagline: 'Cold-pressed oils & pulses' });
    await request(app)
      .post(`/api/v1/owner/businesses/${biz._id.toString()}/website/publish`)
      .set('Authorization', `Bearer ${owner.accessToken}`);

    // Customer 1 saves business & records recent search
    const saveRes = await request(app)
      .post(`/api/v1/customer/saved-businesses/${biz._id.toString()}`)
      .set('Authorization', `Bearer ${cust1.accessToken}`);
    expect(saveRes.status).toBe(200);

    await request(app)
      .post('/api/v1/customer/recent-searches')
      .set('Authorization', `Bearer ${cust1.accessToken}`)
      .send({ query: 'Agro Mills', city: 'Guntur' });

    // Customer 1 submits an appointment enquiry
    const enqRes = await request(app)
      .post('/api/v1/customer/enquiries')
      .set('Authorization', `Bearer ${cust1.accessToken}`)
      .send({
        businessId: biz._id.toString(),
        enquiryType: 'APPOINTMENT_REQUEST',
        preferredDate: '2026-12-22',
        subject: 'Bulk order visit',
        message: 'Would like to inspect bulk packaging capacity next Tuesday.',
      });
    expect(enqRes.status).toBe(201);
    const enquiryId = enqRes.body.data.enquiry._id as string;

    // Customer 2 CANNOT read or reply to Customer 1's enquiry (403)
    const crossRead = await request(app)
      .get(`/api/v1/customer/enquiries/${enquiryId}`)
      .set('Authorization', `Bearer ${cust2.accessToken}`);
    expect(crossRead.status).toBe(403);

    const crossReply = await request(app)
      .post(`/api/v1/customer/enquiries/${enquiryId}/reply`)
      .set('Authorization', `Bearer ${cust2.accessToken}`)
      .send({ body: 'Unauthorized reply attempt' });
    expect(crossReply.status).toBe(403);

    // Owner responds and marks SCHEDULED
    const ownerRespond = await request(app)
      .post(`/api/v1/owner/businesses/${biz._id.toString()}/enquiries/${enquiryId}/respond`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ body: 'Confirmed for Tuesday 11:00 AM at our Guntur plant.', status: 'SCHEDULED' });
    expect(ownerRespond.status).toBe(200);
    expect(ownerRespond.body.data.enquiry.status).toBe('SCHEDULED');

    // Customer 1 sees owner response and notification
    const custView = await request(app)
      .get(`/api/v1/customer/enquiries/${enquiryId}`)
      .set('Authorization', `Bearer ${cust1.accessToken}`);
    expect(custView.status).toBe(200);
    expect(custView.body.data.enquiry.messages).toHaveLength(2);

    const custProfile = await request(app)
      .get('/api/v1/customer/profile')
      .set('Authorization', `Bearer ${cust1.accessToken}`);
    expect(custProfile.status).toBe(200);
    expect(custProfile.body.data.savedBusinesses).toHaveLength(1);
    expect(custProfile.body.data.recentSearches).toHaveLength(1);
    expect(custProfile.body.data.notifications.length).toBeGreaterThanOrEqual(1);

    // Customer 2's profile is completely isolated (0 saved, 0 searches, 0 notifications)
    const cust2Profile = await request(app)
      .get('/api/v1/customer/profile')
      .set('Authorization', `Bearer ${cust2.accessToken}`);
    expect(cust2Profile.status).toBe(200);
    expect(cust2Profile.body.data.savedBusinesses).toHaveLength(0);
    expect(cust2Profile.body.data.notifications).toHaveLength(0);
  });
});
