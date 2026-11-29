CREATE OR REPLACE FUNCTION invoice_inalterable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Solo durante el reinicio del restaurante y para registros de preproducción pendientes.
    IF OLD."tenantId" = current_setting('norapp.reset_test_tenant', true)
       AND OLD."environment" = 'PRUEBAS'
       AND OLD."aeatStatus" = 'PENDIENTE_ENVIO'
       AND OLD."aeatResponse" IS NULL THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'VeriFactu: los registros de facturación no se pueden borrar';
  END IF;
  IF (to_jsonb(NEW) - 'aeatStatus' - 'aeatResponse') IS DISTINCT FROM (to_jsonb(OLD) - 'aeatStatus' - 'aeatResponse') THEN
    RAISE EXCEPTION 'VeriFactu: los registros de facturación no se pueden modificar';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
