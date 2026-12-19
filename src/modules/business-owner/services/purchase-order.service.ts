import crypto from 'node:crypto';
import { Types } from 'mongoose';
import { runInTransaction } from '../../../config';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../core/errors';
import { AuthenticatedUser, CurrencyCode } from '../../../core/types';
import {
  BusinessModel,
  FinancialAccountModel,
  GoodsReceiptDocument,
  GoodsReceiptLine,
  GoodsReceiptModel,
  InventoryItemDocument,
  InventoryItemModel,
  PurchaseOrderDocument,
  PurchaseOrderModel,
  SupplierModel,
  SupplierPaymentDocument,
  SupplierPaymentModel,
} from '../models';
import {
  computeLineCostMinor,
  computePurchaseOrderLineAmounts,
  decimal128ToMilliUnits,
  milliUnitsToDecimal128,
  milliUnitsToDecimalString,
  parseQuantityToMilliUnits,
} from '../utils/inventory-math.util';
import {
  bpsToPercentString,
  decimal128ToMinorUnits,
  divideRoundHalfUp,
  minorUnitsToDecimal128,
  minorUnitsToDecimalString,
  parseMoneyToMinorUnits,
  parsePercentageToBps,
} from '../utils/money.util';
import {
  CreatePurchaseOrderInput,
  PurchaseOrderLineInput,
  RecordGoodsReceiptInput,
  RecordSupplierPaymentInput,
  UpdatePurchaseOrderInput,
} from '../validators/phase6-industrial.validators';
import { recordAuditEvent } from './audit-log.service';
import { applyStockMutationInSession } from './inventory.service';
import { createPostedLedgerEntryInSession } from './ledger.service';

export interface PurchaseOrderDto {
  id: string;
  businessId: string;
  poNumber: string;
  supplierId: string;
  orderDate: Date;
  expectedDeliveryDate?: Date;
  currency: CurrencyCode;
  status: string;
  lines: Array<{
    id: string;
    itemId: string;
    itemCode: string;
    itemName: string;
    unitOfMeasure: string;
    orderedQuantity: string;
    receivedQuantity: string;
    unitPrice: string;
    discountAmount: string;
    taxRatePercent: string;
    taxAmount: string;
    lineTotal: string;
  }>;
  subtotal: string;
  totalDiscount: string;
  totalTax: string;
  grandTotal: string;
  totalReceivedValue: string;
  totalPaidAmount: string;
  outstandingPayableAmount: string;
  approvedAt?: Date;
  approvedBy?: string;
  cancelledAt?: Date;
  cancelledBy?: string;
  cancellationReason?: string;
  notes?: string;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface GoodsReceiptDto {
  id: string;
  receiptNumber: string;
  purchaseOrderId: string;
  supplierId: string;
  receiptDate: Date;
  supplierInvoiceNumber?: string;
  supplierInvoiceDate?: Date;
  currency: CurrencyCode;
  lines: Array<{
    poLineId: string;
    itemId: string;
    receivedQuantity: string;
    unitCost: string;
    taxAmount: string;
    lineTotalCost: string;
    stockMovementId: string;
  }>;
  totalReceiptValue: string;
  ledgerTransactionId?: string;
  receivedBy: string;
  createdAt: Date;
}

export interface SupplierPaymentDto {
  id: string;
  supplierId: string;
  purchaseOrderId: string;
  paymentDate: Date;
  amount: string;
  currency: CurrencyCode;
  paymentMethod: string;
  referenceNumber?: string;
  ledgerTransactionId: string;
  recordedBy: string;
  createdAt: Date;
}

export function toPurchaseOrderDto(doc: PurchaseOrderDocument): PurchaseOrderDto {
  return {
    id: doc._id.toString(),
    businessId: doc.businessId.toString(),
    poNumber: doc.poNumber,
    supplierId: doc.supplierId.toString(),
    orderDate: doc.orderDate,
    expectedDeliveryDate: doc.expectedDeliveryDate,
    currency: doc.currency,
    status: doc.status,
    lines: doc.lines.map((l) => ({
      id: l._id.toString(),
      itemId: l.itemId.toString(),
      itemCode: l.itemCode,
      itemName: l.itemName,
      unitOfMeasure: l.unitOfMeasure,
      orderedQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(l.orderedQuantity)),
      receivedQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(l.receivedQuantity)),
      unitPrice: minorUnitsToDecimalString(decimal128ToMinorUnits(l.unitPrice)),
      discountAmount: minorUnitsToDecimalString(decimal128ToMinorUnits(l.discountAmount)),
      taxRatePercent: bpsToPercentString(l.taxRateBps),
      taxAmount: minorUnitsToDecimalString(decimal128ToMinorUnits(l.taxAmount)),
      lineTotal: minorUnitsToDecimalString(decimal128ToMinorUnits(l.lineTotal)),
    })),
    subtotal: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.subtotal)),
    totalDiscount: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.totalDiscount)),
    totalTax: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.totalTax)),
    grandTotal: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.grandTotal)),
    totalReceivedValue: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.totalReceivedValue)),
    totalPaidAmount: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.totalPaidAmount)),
    outstandingPayableAmount: minorUnitsToDecimalString(
      decimal128ToMinorUnits(doc.outstandingPayableAmount)
    ),
    approvedAt: doc.approvedAt,
    approvedBy: doc.approvedBy,
    cancelledAt: doc.cancelledAt,
    cancelledBy: doc.cancelledBy,
    cancellationReason: doc.cancellationReason,
    notes: doc.notes,
    createdBy: doc.createdBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export function toGoodsReceiptDto(doc: GoodsReceiptDocument): GoodsReceiptDto {
  return {
    id: doc._id.toString(),
    receiptNumber: doc.receiptNumber,
    purchaseOrderId: doc.purchaseOrderId.toString(),
    supplierId: doc.supplierId.toString(),
    receiptDate: doc.receiptDate,
    supplierInvoiceNumber: doc.supplierInvoiceNumber,
    supplierInvoiceDate: doc.supplierInvoiceDate,
    currency: doc.currency,
    lines: doc.lines.map((l) => ({
      poLineId: l.poLineId.toString(),
      itemId: l.itemId.toString(),
      receivedQuantity: milliUnitsToDecimalString(decimal128ToMilliUnits(l.receivedQuantity)),
      unitCost: minorUnitsToDecimalString(decimal128ToMinorUnits(l.unitCost)),
      taxAmount: minorUnitsToDecimalString(decimal128ToMinorUnits(l.taxAmount)),
      lineTotalCost: minorUnitsToDecimalString(decimal128ToMinorUnits(l.lineTotalCost)),
      stockMovementId: l.stockMovementId.toString(),
    })),
    totalReceiptValue: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.totalReceiptValue)),
    ledgerTransactionId: doc.ledgerTransactionId?.toString(),
    receivedBy: doc.receivedBy,
    createdAt: doc.createdAt,
  };
}

