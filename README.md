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
