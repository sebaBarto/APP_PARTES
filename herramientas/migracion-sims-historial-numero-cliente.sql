-- Historial de SIMs con N° de cliente (aplicada el 05/12/2026 directo en D1, sat-servicios-db).
-- El Worker no manda el N° de cliente al historial: lo completan estos triggers en la base,
-- así funciona igual sin redeployar el backend. Si algún día el Worker lo manda, el trigger
-- no lo pisa (solo actúa si viene vacío).

ALTER TABLE sims_historial ADD COLUMN numero_cliente TEXT DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_sims_historial_numero_cliente ON sims_historial(numero_cliente);
CREATE INDEX IF NOT EXISTS idx_sims_historial_numero ON sims_historial(numero);

-- Al registrar un movimiento: el cliente donde está instalada la SIM; si no, el cliente
-- por nombre (solo si el nombre es único en la base); si no, el del último movimiento de esa SIM.
CREATE TRIGGER IF NOT EXISTS trg_sims_historial_numero_cliente
AFTER INSERT ON sims_historial
WHEN COALESCE(NEW.numero_cliente, '') = '' AND NEW.accion IN ('usar','alta','reemplazar','editar_instalada','corregir_numero','retirar_de_registro','baja')
BEGIN
  UPDATE sims_historial SET numero_cliente = COALESCE(
    (SELECT numero_cliente FROM sims_instaladas WHERE numero = NEW.numero AND COALESCE(numero_cliente,'') <> '' LIMIT 1),
    (SELECT numero_cliente FROM clientes WHERE nombre = NULLIF(NEW.cliente,'') AND (SELECT COUNT(*) FROM clientes WHERE nombre = NEW.cliente) = 1),
    (SELECT numero_cliente FROM clientes WHERE nombre = NULLIF(NEW.cliente_anterior,'') AND NEW.accion IN ('retirar_de_registro','baja','corregir_numero') AND (SELECT COUNT(*) FROM clientes WHERE nombre = NEW.cliente_anterior) = 1),
    (SELECT h.numero_cliente FROM sims_historial h WHERE h.numero = NEW.numero AND h.id < NEW.id AND COALESCE(h.numero_cliente,'') <> '' ORDER BY h.id DESC LIMIT 1),
    ''
  ) WHERE id = NEW.id;
END;

-- Cuando la SIM queda instalada (o se corrige a qué cliente está), el último movimiento de
-- instalación de esa SIM toma ese cliente: es el dato más seguro.
CREATE TRIGGER IF NOT EXISTS trg_sims_instaladas_historial_ins
AFTER INSERT ON sims_instaladas
WHEN COALESCE(NEW.numero_cliente, '') <> ''
BEGIN
  UPDATE sims_historial SET numero_cliente = NEW.numero_cliente
  WHERE id = (SELECT MAX(id) FROM sims_historial WHERE numero = NEW.numero AND accion IN ('usar','alta','reemplazar','editar_instalada','corregir_numero'));
END;
CREATE TRIGGER IF NOT EXISTS trg_sims_instaladas_historial_upd
AFTER UPDATE OF numero_cliente, numero ON sims_instaladas
WHEN COALESCE(NEW.numero_cliente, '') <> ''
BEGIN
  UPDATE sims_historial SET numero_cliente = NEW.numero_cliente
  WHERE id = (SELECT MAX(id) FROM sims_historial WHERE numero = NEW.numero AND accion IN ('usar','alta','reemplazar','editar_instalada','corregir_numero'));
END;