export function toSupplierPaymentDto(doc: SupplierPaymentDocument): SupplierPaymentDto {
  return {
    id: doc._id.toString(),
    supplierId: doc.supplierId.toString(),
    purchaseOrderId: doc.purchaseOrderId.toString(),
    paymentDate: doc.paymentDate,
    amount: minorUnitsToDecimalString(decimal128ToMinorUnits(doc.amount)),
    currency: doc.currency,
    paymentMethod: doc.paymentMethod,
    referenceNumber: doc.referenceNumber,
    ledgerTransactionId: doc.ledgerTransactionId.toString(),
    recordedBy: doc.recordedBy,
    createdAt: doc.createdAt,
  };
}

async function buildPurchaseOrderLines(
  businessId: string,
  currency: CurrencyCode,
  lineInputs: PurchaseOrderLineInput[]
) {
  const itemIds = Array.from(new Set(lineInputs.map((l) => l.itemId)));
  const items = await InventoryItemModel.find({
    _id: { $in: itemIds },
    businessId,
    status: 'active',
  });

  const itemMap = new Map<string, InventoryItemDocument>();
  for (const item of items) {
    itemMap.set(item._id.toString(), item);
  }

  let subtotalMinor = 0n;
  let totalDiscountMinor = 0n;
  let totalTaxMinor = 0n;
  let grandTotalMinor = 0n;

  const builtLines = lineInputs.map((line) => {
    const item = itemMap.get(line.itemId);
    if (!item) {
      throw new ValidationError(
        `Inventory item "${line.itemId}" does not exist, is inactive, or does not belong to this business`,
        'INVALID_PO_ITEM'
      );
    }
    if (item.currency !== currency) {
      throw new ValidationError(
        `Item "${item.itemCode}" currency (${item.currency}) does not match PO currency (${currency})`,
        'CURRENCY_MISMATCH'
      );
    }

    const quantityMilli = parseQuantityToMilliUnits(line.orderedQuantity);
    const unitPriceMinor = parseMoneyToMinorUnits(line.unitPrice);
    const discountMinor = parseMoneyToMinorUnits(line.discountAmount, { allowZero: true });
    const taxRateBps = parsePercentageToBps(line.taxRatePercent);

    const calc = computePurchaseOrderLineAmounts({
      quantityMilli,
      unitPriceMinor,
      discountMinor,
      taxRateBps,
    });

    subtotalMinor += calc.grossMinor;
    totalDiscountMinor += calc.discountMinor;
    totalTaxMinor += calc.taxMinor;
    grandTotalMinor += calc.lineTotalMinor;

    return {
      itemId: item._id,
      itemCode: item.itemCode,
      itemName: item.name,
      unitOfMeasure: item.unitOfMeasure,
      orderedQuantity: milliUnitsToDecimal128(quantityMilli),
      receivedQuantity: milliUnitsToDecimal128(0n),
      unitPrice: minorUnitsToDecimal128(unitPriceMinor),
      discountAmount: minorUnitsToDecimal128(calc.discountMinor),
      taxRateBps,
      taxAmount: minorUnitsToDecimal128(calc.taxMinor),
      lineTotal: minorUnitsToDecimal128(calc.lineTotalMinor),
    };
  });

  return {
    builtLines,
    subtotalMinor,
    totalDiscountMinor,
    totalTaxMinor,
    grandTotalMinor,
  };
}

