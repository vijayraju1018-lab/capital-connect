import { Types } from 'mongoose';
import { ConflictError, NotFoundError, ValidationError } from '../../../core/errors';
import { AuthenticatedUser } from '../../../core/types';
import {
  BusinessModel,
  InventoryItemModel,
  PurchaseOrderModel,
  SupplierDocument,
  SupplierModel,
} from '../models';
import { decimal128ToMinorUnits, minorUnitsToDecimalString } from '../utils/money.util';
import {
  CreateSupplierInput,
  UpdateSupplierInput,
} from '../validators/phase6-industrial.validators';
import { recordAuditEvent } from './audit-log.service';

export interface SupplierDto {
  id: string;
  businessId: string;
  ownerId: string;
  supplierCode: string;
  name: string;
  legalName?: string;
  gstin?: string;
  pan?: string;
  contact: SupplierDocument['contact'];
  address: SupplierDocument['address'];
  suppliedCategories: string[];
  suppliedItemIds: string[];
  paymentTerms: SupplierDocument['paymentTerms'];
  status: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export function toSupplierDto(doc: SupplierDocument): SupplierDto {
  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    ownerId: doc.ownerId,
    supplierCode: doc.supplierCode,
    name: doc.name,
    legalName: doc.legalName,
    gstin: doc.gstin,
    pan: doc.pan,
    contact: doc.contact,
    address: doc.address,
    suppliedCategories: [...doc.suppliedCategories],
    suppliedItemIds: doc.suppliedItemIds.map((id) => id.toString()),
    paymentTerms: doc.paymentTerms,
    status: doc.status,
    createdBy: doc.createdBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

async function assertSuppliedItemsBelongToBusiness(
  businessId: string,
  itemIds: string[]
): Promise<void> {
  if (itemIds.length === 0) return;
  const uniqueIds = Array.from(new Set(itemIds));
  const count = await InventoryItemModel.countDocuments({
    _id: { $in: uniqueIds },
    businessId,
  });
  if (count !== uniqueIds.length) {
    throw new ValidationError(
      'One or more suppliedItemIds do not belong to this business',
      'INVALID_SUPPLIED_ITEMS'
    );
  }
}

export async function createSupplier(
  businessId: string,
  input: CreateSupplierInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<SupplierDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select(
    '_id ownerId'
  );
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const existing = await SupplierModel.findOne({
    businessId,
    supplierCode: input.supplierCode,
  }).select('_id');

  if (existing) {
    throw new ConflictError(
      `Supplier code "${input.supplierCode}" already exists for this business`,
      'DUPLICATE_SUPPLIER_CODE'
    );
  }

  await assertSuppliedItemsBelongToBusiness(businessId, input.suppliedItemIds);

  const created = await SupplierModel.create({
    businessId: business._id,
    ownerId: business.ownerId,
    supplierCode: input.supplierCode,
    name: input.name,
    legalName: input.legalName,
    gstin: input.gstin,
    pan: input.pan,
    contact: input.contact,
    address: input.address,
    suppliedCategories: input.suppliedCategories,
    suppliedItemIds: input.suppliedItemIds.map((id) => new Types.ObjectId(id)),
    paymentTerms: input.paymentTerms,
    createdBy: actor.userId,
  });

  await recordAuditEvent({
    businessId: business._id,
    ownerId: business.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'SUPPLIER_CREATED',
    entityType: 'supplier',
    entityId: created._id.toString(),
    newState: {
      supplierCode: created.supplierCode,
      name: created.name,
      status: created.status,
    },
    requestId,
  });

  return toSupplierDto(created);
}

export async function listSuppliers(
  businessId: string,
  query: {
    page: number;
    limit: number;
    status?: string;
    category?: string;
  }
): Promise<{ items: SupplierDto[]; total: number }> {
  const filter: Record<string, unknown> = { businessId };
  if (query.status) filter.status = query.status;
  if (query.category) filter.suppliedCategories = query.category;

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    SupplierModel.find(filter).sort({ name: 1 }).skip(skip).limit(query.limit),
    SupplierModel.countDocuments(filter),
  ]);

  return { items: items.map(toSupplierDto), total };
}

export async function getSupplierWithSummary(
  businessId: string,
  supplierId: string
): Promise<{
  supplier: SupplierDto;
  purchaseSummary: {
    totalOrders: number;
    totalOrderedValue: string;
    totalReceivedValue: string;
    totalPaidAmount: string;
    outstandingPayableAmount: string;
  };
}> {
  const supplier = await SupplierModel.findOne({ _id: supplierId, businessId });
  if (!supplier) {
    throw new NotFoundError('Supplier not found', 'SUPPLIER_NOT_FOUND');
  }

  const pos = await PurchaseOrderModel.find({
    businessId,
    supplierId: supplier._id,
    status: { $ne: 'cancelled' },
  }).select('grandTotal totalReceivedValue totalPaidAmount outstandingPayableAmount');

  let orderedMinor = 0n;
  let receivedMinor = 0n;
  let paidMinor = 0n;
  let outstandingMinor = 0n;

  for (const po of pos) {
    orderedMinor += decimal128ToMinorUnits(po.grandTotal);
    receivedMinor += decimal128ToMinorUnits(po.totalReceivedValue);
    paidMinor += decimal128ToMinorUnits(po.totalPaidAmount);
    outstandingMinor += decimal128ToMinorUnits(po.outstandingPayableAmount);
  }

  return {
    supplier: toSupplierDto(supplier),
    purchaseSummary: {
      totalOrders: pos.length,
      totalOrderedValue: minorUnitsToDecimalString(orderedMinor),
      totalReceivedValue: minorUnitsToDecimalString(receivedMinor),
      totalPaidAmount: minorUnitsToDecimalString(paidMinor),
      outstandingPayableAmount: minorUnitsToDecimalString(outstandingMinor),
    },
  };
}

export async function updateSupplier(
  businessId: string,
  supplierId: string,
  input: UpdateSupplierInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<SupplierDto> {
  const supplier = await SupplierModel.findOne({ _id: supplierId, businessId });
  if (!supplier) {
    throw new NotFoundError('Supplier not found', 'SUPPLIER_NOT_FOUND');
  }

  if (input.suppliedItemIds) {
    await assertSuppliedItemsBelongToBusiness(businessId, input.suppliedItemIds);
  }

  const previousState = {
    name: supplier.name,
    status: supplier.status,
  };

  if (input.name !== undefined) supplier.name = input.name;
  if (input.legalName !== undefined) supplier.legalName = input.legalName;
  if (input.gstin !== undefined) supplier.gstin = input.gstin;
  if (input.contact) supplier.contact = { ...supplier.contact, ...input.contact };
  if (input.suppliedCategories !== undefined) supplier.suppliedCategories = input.suppliedCategories;
  if (input.suppliedItemIds !== undefined) {
    supplier.suppliedItemIds = input.suppliedItemIds.map((id) => new Types.ObjectId(id));
  }
  if (input.paymentTerms) {
    supplier.paymentTerms = { ...supplier.paymentTerms, ...input.paymentTerms };
  }
  if (input.status !== undefined) supplier.status = input.status;

  await supplier.save();

  await recordAuditEvent({
    businessId: supplier.businessId,
    ownerId: supplier.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'SUPPLIER_UPDATED',
    entityType: 'supplier',
    entityId: supplier._id.toString(),
    previousState,
    newState: {
      name: supplier.name,
      status: supplier.status,
    },
    requestId,
  });

  return toSupplierDto(supplier);
}
