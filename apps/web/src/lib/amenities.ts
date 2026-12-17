import {
  Bath,
  BedDouble,
  BookOpen,
  Baby,
  BicepsFlexed,
  Thermometer,
  ShieldCheck,
  type LucideIcon,
  Wifi,
  CookingPot,
  TreePine,
  Car,
  ConciergeBell,
  CircleOff,
  Check,
  Coffee,
  Luggage,
  AirVent,
  Activity,
  Armchair,
  Blinds,
  BriefcaseBusiness,
  CalendarDays,
  CarFront,
  Cctv,
  CupSoda,
  DoorClosedLocked,
  Dumbbell,
  FireExtinguisher,
  GlassWater,
  KeyRound,
  LockKeyhole,
  Microwave,
  Refrigerator,
  Rows3,
  Shirt,
  SoapDispenserDroplet,
  SprayCan,
  Trash2,
  Utensils,
  WashingMachine,
  Warehouse,
  Footprints,
  Wind,
  Wine,
  WifiHigh,
  MonitorOff,
  AlarmSmoke,
  Archive,
  BedSingle,
  Bean,
  Box,
  Building2,
  DoorOpen,
  Droplets,
  Fan,
  Fence,
  Flame,
  FlameKindling,
  HeartPulse,
  KeySquare,
  Layers,
  Mountain,
  PackageCheck,
  Paperclip,
  ShowerHead,
  Snowflake,
  Sun,
  Sunrise,
  Sofa,
  ThermometerSnowflake,
  ThermometerSun,
  Trees,
  Tv,
  Table2,
  Table,
  UtensilsCrossed,
  Waves,
  WavesLadder,
  Zap,
} from 'lucide-react';
import { IronBoxIcon } from './iron-box-icon';

