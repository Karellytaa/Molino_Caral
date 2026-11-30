# ERP Ligero Molino Caral — Etapa 1 (Chongoyape, Lambayeque)

Sistema web **mobile-first** diseñado para reemplazar cuadernos y hojas de Excel en **Molino Caral** (8 colaboradores). Construido con **React + TypeScript + Vite + Tailwind CSS** y **Supabase (Auth, PostgreSQL, Row Level Security y funciones RPC transaccionales)**.

---

## 1. Cómo conectar con Supabase

1. Crea un proyecto nuevo en [Supabase](https://supabase.com) (región recomendada: South America / São Paulo).
2. En la raíz del proyecto, copia el archivo `.env.example` a `.env`:
   ```bash
   cp .env.example .env
   ```
3. Completa las variables de entorno con las credenciales de tu proyecto (`Settings -> API`):
   ```env
   VITE_SUPABASE_URL="https://tu-proyecto.supabase.co"
   VITE_SUPABASE_ANON_KEY="tu-anon-key-publica"
   ```
   *(Nunca guardes claves reales ni la `service_role` key en el código).*
4. Abre el **SQL Editor** de Supabase y pega en orden los 6 bloques numerados ubicados en `/supabase/migrations/` (también disponibles para copiar con 1 clic dentro de la aplicación en la pestaña **Migraciones SQL y Guía**):
   - `01_identidad_y_catalogos.sql` — Roles, perfiles, usuario_roles, clientes, agricultores, variedades, productos, presentaciones, equipos y estibas.
   - `02_acopio_produccion_inventario.sql` — Lotes de cáscara (73 kg/saco, 146 kg/fanega), `cotizaciones_compra` separada, lotes de producción (1 sola variedad), salidas, movimientos de inventario, añejamiento y paradas.
   - `03_comercial_finanzas_garita.sql` — Pedidos, calibración, cuotas, cobros con recibo interno, tickets de subproducto al contado, avisos y tabla `bitacora`.
   - `04_vistas_y_funciones_rpc.sql` — Vistas (`stock_por_producto_lote_estiba`, `cartera_clientes`, `rendimiento_por_lote`) y funciones transaccionales (`rpc_actualizar_usuario_y_roles`, `rpc_aprobar_lote_produccion`, `rpc_registrar_cobro_cuota`, `rpc_ajustar_inventario`, `rpc_validar_salida_ticket`).
   - `05_bitacora_triggers_y_rls.sql` — Trigger automático de bitácora inmutable y políticas RLS por rol (incluyendo RLS exclusiva en `cotizaciones_compra` y `bitacora` para `gerente_general`).
   - `06_datos_semilla.sql` — Roles, variedades de Lambayeque (Tinjones, NIR, Ferón, Puntilla), presentaciones (50, 49, 25, 10 y 5 kg), subproductos y los 9 equipos del molino.

---

## 2. Cómo probar cada rol (8 colaboradores del Molino Caral)

En la pantalla **IF-01 Ingreso**, puedes iniciar sesión con tu cuenta de Supabase Auth o usar el **Selector Rápido de Colaboradores de Prueba** incluido para validar inmediatamente el menú dinámico, los permisos sumados (Regla 1) y las políticas RLS (Regla 2):

| Colaborador | Correo | Roles Asignados (se suman) | Qué puede ver y probar en Etapa 1 |
| :--- | :--- | :--- | :--- |
| **Carlos Mendoza** | `cmendoza@molinocaral.pe` | `gerente_general` | Acceso total a **IF-02 Usuarios y roles** (crear/editar usuarios y sumar roles) e **IF-03 Bitácora** inmutable, además de avisos de añejado. |
| **Elena Guevara** | `eguevara@molinocaral.pe` | `gerente_general` + `gerente_finanzas` | Ejemplo de **roles sumados**: administra usuarios y bitácora (**IF-02**, **IF-03**) y recibe en la barra superior avisos de `venta_generada` y `cuota_atrasada`. |
| **Segundo Cieza** | `scieza@molinocaral.pe` | `gerente_operaciones` | Ve su menú de Operaciones e Inventario (aprobación de lotes y paradas). Si intenta entrar a **IF-02** o **IF-03**, RLS bloquea el acceso. |
| **Rosa Burga** | `rburga@molinocaral.pe` | `gerente_comercial` | Ve menú Comercial y avisos de `cuota_atrasada`. Sin acceso a `cotizaciones_compra`, **IF-02** ni **IF-03**. |
| **Jorge Tantaleán** | `jtantalean@molinocaral.pe` | `gerente_finanzas` | Ve menú de Finanzas y Caja + avisos de `venta_generada` y `cuota_atrasada`. |
| **Wilmer Díaz** | `wdiaz@molinocaral.pe` | `operario` | Ve menú táctil de Planta (Recepción de cáscara, Producción, Tickets, Garita). Sin acceso a precios de compra ni administración. |
| **Pedro Chafloque** | `pchafloque@molinocaral.pe` | `operario` + `gerente_operaciones` | Ejemplo de **jefe de turno con roles sumados**: registra y aprueba operaciones de planta. |
| **Luis Santisteban** | `lsantisteban@molinocaral.pe` | `operario` | Operario de balanza y garita (valida salida de tickets pagados por otro cajero — Regla 14). |

---

## 3. Resiliencia ante cortes de internet (Regla 17)
El sistema no tiene modo offline complejo, pero **conserva automáticamente en borrador local lo escrito en el formulario** y muestra un botón de **Reintentar guardado** si falla la conexión al momento de enviar, evitando que el operario o gerente pierda los datos digitados.

---

## 4. Documentos internos de venta y comprobantes de proveedor

Estos documentos **no se integran con SUNAT/OSE**. El ERP no emite boletas ni facturas electrónicas oficiales, no calcula ni desglosa IGV y conserva los importes que ya existen en el pedido o en el documento recibido. Los PDF generados por el sistema muestran:

> DOCUMENTO INTERNO - SIN VALIDEZ TRIBUTARIA

### Despliegue

1. Aplica `supabase/migrations/30_erp_documentos_ventas_compras.sql` después de las migraciones 01 a 29. Puedes ejecutarla desde el **SQL Editor** de Supabase o, si el proyecto está enlazado con Supabase CLI, desde la raíz:
   ```bash
   supabase link --project-ref <PROJECT_REF>
   supabase db push
   ```
2. La migración crea el bucket privado `erp-comprobantes-proveedor`, sus políticas de Storage, las tablas y los RPC. No crees el bucket manualmente ni publiques su contenido.
3. Despliega el frontend normalmente. No hacen falta Edge Functions ni secretos adicionales para estos flujos.

### Permiso Gerente de Acopio

Para habilitar el rol `gerente_acopio`, aplica `supabase/migrations/32_erp_gerente_acopio.sql` después de las migraciones 01 a 31. Este rol puede gestionar agricultores, recepciones y comprobantes de proveedor desde **Acopio**; no recibe acceso a las cotizaciones por fanega ni a los costos reservados a `gerente_general`. La migración debe ejecutarse en cada proyecto Supabase donde se quiera habilitar el rol.

### Flujo de documentos de venta

1. Un usuario con rol `gerente_comercial` o `gerente_general` abre **Comercialización** y selecciona un pedido existente que no esté anulado.
2. Desde el historial del pedido, elige **Generar comprobante interno**. El servidor asigna la serie y el correlativo, guarda una copia de los datos del cliente y las líneas del pedido, y conserva el total existente en soles.
3. Se puede revisar la vista previa y descargar el PDF. El título es **Comprobante interno de venta**; no es una boleta oficial.
4. Solo puede haber un `COMPROBANTE_INTERNO` emitido por pedido. Para volver a emitirlo, se debe anular el documento anterior indicando el motivo. El historial conserva el original como `ANULADO` y registra el documento de anulación; después se puede emitir otro comprobante interno.

### Flujo de boletas y otros documentos recibidos en compras

En compras **no se genera una boleta propia del molino**. En **Acopio**, dentro de la ficha del lote, abre **Comprobantes de proveedor** y registra el documento que entregó el proveedor:

1. Selecciona un agricultor registrado o ingresa el nombre y documento del proveedor.
2. Elige el tipo recibido (`BOLETA`, `FACTURA`, nota de crédito/débito, guía u otro), completa serie, número, fecha e importe tal como aparecen en el documento.
3. Adjunta el archivo PDF, JPG o PNG (máximo 10 MB). Se guarda en Storage privado y se abre mediante una URL firmada temporal.
4. Si hay un error, anula el registro indicando un motivo y registra el documento correcto. El registro original se conserva.

El aviso de la pantalla aclara que se trata de documentos recibidos y no emitidos por el molino. El **Reporte de comprobantes de proveedor** permite filtrar por fechas, proveedor y tipo y exportar el listado a PDF; ese listado no sustituye ni vuelve a emitir los documentos del proveedor.

### Cómo probar

Usa cuentas de prueba propias de Supabase Auth con sus perfiles y roles asignados; no asumas que los usuarios de ejemplo del README existen en tu proyecto.

- **Ventas:** inicia sesión como `gerente_comercial` o `gerente_general`; usa un pedido no anulado con cliente, líneas y total mayor que cero. Genera el comprobante, comprueba serie/correlativo, datos y total en la vista previa y descarga el PDF. Intenta emitir otro comprobante interno para el mismo pedido: debe pedir que anules el anterior. Anúlalo con motivo y comprueba el historial y la posibilidad de reemitir.
- **Compras/acopio:** inicia sesión como `operario`, `gerente_acopio` o `gerente_general`; abre un lote y registra una boleta recibida con archivo adjunto. Comprueba que aparece en el historial y que **Ver archivo** abre una URL temporal. Intenta registrar el mismo proveedor, tipo, serie y número de nuevo: debe rechazarse como duplicado. Anula el primer registro con motivo y verifica que permanece en el historial.
- **Sin permiso:** usa un usuario sin los roles anteriores e intenta emitir/anular documentos de venta o registrar/anular comprobantes de proveedor. El servidor debe rechazar las operaciones; ocultar o mostrar botones en la interfaz no sustituye esta validación.
- **Validaciones:** prueba un documento de proveedor que no sea DNI de 8 dígitos ni RUC de 11, un importe cero, un adjunto mayor de 10 MB y una extensión o formato no permitido; deben rechazarse.
- **PDF:** confirma que los PDF muestran el logo, RUC `20600470583`, el nombre `Molino Caral S.A.C.` y la leyenda de documento interno. Revisa que el importe no tenga IGV añadido o desglosado.

La migración incluye ejemplos SQL con `SET LOCAL ROLE authenticated`, `request.jwt.claim.sub` y `ROLLBACK`. Para verificar el ciclo completo (subida a Storage, vista previa, anulación y reemisión), realiza además las pruebas desde la interfaz.
