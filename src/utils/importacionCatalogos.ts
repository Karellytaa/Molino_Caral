import type { RolCodigo } from '../types/erp';

export type CatalogoImportable = 'clientes' | 'agricultores';
export const ROLES_IMPORTACION_CATALOGOS: RolCodigo[] = ['gerente_general', 'gerente_finanzas'];
export const MAX_FILAS_CSV = 1000;

export const columnasImportacion = {
  clientes: ['documento', 'nombre', 'destino', 'telefono', 'limite_credito', 'plazo_max_cuotas'],
  agricultores: ['documento', 'nombre', 'zona', 'telefono'],
} as const;

export interface FilaImportacionCatalogo {
  linea: number;
  datos: {
    documento: string;
    nombre: string;
    destino?: string;
    zona?: string;
    telefono: string | null;
    limite_credito?: number;
    plazo_max_cuotas?: number;
  };
  errores: string[];
}

function leerCSV(texto: string): { linea: number; campos: string[] }[] {
  const contenido = texto.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trimEnd();
  if (!contenido) throw new Error('El archivo está vacío.');
  const cabecera = contenido.split('\n', 1)[0].replace(/"(?:[^"]|"")*"/g, '');
  const separador = (cabecera.match(/;/g)?.length ?? 0) > (cabecera.match(/,/g)?.length ?? 0) ? ';' : ',';
  const filas: { linea: number; campos: string[] }[] = [];
  let linea = 1;
  let lineaFila = 1;
  let entreComillas = false;
  let cerrada = false;
  let campo = '';
  let campos: string[] = [];

  function cerrarFila() {
    campos.push(campo);
    if (campos.some((valor) => valor.trim() !== '')) filas.push({ linea: lineaFila, campos });
    campos = [];
    campo = '';
    cerrada = false;
  }

  for (let i = 0; i < contenido.length; i += 1) {
    const caracter = contenido[i];
    if (entreComillas) {
      if (caracter === '"' && contenido[i + 1] === '"') {
        campo += '"';
        i += 1;
      } else if (caracter === '"') {
        entreComillas = false;
        cerrada = true;
      } else {
        campo += caracter;
        if (caracter === '\n') linea += 1;
      }
    } else if (caracter === separador) {
      campos.push(campo);
      campo = '';
      cerrada = false;
    } else if (caracter === '\n') {
      cerrarFila();
      linea += 1;
      lineaFila = linea;
    } else if (caracter === '"' && !campo && !cerrada) {
      entreComillas = true;
    } else if (caracter === '"' || (cerrada && !/\s/.test(caracter))) {
      throw new Error(`Comillas incorrectas en la línea ${linea}.`);
    } else if (!cerrada) {
      campo += caracter;
    }
  }
  if (entreComillas) throw new Error(`Falta cerrar las comillas de la línea ${lineaFila}.`);
  cerrarFila();
  return filas;
}

export function validarImportacionCatalogo(tipo: CatalogoImportable, contenido: string): FilaImportacionCatalogo[] {
  const [cabecera, ...filas] = leerCSV(contenido);
  if (!cabecera || filas.length === 0) throw new Error('Incluye el encabezado y al menos una fila de datos.');
  if (filas.length > MAX_FILAS_CSV) throw new Error(`El máximo por archivo es ${MAX_FILAS_CSV} filas.`);
  const columnas = cabecera.campos.map((campo) => campo.trim().toLowerCase());
  const permitidas: readonly string[] = columnasImportacion[tipo];
  if (new Set(columnas).size !== columnas.length || columnas.some((campo) => !permitidas.includes(campo))) {
    throw new Error('El encabezado tiene columnas duplicadas o desconocidas. Usa la plantilla del catálogo.');
  }
  const ubicacion = tipo === 'clientes' ? 'destino' : 'zona';
  if (!['nombre', 'documento', ubicacion].every((campo) => columnas.includes(campo))) {
    throw new Error(`El encabezado requiere nombre, documento y ${ubicacion}.`);
  }

  const documentos = new Set<string>();
  return filas.map(({ linea, campos }) => {
    const leer = (clave: string) => campos[columnas.indexOf(clave)]?.trim() ?? '';
    const documento = leer('documento');
    const nombre = leer('nombre');
    const lugar = leer(ubicacion);
    const telefono = leer('telefono');
    const errores: string[] = [];
    if (campos.length !== columnas.length) errores.push('La cantidad de columnas no coincide con el encabezado.');
    if (!/^[0-9]{8}$|^[0-9]{11}$/.test(documento)) errores.push('Documento inválido: usa DNI de 8 dígitos o RUC de 11.');
    if (documentos.has(documento)) errores.push('Documento repetido en el archivo.');
    if (documento) documentos.add(documento);
    if (!nombre) errores.push('Falta el nombre.');
    if (!lugar) errores.push(`Falta ${ubicacion}.`);
    if (telefono.length > 20) errores.push('El teléfono supera los 20 caracteres.');

    const datos: FilaImportacionCatalogo['datos'] = { documento, nombre, telefono: telefono || null, [ubicacion]: lugar };
    if (tipo === 'clientes') {
      const credito = leer('limite_credito').replace(',', '.');
      const cuotas = leer('plazo_max_cuotas');
      if (credito && (!/^\d+(?:\.\d{1,2})?$/.test(credito) || Number(credito) > 9999999999.99)) {
        errores.push('El límite de crédito debe ser un monto mayor o igual a cero con hasta dos decimales.');
      }
      if (cuotas && (!/^\d+$/.test(cuotas) || Number(cuotas) < 1 || Number(cuotas) > 2147483647)) {
        errores.push('El máximo de cuotas debe ser un entero positivo.');
      }
      datos.limite_credito = credito ? Number(credito) : 0;
      datos.plazo_max_cuotas = cuotas ? Number(cuotas) : 1;
    }
    return { linea, datos, errores };
  });
}
