import { NotFoundError } from '../../../core/errors';
import { CurrencyCode } from '../../../core/types';
import {
  BusinessModel,
  InventoryItemModel,
  PurchaseOrderModel,
  SupplierModel,
} from '../models';
import {
  decimal128ToMilliUnits,
  milliUnitsToDecimalString,
} from '../utils/inventory-math.util';
import { decimal128ToMinorUnits, minorUnitsToDecimalString } from '../utils/money.util';
import { toInventoryItemDto } from './inventory.service';

export async function getStockSummaryReport(
  businessId: string,
  options: { currency: CurrencyCode }
) {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');

  const items = await InventoryItemModel.find({
    businessId,
    currency: options.currency,
  }).sort({ itemCode: 1 });

  let activeItemCount = 0;
  let lowStockCount = 0;
  let totalAvailableQtyMilli = 0n;
  let totalReservedQtyMilli = 0n;
  let totalDamagedQtyMilli = 0n;
  let totalValuationMinor = 0n;

  const byItemType = new Map<string, { itemCount: number; totalValueMinor: bigint }>();

  for (const item of items) {
    if (item.status === 'active') activeItemCount += 1;
    const avail = decimal128ToMilliUnits(item.availableQuantity);
    const min = decimal128ToMilliUnits(item.minimumStockQuantity);
    if (item.status === 'active' && avail <= min) lowStockCount += 1;

    totalAvailableQtyMilli += avail;
    totalReservedQtyMilli += decimal128ToMilliUnits(item.reservedQuantity);
    totalDamagedQtyMilli += decimal128ToMilliUnits(item.damagedQuantity);

    const val = decimal128ToMinorUnits(item.totalInventoryValue);
    totalValuationMinor += val;

    const bucket = byItemType.get(item.itemType) ?? { itemCount: 0, totalValueMinor: 0n };
    bucket.itemCount += 1;
    bucket.totalValueMinor += val;
    byItemType.set(item.itemType, bucket);
  }

  return {
    businessId,
    currency: options.currency,
    generatedAt: new Date().toISOString(),
    totalItems: items.length,
    activeItemCount,
    lowStockCount,
    totals: {
      availableQuantity: milliUnitsToDecimalString(totalAvailableQtyMilli),
      reservedQuantity: milliUnitsToDecimalString(totalReservedQtyMilli),
      damagedQuantity: milliUnitsToDecimalString(totalDamagedQtyMilli),
      totalInventoryValue: minorUnitsToDecimalString(totalValuationMinor),
    },
    byItemType: Array.from(byItemType.entries()).map(([itemType, val]) => ({
      itemType,
      itemCount: val.itemCount,
      totalInventoryValue: minorUnitsToDecimalString(val.totalValueMinor),
    })),
  };
}

export async function getLowStockAlertsReport(businessId: string) {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');

  const lowStockItems = await InventoryItemModel.find({
    businessId,
    status: 'active',
    $expr: { $lte: ['$availableQuantity', '$minimumStockQuantity'] },
  }).sort({ itemCode: 1 });

  return {
    businessId,
    generatedAt: new Date().toISOString(),
    alertCount: lowStockItems.length,
    items: lowStockItems.map((item) => {
      const avail = decimal128ToMilliUnits(item.availableQuantity);
      const min = decimal128ToMilliUnits(item.minimumStockQuantity);
      const deficit = min > avail ? min - avail : 0n;
      return {
        ...toInventoryItemDto(item),
        deficitQuantity: milliUnitsToDecimalString(deficit),
      };
    }),
  };
}

export async function getInventoryValuationReport(
  businessId: string,
  options: { currency: CurrencyCode }
) {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');

  const items = await InventoryItemModel.find({
    businessId,
    currency: options.currency,
  }).sort({ itemCode: 1 });

  let totalValuationMinor = 0n;
  const rows = items.map((item) => {
    const avail = decimal128ToMilliUnits(item.availableQuantity);
    const reserved = decimal128ToMilliUnits(item.reservedQuantity);
    const val = decimal128ToMinorUnits(item.totalInventoryValue);
    totalValuationMinor += val;

    return {
      itemId: item._id.toString(),
      itemCode: item.itemCode,
      name: item.name,
      itemType: item.itemType,
      unitOfMeasure: item.unitOfMeasure,
      valuationMethod: item.valuationMethod,
      valuedQuantity: milliUnitsToDecimalString(avail + reserved),
      weightedAverageUnitCost: minorUnitsToDecimalString(
        decimal128ToMinorUnits(item.weightedAverageUnitCost)
      ),
      totalInventoryValue: minorUnitsToDecimalString(val),
    };
  });

  return {
    businessId,
    currency: options.currency,
    valuationMethod: 'weighted_average',
    generatedAt: new Date().toISOString(),
    note: 'Inventory valuation represents asset carrying value under Weighted Average Cost and is strictly separate from cash flow and profit.',
    totalInventoryValue: minorUnitsToDecimalString(totalValuationMinor),
    items: rows,
  };
}

