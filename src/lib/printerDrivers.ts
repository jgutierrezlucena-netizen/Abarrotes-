export type DriverOS = 'windows' | 'android' | 'linux' | 'macos';
export type DriverConnection = 'usb' | 'bluetooth' | 'red';

export interface ThermalPrinterDriver {
  id: string;
  brand: string;
  models: string;
  paperSizes: string[];
  os: DriverOS[];
  connections: DriverConnection[];
  version: string;
  officialUrl: string;
  notes: string;
  initCommandHex: string;
}

export const THERMAL_PRINTER_DRIVERS: ThermalPrinterDriver[] = [
  {
    id: 'epson-tm',
    brand: 'Epson',
    models: 'TM-T20II / TM-T20III / TM-T88V / TM-T88VI / TM-T88VII',
    paperSizes: ['80mm', '58mm'],
    os: ['windows', 'linux', 'macos', 'android'],
    connections: ['usb', 'red', 'bluetooth'],
    version: 'APD 6.0 / ePOS',
    officialUrl: 'https://epson.com/Support/Point-of-Sale/Thermal-Printers/sh/s3620',
    notes: 'Driver oficial Epson Advanced Printer Driver para tickets con corte automático y apertura de cajón.',
    initCommandHex: '1B 40 1B 74 10 1D 56 42 00',
  },
  {
    id: 'xprinter',
    brand: 'Xprinter',
    models: 'XP-58IIH / XP-58IIN / XP-80C / XP-Q200 / XP-N160II',
    paperSizes: ['58mm', '80mm'],
    os: ['windows', 'android', 'linux'],
    connections: ['usb', 'bluetooth', 'red'],
    version: 'Driver v7.77 ESC/POS',
    officialUrl: 'https://www.xprintertech.com/drivers-2',
    notes: 'Compatible con la mayoría de impresoras térmicas económicas USB y Bluetooth para abarrotes y ferreterías.',
    initCommandHex: '1B 40 1B 45 00 1D 56 00',
  },
  {
    id: 'bixolon',
    brand: 'Bixolon',
    models: 'SRP-350III / SRP-350plus / SRP-330II / SPP-R200III',
    paperSizes: ['80mm', '58mm'],
    os: ['windows', 'android', 'linux', 'macos'],
    connections: ['usb', 'bluetooth', 'red'],
    version: 'Unified POS v4.3',
    officialUrl: 'https://www.bixolon.com/download.php',
    notes: 'Excelente estabilidad para puntos de venta con alto volumen y soporte ESC/POS completo.',
    initCommandHex: '1B 40 1B 74 13 1D 56 41 03',
  },
  {
    id: 'star',
    brand: 'Star Micronics',
    models: 'TSP100III / TSP143III / TSP650II / mC-Print3',
    paperSizes: ['80mm', '58mm'],
    os: ['windows', 'macos', 'linux', 'android'],
    connections: ['usb', 'red', 'bluetooth'],
    version: 'futurePRNT v7.5',
    officialUrl: 'https://starmicronics.com/support/',
    notes: 'Incluye utilidad de densidad/tonos y configuración rápida de cajón de dinero.',
    initCommandHex: '1B 40 1B 1D 61 00',
  },
  {
    id: 'pos-generic',
    brand: 'Genérica ESC/POS',
    models: 'POS-58 / POS-80 / Zjiang / GooJPrt / Rongta RP58',
    paperSizes: ['58mm', '80mm'],
    os: ['windows', 'android', 'linux'],
    connections: ['usb', 'bluetooth'],
    version: 'Universal ESC/POS',
    officialUrl: 'https://www.rongtatech.com/downloads',
    notes: 'Perfil universal para mini impresoras térmicas portátiles Bluetooth y USB sin marca.',
    initCommandHex: '1B 40 1B 74 02 1B 21 00',
  },
  {
    id: 'munbyn',
    brand: 'Munbyn',
    models: 'ITPP047 / ITPP098 / ITPP941 (tickets y etiquetas)',
    paperSizes: ['80mm', 'etiqueta_50x25'],
    os: ['windows', 'macos', 'android', 'linux'],
    connections: ['usb', 'red', 'bluetooth'],
    version: 'Munbyn Driver v2.4',
    officialUrl: 'https://www.munbyn.com/pages/drivers-manuals',
    notes: 'Ideal para combinar tickets de venta 80 mm o etiquetas térmicas con código de barras.',
    initCommandHex: '1B 40 1B 45 01',
  },
  {
    id: 'zebra',
    brand: 'Zebra',
    models: 'ZD220 / ZD230 / GC420t / GK420d (etiquetas)',
    paperSizes: ['etiqueta_50x25', '80mm'],
    os: ['windows', 'linux', 'macos'],
    connections: ['usb', 'red'],
    version: 'ZDesigner v10 / ZPL',
    officialUrl: 'https://www.zebra.com/us/en/support-downloads/printers.html',
    notes: 'Especializada en impresión de etiquetas de códigos de barra duraderas para ferretería e inventario.',
    initCommandHex: '5E 58 41 5E 58 5A',
  },
  {
    id: 'android-bt',
    brand: 'RawBT / Bluetooth Android',
    models: 'Cualquier mini impresora térmica Bluetooth en Android',
    paperSizes: ['58mm', '80mm'],
    os: ['android'],
    connections: ['bluetooth', 'usb'],
    version: 'Servicio ESC/POS Android',
    officialUrl: 'https://rawbt.ru/',
    notes: 'Permite imprimir tickets directamente desde Chrome/CajaNube en teléfonos y tablets Android por Bluetooth.',
    initCommandHex: '1B 40 1B 74 10',
  },
];

