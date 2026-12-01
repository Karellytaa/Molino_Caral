# Mejoras del sistema Molino Caral alineadas a COBIT 2019

Texto base para los informes del curso. Empresa: DISTRIBUIDORA E IMPORTADORA CARAL S.A.C. (nombre comercial Molino Caral), Chongoyape, Lambayeque.

## 1. Punto de partida

El análisis PESTEL y el diagnóstico COBIT identificaron cuatro procesos prioritarios:

- **BAI04 – Gestionar la disponibilidad y la capacidad**: paradas no planificadas de la línea de pilado, sin plan preventivo ni control de repuestos. La producción está en unas 80 t de arroz pilado al mes.
- **APO14 – Gestionar los datos**: maestros con duplicados e incompletos, y respaldos que nunca se prueban.
- **EDM02 – Asegurar la entrega de beneficios**: las inversiones de TI se deciden sin caso de negocio ni medición del beneficio.
- **BAI02 – Gestionar la definición de requisitos**: los requisitos de las áreas no se registran ni se miden.

La meta de crecimiento es pasar de 80 a 90 t mensuales con el mantenimiento preventivo (fase 1) y llegar a 240 t con la exportación (fase 2).

## 2. Mejoras implementadas

| Fase | Mejora | Proceso | Qué resuelve |
| --- | --- | --- | --- |
| 1 | Mantenimiento preventivo con calendario y alertas | BAI04 | Cada máquina tiene una tarea, una frecuencia y un responsable. El sistema avisa lo vencido y registra si se hizo a tiempo o tarde. |
| 1 | Repuestos críticos | BAI04 | Cada repuesto tiene su stock mínimo por máquina y se descuenta solo al registrar el mantenimiento, para no detener la línea por falta de una pieza. |
| 1 | Plan de producción y capacidad | BAI04 | Compara lo programado con lo producido y muestra las máquinas que más horas paran (cuellos de botella). |
| 2 | Control de calidad por lote | BAI04 / APO14 | El análisis de laboratorio se evalúa contra la calibración del cliente. Un lote no conforme queda bloqueado para despacho. |
| 2 | Trazabilidad para exportación | APO14 | Une agricultor, acopio, lote, calidad, pedido y despacho, y emite la ficha en PDF que piden los compradores. |
| 3 | Compras y cuentas por pagar | EDM02 | Órdenes de compra con recepción al inventario, pagos y vencimientos a proveedores. |
| 3 | Cobranza activa | EDM02 | La antigüedad de la cartera (0-30, 31-60, 61-90 y más de 90 días), las alertas de mora y el estado de cuenta por cliente. |
| 3 | Costos y rentabilidad por lote | EDM02 | Costo por kg (cáscara, mano de obra, gastos y repuestos) y margen frente al precio de venta. |
| 4 | Respaldos y pruebas de restauración | APO14 | Exportación de datos críticos y registro de una prueba de restauración cada trimestre. |
| 4 | Calidad de datos | APO14 | Detecta duplicados y registros incompletos, y mantiene el inventario de datos críticos con su responsable. |
| 5 | Cartera de inversiones de TI | EDM02 | Ninguna inversión se aprueba sin caso de negocio; se revisa cada trimestre y al cerrarse se mide el beneficio real. |
| 5 | Tablero de gobierno de TI | Los cuatro | KPI con semáforo, regla de escalamiento y nivel de capacidad de cada proceso. |
| 5 | Actas de la reunión mensual | EDM02 | Acuerdos con responsable, plazo y KPI vinculado, con su seguimiento. |

Quedan fuera del alcance el módulo de seguridad y salud en el trabajo, que se atiende en IncidentApp, y la conexión con SUNAT.

## 3. Indicadores y metas

| Proceso | KPI | Meta | Fuente en el sistema |
| --- | --- | --- | --- |
| BAI04 | Horas de parada al mes | Reducir 30 % frente a la línea base | Paradas de máquina |
| BAI04 | % de mantenimientos preventivos a tiempo | ≥ 90 % | Mantenimiento preventivo (incluye los vencidos sin ejecutar) |
| BAI04 | % de cumplimiento del plan de producción | ≥ 95 % | Plan de producción y lotes aprobados |
| APO14 | % de registros maestros completos | ≥ 95 % | Clientes, agricultores y proveedores |
| APO14 | Grupos de posibles duplicados | 0 | Calidad de datos |
| APO14 | Prueba de restauración verificada en el trimestre | 100 % | Respaldos |
| EDM02 | % de inversiones con caso de negocio | 100 % | Inversiones de TI |
| EDM02 | % de reducción de horas de trabajo manual | ≥ 30 % | Dato manual frente a la línea base |
| BAI02 | % de requisitos cubiertos | ≥ 90 % | Dato manual |

**KGI**: llegar a 90 t mensuales sin aumentar las horas de parada (BAI04); que los datos de clientes, lotes y pedidos sean confiables y recuperables (APO14); que cada sol invertido en TI tenga un beneficio medido (EDM02); y que el sistema cubra lo que piden las áreas (BAI02).

**Semáforo y escalamiento**: verde si se cumple la meta, ámbar con una desviación de hasta 10 % y rojo si es mayor. Si un indicador se desvía más de 10 % dos meses seguidos, se escala a la gerencia general y el acuerdo correctivo se registra en el acta de la reunión mensual.

## 4. Niveles de capacidad

| Proceso | Nivel actual | Meta | Evidencia para subir de nivel |
| --- | --- | --- | --- |
| EDM02 | 1 | 3 | Cartera de inversiones con caso de negocio y revisiones trimestrales registradas |
| APO14 | 1 | 3 | Inventario de datos críticos, respaldos y pruebas de restauración trimestrales |
| BAI04 | 1 | 3 | Plan preventivo ejecutado y medido durante tres meses seguidos |
| BAI02 | 2 | 3 | Requisitos registrados y su cobertura medida cada mes |

El nivel se actualiza desde el tablero, con el evaluador, el revisor y la evidencia.

## 5. Controles en el servidor

Las reglas críticas se validan en la base de datos (Supabase/PostgreSQL), no solo en la pantalla:

- El resultado de calidad lo calcula el servidor, y un trigger impide despachar un lote rechazado.
- Registrar un mantenimiento descuenta los repuestos y reprograma la siguiente fecha en la misma transacción.
- Un pago a un proveedor no puede superar el saldo, y una orden solo se paga después de recibida.
- Una inversión no pasa de «propuesta» sin un caso de negocio de al menos 20 caracteres.
- Una prueba de restauración exitosa debe indicar que los datos se verificaron.
- Cada operación valida el rol del usuario, y las tablas tienen seguridad por filas (RLS) y auditoría en la bitácora.