export async function getSupplierPurchaseSummaryReport(
  businessId: string,
  options: { currency: CurrencyCode; fromDate?: Date; toDate?: Date }
) {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');

  const poFilter: Record<string, unknown> = {
    businessId,
    currency: options.currency,
    status: { $ne: 'cancelled' },
  };
  if (options.fromDate || options.toDate) {
    poFilter.orderDate = {
      ...(options.fromDate ? { $gte: options.fromDate } : {}),
      ...(options.toDate ? { $lte: options.toDate } : {}),
    };
  }

  const [suppliers, pos] = await Promise.all([
    SupplierModel.find({ businessId }).sort({ name: 1 }),
    PurchaseOrderModel.find(poFilter),
  ]);

  const statsBySupplier = new Map<
    string,
    { poCount: number; ordered: bigint; received: bigint; paid: bigint; outstanding: bigint }
  >();

  let grandOrdered = 0n;
  let grandReceived = 0n;
  let grandPaid = 0n;
  let grandOutstanding = 0n;

  for (const po of pos) {
    const supId = po.supplierId.toString();
    const s = statsBySupplier.get(supId) ?? {
      poCount: 0,
      ordered: 0n,
      received: 0n,
      paid: 0n,
      outstanding: 0n,
    };
    const ord = decimal128ToMinorUnits(po.grandTotal);
    const rec = decimal128ToMinorUnits(po.totalReceivedValue);
    const paid = decimal128ToMinorUnits(po.totalPaidAmount);
    const out = decimal128ToMinorUnits(po.outstandingPayableAmount);

    s.poCount += 1;
    s.ordered += ord;
    s.received += rec;
    s.paid += paid;
    s.outstanding += out;
    statsBySupplier.set(supId, s);

    grandOrdered += ord;
    grandReceived += rec;
    grandPaid += paid;
    grandOutstanding += out;
  }

  return {
    businessId,
    currency: options.currency,
    generatedAt: new Date().toISOString(),
    totals: {
      totalOrderedValue: minorUnitsToDecimalString(grandOrdered),
      totalReceivedValue: minorUnitsToDecimalString(grandReceived),
      totalPaidAmount: minorUnitsToDecimalString(grandPaid),
      totalOutstandingPayable: minorUnitsToDecimalString(grandOutstanding),
    },
    suppliers: suppliers.map((sup) => {
      const s = statsBySupplier.get(sup._id.toString()) ?? {
        poCount: 0,
        ordered: 0n,
        received: 0n,
        paid: 0n,
        outstanding: 0n,
      };
      return {
        supplierId: sup._id.toString(),
        supplierCode: sup.supplierCode,
        name: sup.name,
        status: sup.status,
        poCount: s.poCount,
        totalOrderedValue: minorUnitsToDecimalString(s.ordered),
        totalReceivedValue: minorUnitsToDecimalString(s.received),
        totalPaidAmount: minorUnitsToDecimalString(s.paid),
        outstandingPayableAmount: minorUnitsToDecimalString(s.outstanding),
      };
    }),
  };
}

export async function getPurchaseOrderStatusReport(
  businessId: string,
  options: { currency: CurrencyCode; fromDate?: Date; toDate?: Date }
) {
  const business = await BusinessModel.findOne({ _id: businessId, isActive: true }).select('_id');
  if (!business) throw new NotFoundError('Business not found', 'BUSINESS_NOT_FOUND');

  const filter: Record<string, unknown> = {
    businessId,
    currency: options.currency,
  };
  if (options.fromDate || options.toDate) {
    filter.orderDate = {
      ...(options.fromDate ? { $gte: options.fromDate } : {}),
      ...(options.toDate ? { $lte: options.toDate } : {}),
    };
  }

  const pos = await PurchaseOrderModel.find(filter);

  const byStatus = new Map<
    string,
    { count: number; grandTotal: bigint; receivedValue: bigint; outstandingPayable: bigint }
  >();

  for (const po of pos) {
    const b = byStatus.get(po.status) ?? {
      count: 0,
      grandTotal: 0n,
      receivedValue: 0n,
      outstandingPayable: 0n,
    };
    b.count += 1;
    b.grandTotal += decimal128ToMinorUnits(po.grandTotal);
    b.receivedValue += decimal128ToMinorUnits(po.totalReceivedValue);
    b.outstandingPayable += decimal128ToMinorUnits(po.outstandingPayableAmount);
    byStatus.set(po.status, b);
  }

  return {
    businessId,
    currency: options.currency,
    generatedAt: new Date().toISOString(),
    totalOrders: pos.length,
    byStatus: Array.from(byStatus.entries()).map(([status, val]) => ({
      status,
      count: val.count,
      grandTotal: minorUnitsToDecimalString(val.grandTotal),
      totalReceivedValue: minorUnitsToDecimalString(val.receivedValue),
      outstandingPayableAmount: minorUnitsToDecimalString(val.outstandingPayable),
    })),
  };
}