export type Amenity = { value: string; label: string; description?: string };
export type AmenityGroup = { name: string; icon: LucideIcon; items: Amenity[] };
export const amenityGroups: AmenityGroup[] = [
  { name: 'Entertainment', icon: Tv, items: [
    { value: 'TV', label: 'TV' },
    { value: 'Books and reading material', label: 'Books and reading material' },
  ] },
  { name: 'Bathroom', icon: Bath, items: [
    { value: 'Hair dryer', label: 'Hair dryer' }, { value: 'Cleaning products', label: 'Cleaning products' },
    { value: 'Shampoo', label: 'Shampoo' }, { value: 'Conditioner', label: 'Conditioner' },
    { value: 'Body soap', label: 'Body soap' }, { value: 'Bidet', label: 'Bidet' },
    { value: 'Hot water', label: 'Hot water' }, { value: 'Shower gel', label: 'Shower gel' },
  ] },
  { name: 'Bedroom and laundry', icon: BedDouble, items: [
    { value: 'Free washer – In unit', label: 'Free washer · In unit' }, { value: 'Free dryer – In unit', label: 'Free dryer · In unit' },
    { value: 'Essentials', label: 'Essentials', description: 'Towels, bed sheets, soap, and toilet paper' },
    { value: 'Hangers', label: 'Hangers' }, { value: 'Bed linens', label: 'Bed linens' },
    { value: 'Cotton IKEA linens', label: 'Cotton IKEA linens' }, { value: 'Extra pillows and blankets', label: 'Extra pillows and blankets' },
    { value: 'Room-darkening shades', label: 'Room-darkening shades' }, { value: 'Iron', label: 'Iron' },
    { value: 'Drying rack for clothing', label: 'Drying rack for clothing' }, { value: 'Safe', label: 'Safe' },
    { value: 'Clothing storage', label: 'Clothing storage' },
  ] },
  { name: 'Family', icon: Baby, items: [
    { value: 'Outdoor playground', label: 'Outdoor playground', description: 'An outdoor area equipped with play structures for children' },
  ] },
  { name: 'Heating and cooling', icon: Thermometer, items: [
    { value: 'AC - split type ductless system', label: 'AC · Split type ductless system' },
    { value: 'Central heating', label: 'Central heating' },
  ] },
  { name: 'Privacy and safety', icon: ShieldCheck, items: [
    { value: 'Lock on bedroom door', label: 'Lock on bedroom door' },
    { value: 'Exterior security cameras on property', label: 'Exterior security cameras on property', description: 'A camera monitors the front entrance door' },
    { value: 'Smoke alarm', label: 'Smoke alarm' }, { value: 'Fire extinguisher', label: 'Fire extinguisher' },
    { value: 'First aid kit', label: 'First aid kit' },
  ] },
  { name: 'Internet and office', icon: Wifi, items: [
    { value: 'Fast wifi – 88 Mbps', label: 'Fast wifi · 88 Mbps', description: 'Verified by speed test; stream 4K and join video calls on multiple devices' },
    { value: 'Dedicated workspace', label: 'Dedicated workspace', description: 'In a room with a door' },
    { value: 'Pocket wifi', label: 'Pocket wifi' },
  ] },
  { name: 'Kitchen and dining', icon: CookingPot, items: [
    { value: 'IKEA refrigerator', label: 'IKEA refrigerator' }, { value: 'Microwave', label: 'Microwave' },
    { value: 'Cooking basics', label: 'Cooking basics', description: 'Pots and pans, oil, salt, and pepper' },
    { value: 'Dishes and silverware', label: 'Dishes and silverware', description: 'Plates, bowls, cups, cutlery, and utensils' },
    { value: 'Mini fridge', label: 'Mini fridge' }, { value: 'Freezer', label: 'Freezer' },
    { value: 'IKEA induction stove', label: 'IKEA induction stove' }, { value: 'Hot water kettle', label: 'Hot water kettle' },
    { value: 'Coffee maker: Nespresso', label: 'Coffee maker · Nespresso' }, { value: 'Wine glasses', label: 'Wine glasses' },
    { value: 'Trash compactor', label: 'Trash compactor' },
    { value: 'Kitchenette', label: 'Kitchenette', description: 'Space to heat up and refrigerate food' },
    { value: 'Dining table', label: 'Dining table' }, { value: 'Coffee', label: 'Coffee' },
  ] },
  { name: 'Outdoor', icon: TreePine, items: [
    { value: 'Outdoor furniture', label: 'Outdoor furniture' }, { value: 'Outdoor dining area', label: 'Outdoor dining area' },
  ] },
  { name: 'Parking and facilities', icon: Car, items: [
    { value: 'Shared gym nearby', label: 'Shared gym nearby' },
    { value: 'Paid parking garage on premises – 1 space', label: 'Paid parking garage · 1 space' },
  ] },
  { name: 'Services', icon: ConciergeBell, items: [
    { value: 'Luggage dropoff allowed', label: 'Luggage dropoff allowed', description: 'Convenient for early arrival or late departure' },
    { value: 'Long term stays allowed', label: 'Long term stays allowed', description: 'Stays of 28 days or more' },
    { value: 'Self check-in', label: 'Self check-in' }, { value: 'Lockbox', label: 'Lockbox' },
  ] },
  { name: 'Not included', icon: CircleOff, items: [
    { value: 'Unavailable: Kitchen', label: 'Kitchen' }, { value: 'Unavailable: TV', label: 'TV' },
  ] },
];

export const amenityValues = new Set(amenityGroups.flatMap((group) => group.items.map((item) => item.value)));

