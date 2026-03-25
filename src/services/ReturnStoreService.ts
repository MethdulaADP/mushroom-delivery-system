import DeliveryService from './DeliveryService';
import type { Delivery } from '../types';

export type ProductReturnSummary = {
	productId: string;
	productName: string;
	unit: string;
	totalReturned: number;
	buyingPrice: number; // weighted average for display
	returnValue: number; // farmer-side value (buying price)
};

export type DailyReturnSummary = {
	date: Date;
	totalItems: number;
	totalValue: number;
	products: ProductReturnSummary[];
};

class ReturnStoreService {
	async getDailyReturnSummary(userId: string, date: Date): Promise<DailyReturnSummary> {
		const start = new Date(date);
		start.setHours(0, 0, 0, 0);
		const end = new Date(start);
		end.setDate(end.getDate() + 1);

		const deliveries = (await DeliveryService.getByDateRange(userId, start, end, { source: 'server' })) as Delivery[];

		const byProductId = new Map<
			string,
			{ productId: string; productName: string; unit: string; totalReturned: number; returnValue: number }
		>();

		for (const d of deliveries || []) {
			for (const item of (d as any)?.items || []) {
				const productId = String(item?.productId || '');
				if (!productId) continue;
				const productName = String(item?.productName || '');
				const unit = String(item?.unit || 'unit');

				const sources = Array.isArray(item?.sources) ? item.sources : [];
				if (sources.length === 0) continue;

				let returnedQty = 0;
				let returnedValue = 0;
				for (const s of sources) {
					const qty = Number(s?.returnedQty || 0) || 0;
					if (qty <= 0) continue;
					const buyingPrice = Number(s?.buyingPrice ?? 0) || 0;
					returnedQty += qty;
					returnedValue += qty * buyingPrice;
				}

				if (returnedQty <= 0) continue;

				const existing = byProductId.get(productId) || {
					productId,
					productName,
					unit,
					totalReturned: 0,
					returnValue: 0,
				};

				existing.totalReturned += returnedQty;
				existing.returnValue += returnedValue;

				// Prefer a stable name/unit if missing
				if (!existing.productName && productName) existing.productName = productName;
				if (!existing.unit && unit) existing.unit = unit;

				byProductId.set(productId, existing);
			}
		}

		const products: ProductReturnSummary[] = Array.from(byProductId.values())
			.map(p => ({
				...p,
				buyingPrice: p.totalReturned > 0 ? p.returnValue / p.totalReturned : 0,
			}))
			.sort((a, b) => b.returnValue - a.returnValue || a.productName.localeCompare(b.productName));

		const totalItems = products.reduce((sum, p) => sum + p.totalReturned, 0);
		const totalValue = products.reduce((sum, p) => sum + p.returnValue, 0);

		return {
			date: start,
			totalItems,
			totalValue,
			products,
		};
	}
}

export default new ReturnStoreService();
