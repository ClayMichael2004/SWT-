import { Subscription, Warranty } from '../types';

export interface SubscriptionItem {
  name: string;
  type: string;
  cycle: string;
  price: string;
  due: string;
  status: 'Active' | 'Paused';
  letter: string;
}

export interface WarrantyItem {
  item: string;
  brand: string;
  serial: string;
  left: string;
  percent: number;
  expiring: boolean;
  fullSerial: string;
  coverageEnds: string;
  seller: string;
  receiptDate: string;
}

export const sampleSubscriptions: Subscription[] = [
  {
    id: 'sub-figma-01',
    name: 'Figma',
    category: 'Work',
    amount: 15.0,
    currency: 'USD',
    billingCycle: 'monthly',
    nextBillingDate: '2026-05-08',
    reminderDaysBefore: 2,
    isActive: true,
  },
  {
    id: 'sub-spotify-02',
    name: 'Spotify',
    category: 'Entertainment',
    amount: 11.99,
    currency: 'USD',
    billingCycle: 'monthly',
    nextBillingDate: '2026-05-24',
    reminderDaysBefore: 3,
    isActive: true,
  },
  {
    id: 'sub-cloud-03',
    name: 'Cloud storage',
    category: 'Storage',
    amount: 19.99,
    currency: 'USD',
    billingCycle: 'monthly',
    nextBillingDate: '2026-06-01',
    reminderDaysBefore: 3,
    isActive: false, // Paused
  },
  {
    id: 'sub-course-04',
    name: 'Design course',
    category: 'Learning',
    amount: 96.0,
    currency: 'USD',
    billingCycle: 'yearly',
    nextBillingDate: '2026-06-14',
    reminderDaysBefore: 7,
    isActive: true,
  },
];

export const sampleWarranties: Warranty[] = [
  {
    id: 'war-macbook-01',
    itemName: 'MacBook Pro 14”',
    brand: 'Apple',
    price: 1999.0,
    serialNumber: 'C02Z7P4MD6R',
    purchaseDate: '2024-12-12',
    expiryDate: '2026-12-12',
    receiptUrl: 'https://images.unsplash.com/photo-1517336714731-489689fd1ca8?w=800',
    supportContact: 'https://support.apple.com',
    notes: 'Purchased at Apple Store Fifth Ave. Includes AppleCare+.',
    totalDurationDays: 730,
    daysRemaining: 215,
  },
  {
    id: 'war-sony-02',
    itemName: 'WH-1000XM5',
    brand: 'Sony',
    price: 399.99,
    serialNumber: '4920491-0A',
    purchaseDate: '2024-11-14',
    expiryDate: '2026-05-22',
    receiptUrl: 'https://images.unsplash.com/photo-1546435770-a3e426bf472b?w=800',
    supportContact: 'https://esupport.sony.com',
    notes: 'Purchased at Best Buy. Standard 1-year limited warranty.',
    totalDurationDays: 365,
    daysRemaining: 12,
  },
  {
    id: 'war-camera-03',
    itemName: 'X100VI Camera',
    brand: 'Fujifilm',
    price: 1599.0,
    serialNumber: '4BA09231',
    purchaseDate: '2024-10-04',
    expiryDate: '2027-10-04',
    receiptUrl: 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=800',
    supportContact: 'https://fujifilm-x.com/support',
    notes: 'Purchased at B&H Photo. 3-year extended warranty package.',
    totalDurationDays: 1095,
    daysRemaining: 570,
  },
];

// Preserved for legacy components if referenced
export const initialSubscriptions: SubscriptionItem[] = [
  {
    name: 'Figma',
    type: 'Work',
    cycle: 'Monthly',
    price: '$15.00',
    due: 'In 2 days',
    status: 'Active',
    letter: 'F',
  },
  {
    name: 'Spotify',
    type: 'Entertainment',
    cycle: 'Monthly',
    price: '$11.99',
    due: 'May 24',
    status: 'Active',
    letter: 'S',
  },
  {
    name: 'Cloud storage',
    type: 'Storage',
    cycle: 'Monthly',
    price: '$19.99',
    due: 'Paused',
    status: 'Paused',
    letter: 'C',
  },
  {
    name: 'Design course',
    type: 'Learning',
    cycle: 'Yearly',
    price: '$96.00',
    due: 'Jun 14',
    status: 'Active',
    letter: 'D',
  },
];

export const initialWarranties: WarrantyItem[] = [
  {
    item: 'MacBook Pro 14”',
    brand: 'Apple',
    serial: 'C02Z ••• MD6R',
    left: '7 months',
    percent: 58,
    expiring: false,
    fullSerial: 'C02Z7P4MD6R',
    coverageEnds: 'Dec 12, 2025',
    seller: 'Apple Store',
    receiptDate: 'Dec 12, 2023',
  },
  {
    item: 'WH-1000XM5',
    brand: 'Sony',
    serial: 'S01N ••• 482Q',
    left: '12 days',
    percent: 88,
    expiring: true,
    fullSerial: '4920491-0A',
    coverageEnds: 'May 22, 2025',
    seller: 'Best Buy',
    receiptDate: 'Nov 14, 2024',
  },
  {
    item: 'X100VI Camera',
    brand: 'Fujifilm',
    serial: '4BA0 ••• 9231',
    left: '19 months',
    percent: 22,
    expiring: false,
    fullSerial: '4BA09231',
    coverageEnds: 'Oct 4, 2026',
    seller: 'B&H Photo',
    receiptDate: 'Oct 4, 2024',
  },
];
