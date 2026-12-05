/**
 * WealthOS - Default Category Seeder & Service
 * Seeds and manages standard Indian personal finance categories with hierarchy.
 */

import { CategoryType } from '@/types/enums';
import { Category } from '@/models';
import { Logger } from '@/lib/utils/logger';

interface CategorySeedDef {
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  subcategories?: string[];
}

const DEFAULT_CATEGORIES: CategorySeedDef[] = [
  // Expense Categories
  {
    name: 'Food & Dining',
    type: CategoryType.EXPENSE,
    icon: 'utensils',
    color: '#F97316',
    subcategories: ['Restaurants', 'Coffee & Cafes', 'Food Delivery'],
  },
  {
    name: 'Groceries',
    type: CategoryType.EXPENSE,
    icon: 'shopping-cart',
    color: '#10B981',
    subcategories: ['Supermarket', 'Fruits & Vegetables', 'Dairy & Bakery'],
  },
  {
    name: 'Housing & Rent',
    type: CategoryType.EXPENSE,
    icon: 'home',
    color: '#6366F1',
    subcategories: ['Rent', 'Society Maintenance', 'Repairs & Renovations'],
  },
  {
    name: 'Utilities',
    type: CategoryType.EXPENSE,
    icon: 'zap',
    color: '#EAB308',
    subcategories: ['Electricity Bill', 'Water & Gas', 'Internet & Broadband', 'Mobile Recharge'],
  },
  {
    name: 'Transportation',
    type: CategoryType.EXPENSE,
    icon: 'car',
    color: '#06B6D4',
    subcategories: ['Public Transit & Metro', 'Cabs & Auto', 'Tolls & Parking'],
  },
  {
    name: 'Fuel',
    type: CategoryType.EXPENSE,
    icon: 'fuel',
    color: '#EC4899',
    subcategories: ['Petrol', 'Diesel', 'EV Charging'],
  },
  {
    name: 'Shopping',
    type: CategoryType.EXPENSE,
    icon: 'shopping-bag',
    color: '#A855F7',
    subcategories: ['Clothing & Apparel', 'Electronics & Gadgets', 'Home Goods'],
  },
  {
    name: 'Healthcare',
    type: CategoryType.EXPENSE,
    icon: 'heart-pulse',
    color: '#EF4444',
    subcategories: ['Doctor Consultations', 'Medicines & Pharmacy', 'Diagnostics & Labs'],
  },
  {
    name: 'Education',
    type: CategoryType.EXPENSE,
    icon: 'graduation-cap',
    color: '#3B82F6',
    subcategories: ['Courses & Certifications', 'Books & Learning', 'Tuition Fees'],
  },
  {
    name: 'Entertainment',
    type: CategoryType.EXPENSE,
    icon: 'film',
    color: '#8B5CF6',
    subcategories: ['Movies & Shows', 'Gaming', 'Events & Concerts'],
  },
  {
    name: 'Subscriptions',
    type: CategoryType.EXPENSE,
    icon: 'tv',
    color: '#14B8A6',
    subcategories: ['OTT Platforms', 'Software & Cloud', 'Gym & Fitness'],
  },
  {
    name: 'Travel',
    type: CategoryType.EXPENSE,
    icon: 'plane',
    color: '#F59E0B',
    subcategories: ['Flights & Trains', 'Hotels & Stay', 'Sightseeing'],
  },
  {
    name: 'Personal Care',
    type: CategoryType.EXPENSE,
    icon: 'sparkles',
    color: '#D946EF',
    subcategories: ['Salon & Spa', 'Grooming Products', 'Skincare'],
  },
  {
    name: 'Insurance',
    type: CategoryType.EXPENSE,
    icon: 'shield-check',
    color: '#0284C7',
    subcategories: ['Health Insurance', 'Vehicle Insurance', 'Term Life Insurance'],
  },
  {
    name: 'Loan & EMI',
    type: CategoryType.EXPENSE,
    icon: 'landmark',
    color: '#DC2626',
    subcategories: ['Home Loan EMI', 'Car Loan EMI', 'Personal Loan EMI', 'Credit Card EMI'],
  },
  {
    name: 'Miscellaneous',
    type: CategoryType.EXPENSE,
    icon: 'more-horizontal',
    color: '#64748B',
  },

  // Income Categories
  {
    name: 'Salary',
    type: CategoryType.INCOME,
    icon: 'briefcase',
    color: '#10B981',
    subcategories: ['Monthly Salary', 'Performance Bonus', 'Reimbursements'],
  },
  {
    name: 'Freelance & Consulting',
    type: CategoryType.INCOME,
    icon: 'laptop',
    color: '#06B6D4',
  },
  {
    name: 'Business Income',
    type: CategoryType.INCOME,
    icon: 'trending-up',
    color: '#6366F1',
  },
  {
    name: 'Investment Returns',
    type: CategoryType.INCOME,
    icon: 'piggy-bank',
    color: '#F59E0B',
    subcategories: ['Dividends', 'Capital Gains', 'Mutual Fund Withdrawals'],
  },
  {
    name: 'Rental Income',
    type: CategoryType.INCOME,
    icon: 'key',
    color: '#8B5CF6',
  },
  {
    name: 'Interest',
    type: CategoryType.INCOME,
    icon: 'percent',
    color: '#14B8A6',
    subcategories: ['Savings Account Interest', 'Fixed Deposit Interest'],
  },
  {
    name: 'Gifts & Grants',
    type: CategoryType.INCOME,
    icon: 'gift',
    color: '#EC4899',
  },
  {
    name: 'Other Income',
    type: CategoryType.INCOME,
    icon: 'plus-circle',
    color: '#64748B',
  },
];

export class DefaultCategoriesService {
  /**
   * Ensures system default categories are seeded idempotently in MongoDB.
   */
  public static async ensureDefaultCategories(): Promise<void> {
    const existingCount = await Category.countDocuments({ isDefault: true });
    if (existingCount > 0) {
      return;
    }

    Logger.info('Seeding default categories for Indian personal finance...');

    for (const def of DEFAULT_CATEGORIES) {
      // Create parent category
      const parent = await Category.create({
        userId: null,
        name: def.name,
        type: def.type,
        icon: def.icon,
        color: def.color,
        isDefault: true,
        isActive: true,
      });

      // Create subcategories if specified
      if (def.subcategories && def.subcategories.length > 0) {
        const subdocs = def.subcategories.map((subName) => ({
          userId: null,
          name: subName,
          type: def.type,
          parentId: parent._id,
          icon: def.icon,
          color: def.color,
          isDefault: true,
          isActive: true,
        }));

        await Category.insertMany(subdocs);
      }
    }

    Logger.info('Default categories seeded successfully');
  }
}