export function amenityIconFor(value: string): LucideIcon {
  const item = value.toLowerCase();
  if (item === 'wifi') return WifiHigh;
  if (item === 'kitchen') return CookingPot;
  if (item === 'free parking') return Car;
  if (item === 'air conditioning') return AirVent;
  if (item === 'outdoor space') return TreePine;
  if (item === 'unavailable: tv') return MonitorOff;
  if (item.startsWith('unavailable:')) return CircleOff;
  if (item.includes('elevator')) return Building2;
  if (/doorman|security system/.test(item)) return ShieldCheck;
  if (item.includes('private swimming pool')) return WavesLadder;
  if (item.includes('shared swimming pool')) return Waves;
  if (item.includes('community gym')) return Activity;
  if (item.includes('shared gym nearby')) return BicepsFlexed;
  if (item.includes('shared gym')) return Dumbbell;
  if (item.includes('balcony')) return DoorOpen;
  if (item.includes('garage')) return Warehouse;
  if (item.includes('on-site parking')) return CarFront;
  if (item.includes('private garden')) return Trees;
  if (item === 'garden') return TreePine;
  if (/private patio|patio/.test(item)) return Sofa;
  if (item.includes('gated community')) return Fence;
  if (item.includes('fireplace')) return Flame;
  if (item.includes('hiking')) return Footprints;
  if (item.includes('mountain')) return Mountain;
  if (item.includes('hot tub')) return ThermometerSun;
  if (item.includes('fire pit')) return FlameKindling;
  if (/deck|porch/.test(item)) return Sunrise;
  if (item.includes('bbq')) return Sun;
  if (item.includes('hair dryer')) return Wind;
  if (item.includes('cleaning products')) return SprayCan;
  if (item.includes('shampoo')) return SoapDispenserDroplet;
  if (item.includes('conditioner')) return Waves;
  if (item.includes('body soap')) return Bath;
  if (item.includes('shower gel')) return ShowerHead;
  if (item.includes('bidet')) return Droplets;
  if (item.includes('kettle')) return CupSoda;
  if (item.includes('hot water')) return GlassWater;
  if (item.includes('washer')) return WashingMachine;
  if (item.includes('dryer – in unit')) return Fan;
  if (item.includes('essentials')) return PackageCheck;
  if (item.includes('bed linens')) return BedDouble;
  if (item.includes('cotton ikea linens')) return Layers;
  if (/pillows|blankets/.test(item)) return BedSingle;
  if (item.includes('hanger')) return Paperclip;
  if (item.includes('iron')) return IronBoxIcon;
  if (item.includes('drying rack')) return Rows3;
  if (item.includes('clothing storage')) return Archive;
  if (item.includes('shades')) return Blinds;
  if (item === 'safe') return LockKeyhole;
  if (item.includes('books')) return BookOpen;
  if (item === 'tv' || item.includes('television')) return Tv;
  if (item.includes('playground')) return Baby;
  if (item.startsWith('ac -')) return AirVent;
  if (item.includes('heating')) return ThermometerSnowflake;
  if (item.includes('lock on bedroom')) return DoorClosedLocked;
  if (item.includes('security cameras')) return Cctv;
  if (item.includes('smoke alarm')) return AlarmSmoke;
  if (item.includes('fire extinguisher')) return FireExtinguisher;
  if (item.includes('first aid')) return HeartPulse;
  if (item.includes('fast wifi')) return WifiHigh;
  if (item.includes('pocket wifi')) return Wifi;
  if (item.includes('workspace')) return BriefcaseBusiness;
  if (item.includes('refrigerator')) return Refrigerator;
  if (item.includes('mini fridge')) return Box;
  if (item.includes('freezer')) return Snowflake;
  if (item.includes('microwave')) return Microwave;
  if (item.includes('cooking basics')) return CookingPot;
  if (item.includes('induction stove')) return Zap;
  if (item.includes('kitchenette')) return UtensilsCrossed;
  if (/dishes|silverware/.test(item)) return Utensils;
  if (item.includes('dining table')) return Table;
  if (item.includes('dining area')) return Table2;
  if (item.includes('nespresso')) return Coffee;
  if (item === 'coffee') return Bean;
  if (item.includes('wine glasses')) return Wine;
  if (item.includes('trash')) return Trash2;
  if (item.includes('outdoor furniture')) return Armchair;
  if (item.includes('gym')) return Dumbbell;
  if (item.includes('parking')) return Car;
  if (item.includes('luggage')) return Luggage;
  if (item.includes('long term')) return CalendarDays;
  if (item.includes('self check-in')) return KeyRound;
  if (item.includes('lockbox')) return KeySquare;
  return Check;
}
