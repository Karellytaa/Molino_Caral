BEGIN;

WITH areas_por_rol AS (
  SELECT DISTINCT
    ur.usuario_id,
    CASE rol.codigo
      WHEN 'gerente_comercial' THEN 'COMERCIAL'
      WHEN 'gerente_acopio' THEN 'ACOPIO'
      WHEN 'gerente_finanzas' THEN 'FINANZAS'
      WHEN 'gerente_operaciones' THEN 'OPERACIONES'
    END AS area_codigo
  FROM public.usuario_roles AS ur
  JOIN public.roles AS rol ON rol.id = ur.rol_id
  WHERE rol.codigo IN (
    'gerente_comercial',
    'gerente_acopio',
    'gerente_finanzas',
    'gerente_operaciones'
  )
)
INSERT INTO public.perfil_areas (usuario_id, area_id)
SELECT por.usuario_id, area.id
FROM areas_por_rol AS por
JOIN public.areas_empresa AS area ON area.codigo = por.area_codigo
ON CONFLICT (usuario_id, area_id) DO NOTHING;

DELETE FROM public.perfil_areas AS pa
USING public.areas_empresa AS area
WHERE pa.area_id = area.id
  AND area.codigo = 'TI'
  AND EXISTS (
    SELECT 1
    FROM public.usuario_roles AS ur
    JOIN public.roles AS rol ON rol.id = ur.rol_id
    WHERE ur.usuario_id = pa.usuario_id
      AND rol.codigo IN (
        'gerente_comercial',
        'gerente_acopio',
        'gerente_finanzas',
        'gerente_operaciones'
      )
  )
  AND NOT EXISTS (
    SELECT 1
    FROM public.usuario_roles AS ur
    JOIN public.roles AS rol ON rol.id = ur.rol_id
    WHERE ur.usuario_id = pa.usuario_id
      AND rol.codigo = 'gerente_ti'
  );

COMMIT;