export async function createPurchaseOrder(
  businessId: string,
  input: CreatePurchaseOrderInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<PurchaseOrderDto> {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select(
    '_id ownerId'
  );
  if (!business) {
    throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');
  }

  const existingPo = await PurchaseOrderModel.findOne({
    businessId,
    poNumber: input.poNumber,
  }).select('_id');
  if (existingPo) {
    throw new ConflictError(
      `Purchase order "${input.poNumber}" already exists for this business`,
      'DUPLICATE_PO_NUMBER'
    );
  }

  const supplier = await SupplierModel.findOne({
    _id: input.supplierId,
    businessId,
    status: 'active',
  }).select('_id');
  if (!supplier) {
    throw new ValidationError(
      'Supplier does not exist, is not active, or does not belong to this business',
      'INVALID_SUPPLIER'
    );
  }

  const { builtLines, subtotalMinor, totalDiscountMinor, totalTaxMinor, grandTotalMinor } =
    await buildPurchaseOrderLines(businessId, input.currency, input.lines);

  const created = await PurchaseOrderModel.create({
    businessId: business._id,
    ownerId: business.ownerId,
    poNumber: input.poNumber,
    supplierId: supplier._id,
    orderDate: input.orderDate,
    expectedDeliveryDate: input.expectedDeliveryDate,
    currency: input.currency,
    status: 'draft',
    lines: builtLines,
    subtotal: minorUnitsToDecimal128(subtotalMinor),
    totalDiscount: minorUnitsToDecimal128(totalDiscountMinor),
    totalTax: minorUnitsToDecimal128(totalTaxMinor),
    grandTotal: minorUnitsToDecimal128(grandTotalMinor),
    notes: input.notes,
    createdBy: actor.userId,
  });

  await recordAuditEvent({
    businessId: business._id,
    ownerId: business.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'PURCHASE_ORDER_CREATED',
    entityType: 'purchase_order',
    entityId: created._id.toString(),
    newState: {
      poNumber: created.poNumber,
      status: created.status,
      grandTotal: minorUnitsToDecimalString(grandTotalMinor),
    },
    requestId,
  });

  return toPurchaseOrderDto(created);
}

export async function listPurchaseOrders(
  businessId: string,
  query: {
    page: number;
    limit: number;
    supplierId?: string;
    status?: string;
    currency?: CurrencyCode;
    fromDate?: Date;
    toDate?: Date;
  }
): Promise<{ items: PurchaseOrderDto[]; total: number }> {
  const filter: Record<string, unknown> = { businessId };
  if (query.supplierId) filter.supplierId = new Types.ObjectId(query.supplierId);
  if (query.status) filter.status = query.status;
  if (query.currency) filter.currency = query.currency;
  if (query.fromDate || query.toDate) {
    filter.orderDate = {
      ...(query.fromDate ? { $gte: query.fromDate } : {}),
      ...(query.toDate ? { $lte: query.toDate } : {}),
    };
  }

  const skip = (query.page - 1) * query.limit;
  const [items, total] = await Promise.all([
    PurchaseOrderModel.find(filter)
      .sort({ orderDate: -1, createdAt: -1 })
      .skip(skip)
      .limit(query.limit),
    PurchaseOrderModel.countDocuments(filter),
  ]);

  return { items: items.map(toPurchaseOrderDto), total };
}

export async function getPurchaseOrderDetail(
  businessId: string,
  poId: string
): Promise<{
  purchaseOrder: PurchaseOrderDto;
  receipts: GoodsReceiptDto[];
  payments: SupplierPaymentDto[];
}> {
  const po = await PurchaseOrderModel.findOne({ _id: poId, businessId });
  if (!po) {
    throw new NotFoundError('Purchase order not found', 'PURCHASE_ORDER_NOT_FOUND');
  }

  const [receipts, payments] = await Promise.all([
    GoodsReceiptModel.find({ businessId, purchaseOrderId: po._id }).sort({ receiptDate: 1 }),
    SupplierPaymentModel.find({ businessId, purchaseOrderId: po._id }).sort({ paymentDate: 1 }),
  ]);

  return {
    purchaseOrder: toPurchaseOrderDto(po),
    receipts: receipts.map(toGoodsReceiptDto),
    payments: payments.map(toSupplierPaymentDto),
  };
}

export async function updateDraftPurchaseOrder(
  businessId: string,
  poId: string,
  input: UpdatePurchaseOrderInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<PurchaseOrderDto> {
  const po = await PurchaseOrderModel.findOne({ _id: poId, businessId });
  if (!po) {
    throw new NotFoundError('Purchase order not found', 'PURCHASE_ORDER_NOT_FOUND');
  }

  if (po.status !== 'draft') {
    throw new ConflictError(
      `Only draft purchase orders can be edited (current status: "${po.status}")`,
      'PO_NOT_EDITABLE'
    );
  }

  if (input.expectedDeliveryDate !== undefined) po.expectedDeliveryDate = input.expectedDeliveryDate;
  if (input.notes !== undefined) po.notes = input.notes;

  if (input.lines) {
    const { builtLines, subtotalMinor, totalDiscountMinor, totalTaxMinor, grandTotalMinor } =
      await buildPurchaseOrderLines(businessId, po.currency, input.lines);
    po.set('lines', builtLines);
    po.subtotal = minorUnitsToDecimal128(subtotalMinor);
    po.totalDiscount = minorUnitsToDecimal128(totalDiscountMinor);
    po.totalTax = minorUnitsToDecimal128(totalTaxMinor);
    po.grandTotal = minorUnitsToDecimal128(grandTotalMinor);
  }

  await po.save();

  await recordAuditEvent({
    businessId: po.businessId,
    ownerId: po.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'PURCHASE_ORDER_UPDATED',
    entityType: 'purchase_order',
    entityId: po._id.toString(),
    newState: {
      poNumber: po.poNumber,
      grandTotal: minorUnitsToDecimalString(decimal128ToMinorUnits(po.grandTotal)),
    },
    requestId,
  });

  return toPurchaseOrderDto(po);
}

export async function approvePurchaseOrder(
  businessId: string,
  poId: string,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<PurchaseOrderDto> {
  const po = await PurchaseOrderModel.findOne({ _id: poId, businessId });
  if (!po) {
    throw new NotFoundError('Purchase order not found', 'PURCHASE_ORDER_NOT_FOUND');
  }

  if (po.status !== 'draft') {
    throw new ConflictError(
      `Purchase order in "${po.status}" status cannot be approved`,
      'INVALID_PO_STATUS'
    );
  }

  po.status = 'approved';
  po.approvedAt = new Date();
  po.approvedBy = actor.userId;
  await po.save();

  await recordAuditEvent({
    businessId: po.businessId,
    ownerId: po.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'PURCHASE_ORDER_APPROVED',
    entityType: 'purchase_order',
    entityId: po._id.toString(),
    previousState: { status: 'draft' },
    newState: { status: 'approved', poNumber: po.poNumber },
    requestId,
  });

  return toPurchaseOrderDto(po);
}

export async function cancelPurchaseOrder(
  businessId: string,
  poId: string,
  reason: string,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<PurchaseOrderDto> {
  const po = await PurchaseOrderModel.findOne({ _id: poId, businessId });
  if (!po) {
    throw new NotFoundError('Purchase order not found', 'PURCHASE_ORDER_NOT_FOUND');
  }

  if (po.status === 'cancelled') {
    throw new ConflictError('Purchase order is already cancelled', 'INVALID_PO_STATUS');
  }

  if (
    po.status === 'partially_received' ||
    po.status === 'received' ||
    decimal128ToMinorUnits(po.totalReceivedValue) > 0n
  ) {
    throw new ConflictError(
      'Cannot cancel a purchase order that has already received goods',
      'PO_CANNOT_CANCEL_RECEIVED'
    );
  }

  const previousStatus = po.status;
  po.status = 'cancelled';
  po.cancelledAt = new Date();
  po.cancelledBy = actor.userId;
  po.cancellationReason = reason;
  await po.save();

  await recordAuditEvent({
    businessId: po.businessId,
    ownerId: po.ownerId,
    actorUserId: actor.userId,
    actorRole: actor.role,
    action: 'PURCHASE_ORDER_CANCELLED',
    entityType: 'purchase_order',
    entityId: po._id.toString(),
    previousState: { status: previousStatus },
    newState: { status: 'cancelled' },
    notes: reason,
    requestId,
  });

  return toPurchaseOrderDto(po);
}

export async function recordGoodsReceipt(
  businessId: string,
  poId: string,
  input: RecordGoodsReceiptInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<{ purchaseOrder: PurchaseOrderDto; receipt: GoodsReceiptDto }> {
  return runInTransaction(async (session) => {
    const po = await PurchaseOrderModel.findOne({ _id: poId, businessId }).session(
      session ?? null
    );
    if (!po) {
      throw new NotFoundError('Purchase order not found', 'PURCHASE_ORDER_NOT_FOUND');
    }

    if (input.idempotencyKey) {
      const dupKey = await GoodsReceiptModel.findOne({
        businessId,
        idempotencyKey: input.idempotencyKey,
      })
        .select('_id')
        .session(session ?? null);
      if (dupKey) {
        throw new ConflictError(
          `Goods receipt with idempotencyKey "${input.idempotencyKey}" already exists`,
          'DUPLICATE_GOODS_RECEIPT'
        );
      }
    }

    if (po.status !== 'approved' && po.status !== 'partially_received') {
      throw new ConflictError(
        `Goods cannot be received for a purchase order in "${po.status}" status`,
        'INVALID_PO_STATUS'
      );
    }

    if (input.supplierInvoiceNumber) {
      const dupInv = await GoodsReceiptModel.findOne({
        businessId,
        supplierId: po.supplierId,
        supplierInvoiceNumber: input.supplierInvoiceNumber,
      })
        .select('_id')
        .session(session ?? null);
      if (dupInv) {
        throw new ConflictError(
          `Supplier invoice "${input.supplierInvoiceNumber}" has already been recorded for this supplier`,
          'DUPLICATE_SUPPLIER_INVOICE'
        );
      }
    }

    const lineCalculations: Array<{
      poLineIndex: number;
      poLineId: Types.ObjectId;
      itemId: Types.ObjectId;
      receivedQtyMilli: bigint;
      effectiveUnitCostMinor: bigint;
      taxPortionMinor: bigint;
      lineReceiptCostMinor: bigint;
    }> = [];

    let totalReceiptValueMinor = 0n;

    for (const reqLine of input.lines) {
      const poLineIndex = po.lines.findIndex((l) => l._id.toString() === reqLine.poLineId);
      if (poLineIndex === -1) {
        throw new ValidationError(
          `PO line "${reqLine.poLineId}" does not exist on purchase order "${po.poNumber}"`,
          'INVALID_PO_LINE'
        );
      }

      const poLine = po.lines[poLineIndex];
      const orderedMilli = decimal128ToMilliUnits(poLine.orderedQuantity);
      const alreadyReceivedMilli = decimal128ToMilliUnits(poLine.receivedQuantity);
      const remainingMilli = orderedMilli - alreadyReceivedMilli;
      const incomingMilli = parseQuantityToMilliUnits(reqLine.receivedQuantity);

      if (incomingMilli > remainingMilli) {
        throw new ValidationError(
          `Over-receiving not allowed for "${poLine.itemCode}": remaining ${milliUnitsToDecimalString(remainingMilli)}, requested ${reqLine.receivedQuantity}`,
          'OVER_RECEIPT_NOT_ALLOWED'
        );
      }

      const unitPriceMinor = decimal128ToMinorUnits(poLine.unitPrice);
      const totalDiscountMinor = decimal128ToMinorUnits(poLine.discountAmount);
      const proportionalDiscountMinor = divideRoundHalfUp(
        totalDiscountMinor * incomingMilli,
        orderedMilli
      );
      const grossMinor = computeLineCostMinor(incomingMilli, unitPriceMinor);
      const taxableMinor = grossMinor - proportionalDiscountMinor;
      const taxPortionMinor = divideRoundHalfUp(
        taxableMinor * BigInt(poLine.taxRateBps),
        10000n
      );
      const lineReceiptCostMinor = taxableMinor + taxPortionMinor;
      const effectiveUnitCostMinor = divideRoundHalfUp(lineReceiptCostMinor * 1000n, incomingMilli);

      totalReceiptValueMinor += lineReceiptCostMinor;

      lineCalculations.push({
        poLineIndex,
        poLineId: poLine._id,
        itemId: poLine.itemId,
        receivedQtyMilli: incomingMilli,
        effectiveUnitCostMinor,
        taxPortionMinor,
        lineReceiptCostMinor,
      });
    }

    let ledgerTxId: Types.ObjectId | undefined;
    if (input.inventoryAccountId && input.payableAccountId && totalReceiptValueMinor > 0n) {
      const accounts = await FinancialAccountModel.find({
        _id: { $in: [input.inventoryAccountId, input.payableAccountId] },
        businessId,
        isActive: true,
      }).session(session ?? null);

      const invAcc = accounts.find((a) => a._id.toString() === input.inventoryAccountId);
      const payAcc = accounts.find((a) => a._id.toString() === input.payableAccountId);

      if (!invAcc || !payAcc) {
        throw new BadRequestError(
          'inventoryAccountId or payableAccountId is missing, inactive, or does not belong to this business',
          'INVALID_LEDGER_ACCOUNT'
        );
      }
      if (invAcc.accountType !== 'asset') {
        throw new ValidationError(
          'inventoryAccountId must reference an asset account',
          'INVALID_INVENTORY_ACCOUNT'
        );
      }
      if (payAcc.accountType !== 'liability' && payAcc.accountType !== 'asset') {
        throw new ValidationError(
          'payableAccountId must reference a liability or asset account',
          'INVALID_PAYABLE_ACCOUNT'
        );
      }

      const amountStr = minorUnitsToDecimalString(totalReceiptValueMinor);
      const { transaction } = await createPostedLedgerEntryInSession({
        businessId,
        ownerId: po.ownerId,
        entryType: 'inventory_receipt',
        transactionDate: input.receiptDate,
        description: `Goods receipt for PO ${po.poNumber}`,
        category: 'inventory_receipt',
        currency: po.currency,
        referenceNumber: input.supplierInvoiceNumber,
        idempotencyKey: input.idempotencyKey ? `grn-ledger-${input.idempotencyKey}` : undefined,
        lines: [
          { accountId: invAcc._id.toString(), side: 'debit', amount: amountStr },
          { accountId: payAcc._id.toString(), side: 'credit', amount: amountStr },
        ],
        actor,
        requestId,
        session,
      });

      ledgerTxId = transaction._id;
    }

    const receiptNumber = `GRN-${Date.now().toString(36).toUpperCase()}-${crypto
      .randomUUID()
      .slice(0, 6)
      .toUpperCase()}`;

    const receiptLines: GoodsReceiptLine[] = [];

    for (const calc of lineCalculations) {
      const { movement } = await applyStockMutationInSession({
        businessId,
        itemId: calc.itemId.toString(),
        movementType: 'purchase_receipt',
        movementDate: input.receiptDate,
        quantityMilli: calc.receivedQtyMilli,
        incomingUnitCostMinor: calc.effectiveUnitCostMinor,
        incomingTotalCostMinor: calc.lineReceiptCostMinor,
        reason: `Goods receipt ${receiptNumber} for PO ${po.poNumber}`,
        referenceType: 'purchase_order',
        referenceId: po._id.toString(),
        referenceNumber: receiptNumber,
        idempotencyKey: input.idempotencyKey
          ? `${input.idempotencyKey}-line-${calc.poLineId.toString()}`
          : undefined,
        existingLedgerTransactionId: ledgerTxId,
        actor,
        requestId,
        session,
      });

      receiptLines.push({
        poLineId: calc.poLineId,
        itemId: calc.itemId,
        receivedQuantity: milliUnitsToDecimal128(calc.receivedQtyMilli),
        unitCost: minorUnitsToDecimal128(calc.effectiveUnitCostMinor),
        taxAmount: minorUnitsToDecimal128(calc.taxPortionMinor),
        lineTotalCost: minorUnitsToDecimal128(calc.lineReceiptCostMinor),
        stockMovementId: movement._id,
      });

      const poLine = po.lines[calc.poLineIndex];
      const updatedReceivedMilli =
        decimal128ToMilliUnits(poLine.receivedQuantity) + calc.receivedQtyMilli;
      poLine.receivedQuantity = milliUnitsToDecimal128(updatedReceivedMilli);
    }

    const [receipt] = await GoodsReceiptModel.create(
      [
        {
          businessId: po.businessId,
          ownerId: po.ownerId,
          receiptNumber,
          purchaseOrderId: po._id,
          supplierId: po.supplierId,
          receiptDate: input.receiptDate,
          supplierInvoiceNumber: input.supplierInvoiceNumber,
          supplierInvoiceDate: input.supplierInvoiceDate,
          idempotencyKey: input.idempotencyKey,
          currency: po.currency,
          lines: receiptLines,
          totalReceiptValue: minorUnitsToDecimal128(totalReceiptValueMinor),
          inventoryAccountId: input.inventoryAccountId,
          payableAccountId: input.payableAccountId,
          ledgerTransactionId: ledgerTxId,
          notes: input.notes,
          receivedBy: actor.userId,
        },
      ],
      session ? { session } : undefined
    );

    const prevReceivedMinor = decimal128ToMinorUnits(po.totalReceivedValue);
    const prevOutstandingMinor = decimal128ToMinorUnits(po.outstandingPayableAmount);
    const allLinesFullyReceived = po.lines.every(
      (l) => decimal128ToMilliUnits(l.receivedQuantity) >= decimal128ToMilliUnits(l.orderedQuantity)
    );

    po.totalReceivedValue = minorUnitsToDecimal128(prevReceivedMinor + totalReceiptValueMinor);
    po.outstandingPayableAmount = minorUnitsToDecimal128(
      prevOutstandingMinor + totalReceiptValueMinor
    );
    po.status = allLinesFullyReceived ? 'received' : 'partially_received';

    await po.save(session ? { session } : undefined);

    await recordAuditEvent({
      businessId: po.businessId,
      ownerId: po.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'GOODS_RECEIPT_RECORDED',
      entityType: 'goods_receipt',
      entityId: receipt._id.toString(),
      newState: {
        receiptNumber: receipt.receiptNumber,
        poNumber: po.poNumber,
        poStatus: po.status,
        totalReceiptValue: minorUnitsToDecimalString(totalReceiptValueMinor),
        ledgerTransactionId: ledgerTxId?.toString(),
      },
      requestId,
      session,
    });

    return {
      purchaseOrder: toPurchaseOrderDto(po),
      receipt: toGoodsReceiptDto(receipt),
    };
  });
}

export async function recordSupplierPayment(
  businessId: string,
  poId: string,
  input: RecordSupplierPaymentInput,
  actor: AuthenticatedUser,
  requestId?: string
): Promise<{ purchaseOrder: PurchaseOrderDto; payment: SupplierPaymentDto }> {
  return runInTransaction(async (session) => {
    const po = await PurchaseOrderModel.findOne({ _id: poId, businessId }).session(
      session ?? null
    );
    if (!po) {
      throw new NotFoundError('Purchase order not found', 'PURCHASE_ORDER_NOT_FOUND');
    }

    if (input.idempotencyKey) {
      const dupKey = await SupplierPaymentModel.findOne({
        businessId,
        idempotencyKey: input.idempotencyKey,
      })
        .select('_id')
        .session(session ?? null);
      if (dupKey) {
        throw new ConflictError(
          `Supplier payment with idempotencyKey "${input.idempotencyKey}" already recorded`,
          'DUPLICATE_IDEMPOTENCY_KEY'
        );
      }
    }

    if (input.referenceNumber) {
      const dupRef = await SupplierPaymentModel.findOne({
        businessId,
        referenceNumber: input.referenceNumber,
      })
        .select('_id')
        .session(session ?? null);
      if (dupRef) {
        throw new ConflictError(
          `Supplier payment with referenceNumber "${input.referenceNumber}" already recorded`,
          'DUPLICATE_PAYMENT_REFERENCE'
        );
      }
    }

    const paymentMinor = parseMoneyToMinorUnits(input.amount);
    const outstandingMinor = decimal128ToMinorUnits(po.outstandingPayableAmount);

    if (paymentMinor > outstandingMinor) {
      throw new ValidationError(
        `Payment amount (${input.amount}) exceeds outstanding payable (${minorUnitsToDecimalString(outstandingMinor)})`,
        'OVERPAYMENT_NOT_ALLOWED'
      );
    }

    const accounts = await FinancialAccountModel.find({
      _id: { $in: [input.payableAccountId, input.paymentAccountId] },
      businessId,
      isActive: true,
    }).session(session ?? null);

    const payableAcc = accounts.find((a) => a._id.toString() === input.payableAccountId);
    const paymentAcc = accounts.find((a) => a._id.toString() === input.paymentAccountId);

    if (!payableAcc || !paymentAcc) {
      throw new BadRequestError(
        'payableAccountId or paymentAccountId is missing, inactive, or does not belong to this business',
        'INVALID_LEDGER_ACCOUNT'
      );
    }
    if (payableAcc.accountType !== 'liability') {
      throw new ValidationError(
        'payableAccountId must reference a liability account',
        'INVALID_PAYABLE_ACCOUNT'
      );
    }
    if (paymentAcc.accountType !== 'asset') {
      throw new ValidationError(
        'paymentAccountId must reference an asset account (cash/bank)',
        'INVALID_PAYMENT_ACCOUNT'
      );
    }

    const { transaction } = await createPostedLedgerEntryInSession({
      businessId,
      ownerId: po.ownerId,
      entryType: 'supplier_payment',
      transactionDate: input.paymentDate,
      description: `Supplier payment for PO ${po.poNumber}`,
      category: 'supplier_payment',
      currency: po.currency,
      paymentMethod: input.paymentMethod,
      referenceNumber: input.referenceNumber,
      idempotencyKey: input.idempotencyKey ? `sup-pay-${input.idempotencyKey}` : undefined,
      lines: [
        { accountId: payableAcc._id.toString(), side: 'debit', amount: input.amount },
        { accountId: paymentAcc._id.toString(), side: 'credit', amount: input.amount },
      ],
      actor,
      requestId,
      session,
    });

    const [payment] = await SupplierPaymentModel.create(
      [
        {
          businessId: po.businessId,
          ownerId: po.ownerId,
          supplierId: po.supplierId,
          purchaseOrderId: po._id,
          paymentDate: input.paymentDate,
          amount: minorUnitsToDecimal128(paymentMinor),
          currency: po.currency,
          paymentMethod: input.paymentMethod,
          referenceNumber: input.referenceNumber,
          idempotencyKey: input.idempotencyKey,
          payableAccountId: payableAcc._id,
          paymentAccountId: paymentAcc._id,
          ledgerTransactionId: transaction._id,
          notes: input.notes,
          recordedBy: actor.userId,
        },
      ],
      session ? { session } : undefined
    );

    const prevPaidMinor = decimal128ToMinorUnits(po.totalPaidAmount);
    po.totalPaidAmount = minorUnitsToDecimal128(prevPaidMinor + paymentMinor);
    po.outstandingPayableAmount = minorUnitsToDecimal128(outstandingMinor - paymentMinor);

    await po.save(session ? { session } : undefined);

    await recordAuditEvent({
      businessId: po.businessId,
      ownerId: po.ownerId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'SUPPLIER_PAYMENT_RECORDED',
      entityType: 'supplier_payment',
      entityId: payment._id.toString(),
      newState: {
        poNumber: po.poNumber,
        amount: input.amount,
        outstandingPayableAmount: minorUnitsToDecimalString(outstandingMinor - paymentMinor),
        ledgerTransactionId: transaction._id.toString(),
      },
      requestId,
      session,
    });

    return {
      purchaseOrder: toPurchaseOrderDto(po),
      payment: toSupplierPaymentDto(payment),
    };
  });
}
