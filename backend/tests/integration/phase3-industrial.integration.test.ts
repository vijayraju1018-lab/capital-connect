import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { InMemoryEmailAdapter } from '../../src/modules/auth/email.adapter';
import type { Role } from '../../src/modules/rbac/permissions';
import { UserModel } from '../../src/modules/users/user.model';
import { convertMechanicalUnit } from '../../src/shared/indianFinance';
import { hashPassword } from '../../src/shared/security';
import {
  clearTestCollections,
  startIsolatedTestDb,
  stopIsolatedTestDb,
  type TestDbContext,
} from './mongoTestHelper';

describe('Phase 3 Industrial Procurement, Production, Units & Isolation (lbi_test)', () => {
  let dbCtx: TestDbContext;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    dbCtx = await startIsolatedTestDb();
    app = createApp({ config: dbCtx.config, emailAdapter: new InMemoryEmailAdapter() });
  });
  beforeEach(async () => {
    await clearTestCollections();
  });
  afterAll(async () => {
    await stopIsolatedTestDb();
  });

  async function seedOwner(email: string, role: Role = 'BUSINESS_OWNER') {
    const password = 'IndPhase3#2026!';
    await UserModel.create({
      email,
      fullName: `Owner ${email}`,
      passwordHash: await hashPassword(password),
      role,
      status: 'ACTIVE',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      tokenVersion: 0,
      failedLoginAttempts: 0,
    });
    const r = await request(app).post('/api/v1/auth/login').send({ email, password });
    return r.body.data.accessToken as string;
  }

  it('converts compatible mechanical units (mm/cm/metres, kg/tonnes) and rejects incompatible ones', () => {
    expect(convertMechanicalUnit(150, 'cm', 'metres')).toBe(1.5);
    expect(convertMechanicalUnit(2.5, 'metres', 'mm')).toBe(2500);
    expect(convertMechanicalUnit(1.25, 'tonnes', 'kg')).toBe(1250);
    expect(() => convertMechanicalUnit(10, 'kg', 'litres')).toThrow(/Incompatible/i);
  });

  it('executes supplier -> PO -> approval -> goods receipt -> inventory valuation & production progress', async () => {
    const tokenA = await seedOwner('ind-ops-a@lbi.test');
    const tokenB = await seedOwner('ind-ops-b@lbi.test');

    const biz = await request(app)
      .post('/api/v1/businesses')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        legalName: 'Rajahmundry Steel Fabricators',
        slug: 'rajahmundry-steel-fab',
        categoryName: 'Mechanical Fabrication',
        entityType: 'PRIVATE_LIMITED',
        state: 'Andhra Pradesh',
        district: 'East Godavari',
        city: 'Rajahmundry',
        isIndustrial: true,
      });
    const bizId = biz.body.data.id as string;

    const mat = await request(app)
      .post(`/api/v1/industrial/${bizId}/raw-materials`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        materialCode: 'MS-PLATE-10',
        name: 'MS Plate 10mm',
        unit: 'kg',
        reorderLevel: 200,
        standardUnitCostPaise: 8000,
        openingQuantity: 100,
      });
    expect(mat.status).toBe(201);
    const matId = mat.body.data.rawMaterial.id as string;

    const sup = await request(app)
      .post(`/api/v1/industrial/${bizId}/suppliers`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ supplierCode: 'SUP-01', name: 'Vizag Steel Corp', district: 'Visakhapatnam' });
    expect(sup.status).toBe(201);
    const supId = sup.body.data.supplier._id as string;

    // Create PO (300 kg @ 9000 paise = 2,700,000 paise) -> cannot receive before approve
    const po = await request(app)
      .post(`/api/v1/industrial/${bizId}/purchase-orders`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        supplierId: supId,
        poNumber: 'PO-IND-01',
        items: [{ rawMaterialId: matId, quantity: 300, unit: 'kg', unitPricePaise: 9000 }],
      });
    expect(po.status).toBe(201);
    const poId = po.body.data.purchaseOrder._id as string;

    const prematureRecv = await request(app)
      .post(`/api/v1/industrial/${bizId}/purchase-orders/${poId}/receive`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(prematureRecv.status).toBe(400);

    // Approve then receive goods -> inventory becomes 400 kg, valuation 800,000 + 2,700,000 = 3,500,000 paise
    expect(
      (
        await request(app)
          .post(`/api/v1/industrial/${bizId}/purchase-orders/${poId}/approve`)
          .set('Authorization', `Bearer ${tokenA}`)
      ).status,
    ).toBe(200);

    const recv = await request(app)
      .post(`/api/v1/industrial/${bizId}/purchase-orders/${poId}/receive`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(recv.status).toBe(200);
    expect(recv.body.data.purchaseOrder.status).toBe('RECEIVED');

    const inv = await request(app)
      .get(`/api/v1/industrial/${bizId}/inventory`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(inv.body.data.inventory[0].closingQuantity).toBe(400);
    expect(inv.body.data.inventory[0].valuationPaise).toBe(3500000);
    expect(inv.body.data.inventory[0].isLowStock).toBe(false);

    // Machine, product & production order progress
    const prod = await request(app)
      .post(`/api/v1/industrial/${bizId}/products`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        sku: 'TANK-5KL',
        name: '5KL Storage Tank',
        unit: 'pieces',
        standardPricePaise: 4500000,
      });
    expect(prod.status).toBe(201);

    const pOrder = await request(app)
      .post(`/api/v1/industrial/${bizId}/production-orders`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        productId: prod.body.data.product._id,
        orderNumber: 'PRD-01',
        plannedQuantity: 4,
        unit: 'pieces',
        materialCostPaise: 500000,
        labourCostPaise: 200000,
      });
    expect(pOrder.status).toBe(201);
    const pOrderId = pOrder.body.data.productionOrder._id as string;

    const prog = await request(app)
      .patch(`/api/v1/industrial/${bizId}/production-orders/${pOrderId}/progress`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ completedQuantity: 4, status: 'COMPLETED' });
    expect(prog.status).toBe(200);
    expect(prog.body.data.productionOrder.status).toBe('COMPLETED');

    // Cross-business isolation check: Owner B cannot list Owner A's POs or suppliers
    expect(
      (
        await request(app)
          .get(`/api/v1/industrial/${bizId}/purchase-orders`)
          .set('Authorization', `Bearer ${tokenB}`)
      ).status,
    ).toBe(403);
  });
});
