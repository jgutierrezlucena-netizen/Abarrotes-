import type { BusinessCategoryMode, ProductCategory, ProductUnit } from '../types/pos';

export interface SampleProductTemplate {
  barcode: string;
  sku: string;
  name: string;
  category: ProductCategory;
  subcategory: string;
  unit: ProductUnit;
  costPrice: number;
  salePrice: number;
  wholesalePrice: number;
  stock: number;
  minStock: number;
  supplier: string;
}

const ABARROTES_SAMPLES: SampleProductTemplate[] = [
  {
    barcode: '7501000111201',
    sku: 'AB-001',
    name: 'Leche entera 1 L',
    category: 'abarrotes',
    subcategory: 'Lácteos',
    unit: 'lt',
    costPrice: 21,
    salePrice: 28,
    wholesalePrice: 25,
    stock: 42,
    minStock: 10,
    supplier: 'Distribuidora Lácteos del Norte',
  },
  {
    barcode: '7501055300075',
    sku: 'BE-002',
    name: 'Refresco de cola 600 ml',
    category: 'bebidas',
    subcategory: 'Refrescos',
    unit: 'pza',
    costPrice: 13.5,
    salePrice: 19,
    wholesalePrice: 16.5,
    stock: 60,
    minStock: 15,
    supplier: 'Embotelladora Central',
  },
  {
    barcode: '7501003340112',
    sku: 'AB-003',
    name: 'Arroz blanco súper extra 1 kg',
    category: 'abarrotes',
    subcategory: 'Granos y cereales',
    unit: 'kg',
    costPrice: 24,
    salePrice: 34,
    wholesalePrice: 30,
    stock: 28,
    minStock: 8,
    supplier: 'Granos y Semillas MX',
  },
  {
    barcode: '7501040090218',
    sku: 'AB-004',
    name: 'Aceite vegetal comestible 900 ml',
    category: 'abarrotes',
    subcategory: 'Despensa',
    unit: 'pza',
    costPrice: 32,
    salePrice: 44,
    wholesalePrice: 39,
    stock: 19,
    minStock: 6,
    supplier: 'Abarrotera La Palma',
  },
  {
    barcode: '7501005110094',
    sku: 'LI-005',
    name: 'Detergente en polvo 1 kg',
    category: 'limpieza',
    subcategory: 'Lavandería',
    unit: 'paq',
    costPrice: 29,
    salePrice: 42,
    wholesalePrice: 37,
    stock: 24,
    minStock: 6,
    supplier: 'Limpieza Total',
  },
];

const FERRETERIA_SAMPLES: SampleProductTemplate[] = [
  {
    barcode: '7506001201014',
    sku: 'FE-101',
    name: 'Martillo de uña curva 16 oz mango fibra',
    category: 'herramientas',
    subcategory: 'Manuales',
    unit: 'pza',
    costPrice: 95,
    salePrice: 145,
    wholesalePrice: 130,
    stock: 14,
    minStock: 4,
    supplier: 'Ferretera Industrial',
  },
  {
    barcode: '7506001202028',
    sku: 'FE-102',
    name: 'Cinta aislante negra 18 m',
    category: 'electrico',
    subcategory: 'Accesorios',
    unit: 'pza',
    costPrice: 11,
    salePrice: 20,
    wholesalePrice: 16,
    stock: 50,
    minStock: 12,
    supplier: 'Suministros Eléctricos',
  },
  {
    barcode: '7506001203032',
    sku: 'FE-103',
    name: 'Tornillo pija madera 1" (caja 100 pzas)',
    category: 'ferreteria',
    subcategory: 'Fijación',
    unit: 'caja',
    costPrice: 38,
    salePrice: 65,
    wholesalePrice: 55,
    stock: 18,
    minStock: 5,
    supplier: 'Tornillería Nacional',
  },
  {
    barcode: '7506001204046',
    sku: 'FE-104',
    name: 'Llave de paso esfera PVC 1/2"',
    category: 'plomeria',
    subcategory: 'Válvulas',
    unit: 'pza',
    costPrice: 26,
    salePrice: 45,
    wholesalePrice: 38,
    stock: 22,
    minStock: 6,
    supplier: 'Hidráulica del Sur',
  },
  {
    barcode: '7506001205050',
    sku: 'FE-105',
    name: 'Cemento gris portland 50 kg',
    category: 'ferreteria',
    subcategory: 'Construcción',
    unit: 'bulto',
    costPrice: 225,
    salePrice: 265,
    wholesalePrice: 250,
    stock: 9,
    minStock: 5,
    supplier: 'Materiales Unidos',
  },
];

const OTROS_SAMPLES: SampleProductTemplate[] = [
  {
    barcode: '7509001100011',
    sku: 'PA-201',
    name: 'Cuaderno profesional cuadro grande 100 h',
    category: 'papeleria',
    subcategory: 'Escolar',
    unit: 'pza',
    costPrice: 24,
    salePrice: 38,
    wholesalePrice: 32,
    stock: 30,
    minStock: 8,
    supplier: 'Papelera Escolar',
  },
  {
    barcode: '7509001100028',
    sku: 'OT-202',
    name: 'Pilas alcalinas AA paquete 4 pzas',
    category: 'otros',
    subcategory: 'Electrónica',
    unit: 'paq',
    costPrice: 32,
    salePrice: 52,
    wholesalePrice: 45,
    stock: 25,
    minStock: 6,
    supplier: 'Distribuidora General',
  },
];

export function getSampleProductsForMode(mode: BusinessCategoryMode): SampleProductTemplate[] {
  if (mode === 'abarrotes') return ABARROTES_SAMPLES;
  if (mode === 'ferreteria') return FERRETERIA_SAMPLES;
  if (mode === 'otros') return [...OTROS_SAMPLES, ABARROTES_SAMPLES[0], FERRETERIA_SAMPLES[1]];
  return [...ABARROTES_SAMPLES.slice(0, 4), ...FERRETERIA_SAMPLES.slice(0, 4), OTROS_SAMPLES[0]];
}
