BEGIN;

-- La migración 31 asignó TI a todos los perfiles; elimina solo esas asignaciones iniciales automáticas.
DELETE FROM public.perfil_areas AS pa
USING public.areas_empresa AS area
WHERE pa.area_id = area.id
  AND area.codigo = 'TI'
  AND pa.asignado_por IS NULL
  AND pa.creado_en = (SELECT MIN(creado_en) FROM public.perfil_areas)
  AND NOT EXISTS (
    SELECT 1
    FROM public.usuario_roles AS ur
    JOIN public.roles AS rol ON rol.id = ur.rol_id
    WHERE ur.usuario_id = pa.usuario_id
      AND rol.codigo = 'gerente_ti'
  );

COMMIT;
