ALTER TABLE public.inc_notificaciones
  ADD COLUMN IF NOT EXISTS leido BOOLEAN NOT NULL DEFAULT FALSE;

GRANT UPDATE (leido) ON TABLE public.inc_notificaciones TO authenticated;

DROP POLICY IF EXISTS inc_notificaciones_update_leido ON public.inc_notificaciones;
CREATE POLICY inc_notificaciones_update_leido
  ON public.inc_notificaciones FOR UPDATE TO authenticated
  USING (usuario_id = auth.uid())
  WITH CHECK (usuario_id = auth.uid());