export interface DriverConfigDownloadOptions {
  driver: ThermalPrinterDriver;
  paperSize: string;
  fontSize: string;
  tone: string;
  openDrawer: boolean;
  autoCut: boolean;
  businessName: string;
}

export function downloadDriverProfilePackage(opts: DriverConfigDownloadOptions): void {
  const { driver, paperSize, fontSize, tone, openDrawer, autoCut, businessName } = opts;
  const cols = paperSize === '58mm' ? 32 : paperSize === '80mm' ? 48 : 42;
  const lines = [
    `==============================================`,
    `CAJANUBE POS - PERFIL DE IMPRESORA TERMICA`,
    `==============================================`,
    `Negocio:       ${businessName}`,
    `Marca:         ${driver.brand}`,
    `Modelos:       ${driver.models}`,
    `Driver / SDK:  ${driver.version}`,
    `Papel:         ${paperSize} (${cols} columnas aprox.)`,
    `Tamano letra:  ${fontSize}`,
    `Tono/Densidad: ${tone}`,
    `Abrir cajon:   ${openDrawer ? 'SI (ESC p 0 25 250)' : 'NO'}`,
    `Auto-corte:    ${autoCut ? 'SI (GS V 66 0)' : 'NO'}`,
    `Sistemas:      ${driver.os.join(', ')}`,
    `Conexiones:    ${driver.connections.join(', ')}`,
    ``,
    `DESCARGA OFICIAL DEL FABRICANTE:`,
    `${driver.officialUrl}`,
    ``,
    `SECUENCIA DE INICIALIZACION ESC/POS (HEX):`,
    `${driver.initCommandHex}`,
    ``,
    `PASOS DE INSTALACION RAPIDA:`,
    `1. Windows: Descarga el driver oficial, instala por USB/Red`,
    `   y selecciona tamano de papel ${paperSize} en Preferencias.`,
    `2. Android (Bluetooth): Vincula la impresora desde Ajustes`,
    `   del telefono y usa el servicio RawBT o Web Bluetooth.`,
    `3. Linux / CUPS: Agrega la impresora RAW/ESC-POS en`,
    `   http://localhost:631 y fija el ancho en ${paperSize}.`,
    `4. En CajaNube, guarda los ajustes y pulsa`,
    `   "Imprimir pagina de prueba".`,
    `==============================================`,
  ];

  const blob = new Blob([lines.join('\r\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `CajaNube_Perfil_${driver.id}_${paperSize}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadEscPosTestFile(opts: {
  businessName: string;
  paperSize: string;
  tone: string;
  openDrawer: boolean;
  autoCut: boolean;
}): void {
  const esc = 0x1b;
  const gs = 0x1d;
  const encoder = new TextEncoder();
  const bytes: number[] = [];

  // Initialize printer
  bytes.push(esc, 0x40);
  // Set density / bold tone
  if (opts.tone === 'oscuro' || opts.tone === 'ultra_oscuro') {
    bytes.push(esc, 0x45, 0x01); // Bold on
  }
  // Center align
  bytes.push(esc, 0x61, 0x01);
  bytes.push(...Array.from(encoder.encode(`${opts.businessName}\n`)));
  bytes.push(...Array.from(encoder.encode(`PRUEBA TERMICA CAJANUBE POS\n`)));
  bytes.push(...Array.from(encoder.encode(`Papel: ${opts.paperSize} | Tono: ${opts.tone}\n`)));
  bytes.push(...Array.from(encoder.encode(`Fecha: ${new Date().toLocaleString('es-MX')}\n`)));
  bytes.push(...Array.from(encoder.encode(`--------------------------------\n`)));
  // Left align
  bytes.push(esc, 0x61, 0x00);
  bytes.push(...Array.from(encoder.encode(`Si ves este ticket correctamente,\n`)));
  bytes.push(...Array.from(encoder.encode(`tu impresora esta lista.\n\n\n`)));
  // Bold off
  bytes.push(esc, 0x45, 0x00);
  // Cash drawer pulse
  if (opts.openDrawer) {
    bytes.push(esc, 0x70, 0x00, 0x19, 0xfa);
  }
  // Auto cut
  if (opts.autoCut) {
    bytes.push(gs, 0x56, 0x42, 0x00);
  }

  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `CajaNube_Test_ESCPOS_${opts.paperSize}.bin`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadWindowsDriverScript(driver: ThermalPrinterDriver, paperSize: string): void {
  const safeBrand = driver.brand.replace(/[^a-zA-Z0-9_-]/g, '_');
  const script = [
    `@echo off`,
    `echo ================================================`,
    `echo  CajaNube POS - Asistente Driver ${driver.brand}`,
    `echo  Modelos: ${driver.models}`,
    `echo  Ancho sugerido: ${paperSize}`,
    `echo ================================================`,
    `echo.`,
    `echo Abriendo pagina oficial de descarga de ${driver.brand}...`,
    `start "" "${driver.officialUrl}"`,
    `echo.`,
    `echo Cuando termine la instalacion, recuerda elegir`,
    `echo papel ${paperSize} en Propiedades de impresora.`,
    `pause`,
  ].join('\r\n');

  const blob = new Blob([script], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Instalar_${safeBrand}_${paperSize}.bat`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
