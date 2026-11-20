-- Producción por etapas (v2): vista de saldos y triggers de integridad (ADR 0030 a 0037, enmendados
-- por la ADR 0038). Migración escrita a mano (`drizzle-kit generate --custom`): drizzle-kit no
-- gestiona vistas ni triggers (ADR 0006).
--
-- Mensajes de RAISE: las reglas de negocio usan el CÓDIGO de error de la API tal cual
-- (`CONSERVACION_ETAPA`, `ORDEN_CERRADA`…); `apps/worker/src/dominio/errores-d1.ts` traduce un
-- mensaje que es un código conocido a ese código. Las protecciones de inmutabilidad usan un texto
-- descriptivo (→ `CONFLICTO`). El servidor comprueba todo antes de escribir para responder con un
-- código claro; estos triggers son la defensa en profundidad (una carrera nunca deja datos
-- inconsistentes: el batch entero se revierte).
--
-- Columnas técnicas: `updated_at` y `escritura_id` (ADR 0028) pueden cambiar en cualquier UPDATE;
-- ningún trigger las protege.

-- ---------------------------------------------------------------------------------------------
-- Vista de saldos por orden y etapa (ADR 0030; AR-02)
-- ---------------------------------------------------------------------------------------------
-- entradas: la cantidad de la orden en el primer paso; si no, las buenas de la etapa anterior.
-- detenidas: novedades pendientes, aprobadas y rechazadas; una rechazada deja de contar cuando ya
-- existe la novedad que la corrige (AR-02: así el batch de corrección inserta primero la nueva y
-- después pasa la vieja a `corregida` sin contar dos veces). Las corregidas no cuentan.
-- en_proceso = entradas − buenas − detenidas (nunca negativo: triggers de conservación).
CREATE VIEW stage_balance AS
SELECT
  e.order_id AS order_id,
  e.etapa AS etapa,
  e.posicion AS posicion,
  e.entradas AS entradas,
  e.buenas AS buenas,
  e.detenidas AS detenidas,
  e.entradas - e.buenas - e.detenidas AS en_proceso
FROM (
  SELECT
    o.id AS order_id,
    s.etapa AS etapa,
    s.posicion AS posicion,
    CASE
      WHEN s.anterior IS NULL THEN o.cantidad
      ELSE COALESCE(
        (SELECT sum(r.buenas) FROM stage_reports AS r
         WHERE r.order_id = o.id AND r.etapa = s.anterior),
        0
      )
    END AS entradas,
    COALESCE(
      (SELECT sum(r.buenas) FROM stage_reports AS r WHERE r.order_id = o.id AND r.etapa = s.etapa),
      0
    ) AS buenas,
    COALESCE(
      (SELECT sum(i.cantidad) FROM stage_incidents AS i
       WHERE i.order_id = o.id AND i.etapa = s.etapa
         AND (
           i.estado IN ('pendiente', 'aprobada')
           OR (i.estado = 'rechazada'
               AND NOT EXISTS (SELECT 1 FROM stage_incidents AS c WHERE c.corrige_a = i.id))
         )),
      0
    ) AS detenidas
  FROM mfg_orders AS o
  JOIN route_steps AS s ON s.ruta = o.ruta
) AS e;
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------
-- Nada se borra (ADR 0030)
-- ---------------------------------------------------------------------------------------------
CREATE TRIGGER route_steps_no_delete
BEFORE DELETE ON route_steps
BEGIN
  SELECT RAISE(ABORT, 'route_steps no admite DELETE: es un catálogo fijo');
END;
--> statement-breakpoint
CREATE TRIGGER products_no_delete
BEFORE DELETE ON products
BEGIN
  SELECT RAISE(ABORT, 'products no admite DELETE: se usan estados');
END;
--> statement-breakpoint
CREATE TRIGGER incident_types_no_delete
BEFORE DELETE ON incident_types
BEGIN
  SELECT RAISE(ABORT, 'incident_types no admite DELETE: se usan estados');
END;
--> statement-breakpoint
CREATE TRIGGER mfg_orders_no_delete
BEFORE DELETE ON mfg_orders
BEGIN
  SELECT RAISE(ABORT, 'mfg_orders no admite DELETE: se usan estados');
END;
--> statement-breakpoint
CREATE TRIGGER stage_reports_no_delete
BEFORE DELETE ON stage_reports
BEGIN
  SELECT RAISE(ABORT, 'stage_reports no admite DELETE: se corrige con una corrección');
END;
--> statement-breakpoint
CREATE TRIGGER stage_incidents_no_delete
BEFORE DELETE ON stage_incidents
BEGIN
  SELECT RAISE(ABORT, 'stage_incidents no admite DELETE: se usan estados');
END;
--> statement-breakpoint
CREATE TRIGGER incident_photos_no_delete
BEFORE DELETE ON incident_photos
BEGIN
  SELECT RAISE(ABORT, 'incident_photos no admite DELETE: se usan estados');
END;
--> statement-breakpoint
CREATE TRIGGER purchase_orders_no_delete
BEFORE DELETE ON purchase_orders
BEGIN
  SELECT RAISE(ABORT, 'purchase_orders no admite DELETE: se usan estados');
END;
--> statement-breakpoint
CREATE TRIGGER purchase_order_lines_no_delete
BEFORE DELETE ON purchase_order_lines
BEGIN
  SELECT RAISE(ABORT, 'purchase_order_lines no admite DELETE: se corrige con una corrección');
END;
--> statement-breakpoint
CREATE TRIGGER po_allocations_no_delete
BEFORE DELETE ON po_allocations
BEGIN
  SELECT RAISE(ABORT, 'po_allocations no admite DELETE: se corrige a 0');
END;
--> statement-breakpoint
CREATE TRIGGER corrections_no_delete
BEFORE DELETE ON corrections
BEGIN
  SELECT RAISE(ABORT, 'corrections no admite DELETE: es un registro de auditoría');
END;
--> statement-breakpoint
CREATE TRIGGER import_batches_no_delete
BEFORE DELETE ON import_batches
BEGIN
  SELECT RAISE(ABORT, 'import_batches no admite DELETE: se usan estados');
END;
--> statement-breakpoint
CREATE TRIGGER import_rows_no_delete
BEFORE DELETE ON import_rows
BEGIN
  SELECT RAISE(ABORT, 'import_rows no admite DELETE: se usan estados');
END;
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------
-- Catálogo de rutas: fijo (lo llena la 0011)
-- ---------------------------------------------------------------------------------------------
CREATE TRIGGER route_steps_no_insert
BEFORE INSERT ON route_steps
BEGIN
  SELECT RAISE(ABORT, 'route_steps es un catálogo fijo: se cambia con una migración');
END;
--> statement-breakpoint
CREATE TRIGGER route_steps_no_update
BEFORE UPDATE ON route_steps
BEGIN
  SELECT RAISE(ABORT, 'route_steps es un catálogo fijo: se cambia con una migración');
END;
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------
-- Productos y tipos de novedad: concurrencia optimista y datos fijos
-- ---------------------------------------------------------------------------------------------
CREATE TRIGGER products_version
BEFORE UPDATE ON products
WHEN NEW.version IS NOT OLD.version + 1
BEGIN
  SELECT RAISE(ABORT, 'todo cambio de un producto debe incrementar version en 1');
END;
--> statement-breakpoint
CREATE TRIGGER products_inmutables
BEFORE UPDATE ON products
WHEN NEW.id IS NOT OLD.id
  OR NEW.creado_por IS NOT OLD.creado_por
  OR NEW.created_at IS NOT OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'el id, el creador y la fecha de creación de un producto no cambian');
END;
--> statement-breakpoint
CREATE TRIGGER incident_types_version
BEFORE UPDATE ON incident_types
WHEN NEW.version IS NOT OLD.version + 1
BEGIN
  SELECT RAISE(ABORT, 'todo cambio de un tipo de novedad debe incrementar version en 1');
END;
--> statement-breakpoint
CREATE TRIGGER incident_types_inmutables
BEFORE UPDATE ON incident_types
WHEN NEW.id IS NOT OLD.id
  OR NEW.sistema IS NOT OLD.sistema
  OR NEW.creado_por IS NOT OLD.creado_por
  OR NEW.created_at IS NOT OLD.created_at
  OR (OLD.sistema = 1 AND (
    NEW.nombre IS NOT OLD.nombre
    OR NEW.nombre_normalizado IS NOT OLD.nombre_normalizado
    OR NEW.exige_foto IS NOT OLD.exige_foto
    OR NEW.activo IS NOT 1
  ))
BEGIN
  SELECT RAISE(ABORT, 'el tipo de novedad del sistema no se modifica');
END;
--> statement-breakpoint
-- El tipo de sistema lo siembra la 0011: nadie crea otro.
CREATE TRIGGER incident_types_insercion_valida
BEFORE INSERT ON incident_types
WHEN NEW.sistema IS NOT 0 OR NEW.version IS NOT 1
BEGIN
  SELECT RAISE(ABORT, 'un tipo de novedad nuevo no es de sistema y nace con version 1');
END;
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------
-- Órdenes de producción (ADR 0030, 0033, 0036; AR-08)
-- ---------------------------------------------------------------------------------------------
-- Inserción: nace abierta y con version 1. Una raíz copia el producto tal como está; una suborden
-- nace de una novedad APROBADA de su padre (en el mismo batch), con su cantidad, la misma raíz y la
-- copia del producto y la fecha de entrega del padre.
CREATE TRIGGER mfg_orders_insercion_valida
BEFORE INSERT ON mfg_orders
BEGIN
  SELECT RAISE(ABORT, 'una orden de producción nace abierta y con version 1')
  WHERE NEW.estado IS NOT 'abierta' OR NEW.version IS NOT 1 OR NEW.correccion_id IS NOT NULL;
  SELECT RAISE(ABORT, 'la copia del producto de la orden no coincide con el producto')
  WHERE NEW.parent_id IS NULL AND NOT EXISTS (
    SELECT 1 FROM products AS p
    WHERE p.id = NEW.product_id
      AND p.codigo IS NEW.producto_codigo
      AND p.cliente IS NEW.producto_cliente
      AND p.descripcion IS NEW.producto_descripcion
      AND p.material IS NEW.producto_material
      AND p.peso_kg IS NEW.producto_peso_kg
  );
  SELECT RAISE(ABORT, 'SUBORDEN_INVALIDA')
  WHERE NEW.parent_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM mfg_orders AS padre
    JOIN stage_incidents AS i ON i.id = NEW.origen_novedad_id
    WHERE padre.id = NEW.parent_id
      AND padre.estado = 'abierta'
      AND padre.raiz_id = NEW.raiz_id
      AND padre.product_id = NEW.product_id
      AND padre.producto_codigo IS NEW.producto_codigo
      AND padre.producto_cliente IS NEW.producto_cliente
      AND padre.producto_descripcion IS NEW.producto_descripcion
      AND padre.producto_material IS NEW.producto_material
      AND padre.producto_peso_kg IS NEW.producto_peso_kg
      AND padre.fecha_entrega = NEW.fecha_entrega
      AND i.order_id = padre.id
      AND i.estado = 'aprobada'
      AND i.cantidad = NEW.cantidad
  );
END;
--> statement-breakpoint
CREATE TRIGGER mfg_orders_version
BEFORE UPDATE ON mfg_orders
WHEN NEW.version IS NOT OLD.version + 1
BEGIN
  SELECT RAISE(ABORT, 'todo cambio de una orden de producción debe incrementar version en 1');
END;
--> statement-breakpoint
-- Ruta, producto, copia del producto, árbol y autoría: fijos (ADR 0030, 0032).
CREATE TRIGGER mfg_orders_inmutables
BEFORE UPDATE ON mfg_orders
WHEN NEW.id IS NOT OLD.id
  OR NEW.codigo IS NOT OLD.codigo
  OR NEW.product_id IS NOT OLD.product_id
  OR NEW.producto_codigo IS NOT OLD.producto_codigo
  OR NEW.producto_cliente IS NOT OLD.producto_cliente
  OR NEW.producto_descripcion IS NOT OLD.producto_descripcion
  OR NEW.producto_material IS NOT OLD.producto_material
  OR NEW.producto_peso_kg IS NOT OLD.producto_peso_kg
  OR NEW.ruta IS NOT OLD.ruta
  OR NEW.parent_id IS NOT OLD.parent_id
  OR NEW.raiz_id IS NOT OLD.raiz_id
  OR NEW.origen_novedad_id IS NOT OLD.origen_novedad_id
  OR NEW.creada_por IS NOT OLD.creada_por
  OR NEW.created_at IS NOT OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'los datos fijos de una orden de producción no cambian');
END;
--> statement-breakpoint
-- Cerrada es terminal (ADR 0036): ni cantidad, ni fecha de entrega, ni estado.
CREATE TRIGGER mfg_orders_cerrada_terminal
BEFORE UPDATE ON mfg_orders
WHEN OLD.estado = 'cerrada'
BEGIN
  SELECT RAISE(ABORT, 'ORDEN_CERRADA');
END;
--> statement-breakpoint
-- Cierre (ADR 0036): completa (cantidad = recibidas + piezas de novedades aprobadas, sin novedades
-- pendientes ni rechazadas) y todas sus subórdenes directas cerradas.
CREATE TRIGGER mfg_orders_cierre
BEFORE UPDATE OF estado ON mfg_orders
WHEN NEW.estado IS NOT OLD.estado
BEGIN
  SELECT RAISE(ABORT, 'transición de estado de orden de producción no permitida')
  WHERE NOT (OLD.estado = 'abierta' AND NEW.estado = 'cerrada');
  SELECT RAISE(ABORT, 'ORDEN_INCOMPLETA')
  WHERE NEW.cantidad IS NOT (
      COALESCE((SELECT sum(r.buenas) FROM stage_reports AS r
                WHERE r.order_id = OLD.id AND r.etapa = 'recepcion'), 0)
      + COALESCE((SELECT sum(i.cantidad) FROM stage_incidents AS i
                  WHERE i.order_id = OLD.id AND i.estado = 'aprobada'), 0)
    )
    OR EXISTS (SELECT 1 FROM stage_incidents AS i
               WHERE i.order_id = OLD.id AND i.estado IN ('pendiente', 'rechazada'))
    OR EXISTS (SELECT 1 FROM mfg_orders AS h WHERE h.parent_id = OLD.id AND h.estado <> 'cerrada')
    -- Revisión de esquema E-01: una novedad aprobada con piezas debe tener su suborden; sin ella el
    -- cierre contaría como repuestas unas piezas que nadie repone.
    OR EXISTS (
      SELECT 1 FROM stage_incidents AS i
      WHERE i.order_id = OLD.id AND i.estado = 'aprobada' AND i.cantidad > 0
        AND NOT EXISTS (SELECT 1 FROM mfg_orders AS h WHERE h.origen_novedad_id = i.id)
    );
END;
--> statement-breakpoint
-- `cantidad` y `fecha_entrega` solo cambian por la corrección recién insertada (AR-06): la última de
-- esta orden, distinta de la anterior, con el valor anterior y el nuevo exactos.
CREATE TRIGGER mfg_orders_corregibles
BEFORE UPDATE ON mfg_orders
WHEN NEW.cantidad IS NOT OLD.cantidad
  OR NEW.fecha_entrega IS NOT OLD.fecha_entrega
  OR NEW.correccion_id IS NOT OLD.correccion_id
BEGIN
  SELECT RAISE(ABORT, 'la cantidad y la fecha de entrega de una orden solo cambian por corrección')
  WHERE NEW.correccion_id IS OLD.correccion_id
    OR NOT EXISTS (
      SELECT 1 FROM corrections AS c
      WHERE c.id = NEW.correccion_id
        AND c.entidad = 'mfg_orders'
        AND c.entidad_id = OLD.id
        AND NOT EXISTS (
          SELECT 1 FROM corrections AS c2
          WHERE c2.entidad = 'mfg_orders' AND c2.entidad_id = OLD.id AND c2.rowid > c.rowid
        )
        AND (
          (c.campo = 'cantidad'
            AND c.valor_anterior = CAST(OLD.cantidad AS TEXT)
            AND c.valor_nuevo = CAST(NEW.cantidad AS TEXT)
            AND NEW.fecha_entrega IS OLD.fecha_entrega)
          OR (c.campo = 'fecha_entrega'
            AND c.valor_anterior = OLD.fecha_entrega
            AND c.valor_nuevo = NEW.fecha_entrega
            AND NEW.cantidad IS OLD.cantidad)
        )
    );
END;
--> statement-breakpoint
-- Conservación (ADR 0030, invariantes 1 y 2) al cambiar la cantidad de la orden.
CREATE TRIGGER mfg_orders_conservacion
AFTER UPDATE OF cantidad ON mfg_orders
WHEN EXISTS (
  SELECT 1 FROM stage_balance AS b WHERE b.order_id = NEW.id AND b.en_proceso < 0
)
BEGIN
  SELECT RAISE(ABORT, 'CONSERVACION_ETAPA');
END;
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------
-- Reportes de etapa (ADR 0032; AR-03 y AR-10)
-- ---------------------------------------------------------------------------------------------
-- Inserción: id del cliente válido, orden abierta, etapa de su ruta, `inicio` solo con entradas
-- (R5) y `avance` de una etapa productiva solo después de su `inicio`. La recepción no tiene
-- `inicio`. `fin` es declarativo: nunca rechaza el reporte (AR-03).
CREATE TRIGGER stage_reports_insercion_valida
BEFORE INSERT ON stage_reports
BEGIN
  SELECT RAISE(ABORT, 'id de reporte de etapa no es un UUID en minúsculas')
  WHERE length(NEW.id) <> 36 OR NEW.id GLOB '*[^0-9a-f-]*';
  SELECT RAISE(ABORT, 'un reporte de etapa nace sin corrección')
  WHERE NEW.correccion_id IS NOT NULL;
  SELECT RAISE(ABORT, 'ORDEN_CERRADA')
  WHERE (SELECT o.estado FROM mfg_orders AS o WHERE o.id = NEW.order_id) IS NOT 'abierta';
  SELECT RAISE(ABORT, 'ETAPA_FUERA_DE_RUTA')
  WHERE NOT EXISTS (
    SELECT 1 FROM mfg_orders AS o JOIN route_steps AS s ON s.ruta = o.ruta
    WHERE o.id = NEW.order_id AND s.etapa = NEW.etapa
  );
  SELECT RAISE(ABORT, 'ETAPA_SIN_ENTRADAS')
  WHERE NEW.tipo = 'inicio' AND COALESCE((
    SELECT b.entradas FROM stage_balance AS b WHERE b.order_id = NEW.order_id AND b.etapa = NEW.etapa
  ), 0) <= 0;
  SELECT RAISE(ABORT, 'ETAPA_NO_INICIADA')
  WHERE NEW.tipo = 'avance' AND NEW.etapa <> 'recepcion' AND NOT EXISTS (
    SELECT 1 FROM stage_reports AS r
    WHERE r.order_id = NEW.order_id AND r.etapa = NEW.etapa AND r.tipo = 'inicio'
  );
END;
--> statement-breakpoint
CREATE TRIGGER stage_reports_conservacion_insert
AFTER INSERT ON stage_reports
WHEN EXISTS (
  SELECT 1 FROM stage_balance AS b WHERE b.order_id = NEW.order_id AND b.en_proceso < 0
)
BEGIN
  SELECT RAISE(ABORT, 'CONSERVACION_ETAPA');
END;
--> statement-breakpoint
-- Inmutable salvo `buenas` por la corrección recién insertada (AR-06), con la orden abierta.
CREATE TRIGGER stage_reports_inmutable
BEFORE UPDATE ON stage_reports
BEGIN
  SELECT RAISE(ABORT, 'un reporte de etapa es inmutable')
  WHERE NEW.id IS NOT OLD.id
    OR NEW.order_id IS NOT OLD.order_id
    OR NEW.etapa IS NOT OLD.etapa
    OR NEW.tipo IS NOT OLD.tipo
    OR NEW.fin IS NOT OLD.fin
    OR NEW.reportado_por IS NOT OLD.reportado_por
    OR NEW.client_created_at IS NOT OLD.client_created_at
    OR NEW.server_received_at IS NOT OLD.server_received_at
    OR NEW.created_at IS NOT OLD.created_at;
  SELECT RAISE(ABORT, 'las buenas de un reporte de etapa solo cambian por corrección')
  WHERE (NEW.buenas IS NOT OLD.buenas OR NEW.correccion_id IS NOT OLD.correccion_id)
    AND (
      NEW.correccion_id IS OLD.correccion_id
      OR NOT EXISTS (
        SELECT 1 FROM corrections AS c
        WHERE c.id = NEW.correccion_id
          AND c.entidad = 'stage_reports'
          AND c.entidad_id = OLD.id
          AND c.campo = 'buenas'
          AND c.valor_anterior = CAST(OLD.buenas AS TEXT)
          AND c.valor_nuevo = CAST(NEW.buenas AS TEXT)
          AND NOT EXISTS (
            SELECT 1 FROM corrections AS c2
            WHERE c2.entidad = 'stage_reports' AND c2.entidad_id = OLD.id AND c2.rowid > c.rowid
          )
      )
    );
  SELECT RAISE(ABORT, 'ORDEN_CERRADA')
  WHERE (SELECT o.estado FROM mfg_orders AS o WHERE o.id = OLD.order_id) IS NOT 'abierta';
END;
--> statement-breakpoint
-- Conservación en todas las etapas de la orden y, en la recepción, asignado ≤ recibido (AR-07).
CREATE TRIGGER stage_reports_conservacion_update
AFTER UPDATE OF buenas ON stage_reports
BEGIN
  SELECT RAISE(ABORT, 'CONSERVACION_ETAPA')
  WHERE EXISTS (
    SELECT 1 FROM stage_balance AS b WHERE b.order_id = NEW.order_id AND b.en_proceso < 0
  );
  SELECT RAISE(ABORT, 'ASIGNACION_EXCEDE_RECIBIDO')
  WHERE NEW.etapa = 'recepcion'
    AND COALESCE((SELECT sum(a.cantidad) FROM po_allocations AS a WHERE a.order_id = NEW.order_id), 0)
      > COALESCE((SELECT sum(r.buenas) FROM stage_reports AS r
                  WHERE r.order_id = NEW.order_id AND r.etapa = 'recepcion'), 0);
END;
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------
-- Novedades de etapa (ADR 0033; AR-02, AR-09, AR-10)
-- ---------------------------------------------------------------------------------------------
-- Inserción: id del cliente válido, nace pendiente y sin decisión, orden abierta, etapa de su ruta;
-- el tipo de sistema solo en la recepción; una corrección apunta a una novedad RECHAZADA de la
-- misma orden y etapa, del mismo autor. Un tipo desactivado se acepta (AR-10).
CREATE TRIGGER stage_incidents_insercion_valida
BEFORE INSERT ON stage_incidents
BEGIN
  SELECT RAISE(ABORT, 'id de novedad de etapa no es un UUID en minúsculas')
  WHERE length(NEW.id) <> 36 OR NEW.id GLOB '*[^0-9a-f-]*';
  SELECT RAISE(ABORT, 'una novedad de etapa nace pendiente, sin decisión y con version 1')
  WHERE NEW.estado IS NOT 'pendiente' OR NEW.version IS NOT 1 OR NEW.correccion_id IS NOT NULL;
  SELECT RAISE(ABORT, 'ORDEN_CERRADA')
  WHERE (SELECT o.estado FROM mfg_orders AS o WHERE o.id = NEW.order_id) IS NOT 'abierta';
  SELECT RAISE(ABORT, 'ETAPA_FUERA_DE_RUTA')
  WHERE NOT EXISTS (
    SELECT 1 FROM mfg_orders AS o JOIN route_steps AS s ON s.ruta = o.ruta
    WHERE o.id = NEW.order_id AND s.etapa = NEW.etapa
  );
  SELECT RAISE(ABORT, 'el tipo de novedad del sistema solo se usa en la recepción')
  WHERE NEW.etapa <> 'recepcion'
    AND (SELECT t.sistema FROM incident_types AS t WHERE t.id = NEW.tipo_id) = 1;
  SELECT RAISE(ABORT, 'NOVEDAD_NO_RECHAZADA')
  WHERE NEW.corrige_a IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM stage_incidents AS v
    WHERE v.id = NEW.corrige_a
      AND v.estado = 'rechazada'
      AND v.order_id = NEW.order_id
      AND v.etapa = NEW.etapa
      AND v.reportado_por = NEW.reportado_por
  );
END;
--> statement-breakpoint
CREATE TRIGGER stage_incidents_conservacion_insert
AFTER INSERT ON stage_incidents
WHEN EXISTS (
  SELECT 1 FROM stage_balance AS b WHERE b.order_id = NEW.order_id AND b.en_proceso < 0
)
BEGIN
  SELECT RAISE(ABORT, 'CONSERVACION_ETAPA');
END;
--> statement-breakpoint
CREATE TRIGGER stage_incidents_version
BEFORE UPDATE ON stage_incidents
WHEN NEW.version IS NOT OLD.version + 1
BEGIN
  SELECT RAISE(ABORT, 'todo cambio de una novedad de etapa debe incrementar version en 1');
END;
--> statement-breakpoint
CREATE TRIGGER stage_incidents_inmutables
BEFORE UPDATE ON stage_incidents
WHEN NEW.id IS NOT OLD.id
  OR NEW.order_id IS NOT OLD.order_id
  OR NEW.etapa IS NOT OLD.etapa
  OR NEW.tipo_id IS NOT OLD.tipo_id
  OR NEW.descripcion IS NOT OLD.descripcion
  OR NEW.corrige_a IS NOT OLD.corrige_a
  OR NEW.reportado_por IS NOT OLD.reportado_por
  OR NEW.client_created_at IS NOT OLD.client_created_at
  OR NEW.server_received_at IS NOT OLD.server_received_at
  OR NEW.created_at IS NOT OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'los datos reportados de una novedad de etapa no cambian');
END;
--> statement-breakpoint
-- Con la orden cerrada, nada cambia.
CREATE TRIGGER stage_incidents_orden_cerrada
BEFORE UPDATE ON stage_incidents
WHEN (SELECT o.estado FROM mfg_orders AS o WHERE o.id = OLD.order_id) IS NOT 'abierta'
BEGIN
  SELECT RAISE(ABORT, 'ORDEN_CERRADA');
END;
--> statement-breakpoint
-- La decisión solo se fija al salir de `pendiente` y después no cambia (ADR 0033).
CREATE TRIGGER stage_incidents_decision_inmutable
BEFORE UPDATE ON stage_incidents
WHEN OLD.estado <> 'pendiente' AND (
  NEW.decidida_por IS NOT OLD.decidida_por
  OR NEW.decidida_at IS NOT OLD.decidida_at
  OR NEW.motivo_decision IS NOT OLD.motivo_decision
  OR NEW.reponer_desde_inicio IS NOT OLD.reponer_desde_inicio
)
BEGIN
  SELECT RAISE(ABORT, 'la decisión de una novedad no cambia');
END;
--> statement-breakpoint
-- Transiciones (ADR 0033; AR-02 y AR-09):
--   pendiente → aprobada | rechazada (decide un admin activo que no la reportó);
--   rechazada → corregida, si ya existe la novedad que la corrige (AR-02) o por la corrección del
--   admin recién insertada, que además deja la cantidad en 0 (AR-09).
CREATE TRIGGER stage_incidents_transicion
BEFORE UPDATE OF estado ON stage_incidents
WHEN NEW.estado IS NOT OLD.estado
BEGIN
  SELECT RAISE(ABORT, 'NOVEDAD_NO_PENDIENTE')
  WHERE NEW.estado IN ('aprobada', 'rechazada') AND OLD.estado <> 'pendiente';
  SELECT RAISE(ABORT, 'NOVEDAD_NO_RECHAZADA')
  WHERE NEW.estado = 'corregida' AND OLD.estado <> 'rechazada';
  SELECT RAISE(ABORT, 'transición de novedad de etapa no permitida')
  WHERE NEW.estado = 'pendiente';
  SELECT RAISE(ABORT, 'AUTOAPROBACION')
  WHERE NEW.estado IN ('aprobada', 'rechazada') AND NEW.decidida_por IS OLD.reportado_por;
  SELECT RAISE(ABORT, 'PERMISO_DENEGADO')
  WHERE NEW.estado IN ('aprobada', 'rechazada') AND NOT EXISTS (
    SELECT 1 FROM users AS u WHERE u.id = NEW.decidida_por AND u.rol = 'admin' AND u.activo = 1
  );
  SELECT RAISE(ABORT, 'una novedad rechazada se corrige con una nueva novedad o por corrección')
  WHERE NEW.estado = 'corregida'
    AND NOT EXISTS (SELECT 1 FROM stage_incidents AS c WHERE c.corrige_a = OLD.id)
    AND NOT (
      NEW.correccion_id IS NOT OLD.correccion_id
      AND NEW.cantidad = 0
      AND EXISTS (
        SELECT 1 FROM corrections AS c
        WHERE c.id = NEW.correccion_id
          AND c.entidad = 'stage_incidents'
          AND c.entidad_id = OLD.id
          AND c.campo = 'estado'
          AND c.valor_anterior = 'rechazada'
          AND c.valor_nuevo = 'corregida'
      )
    );
END;
--> statement-breakpoint
-- `cantidad` (y `correccion_id`) solo cambian por la corrección recién insertada (AR-06): de
-- cantidad, con la novedad pendiente o rechazada, o de estado (AR-09), que la deja en 0.
CREATE TRIGGER stage_incidents_corregibles
BEFORE UPDATE ON stage_incidents
WHEN NEW.cantidad IS NOT OLD.cantidad OR NEW.correccion_id IS NOT OLD.correccion_id
BEGIN
  SELECT RAISE(ABORT, 'la cantidad de una novedad solo cambia por corrección')
  WHERE NEW.correccion_id IS OLD.correccion_id
    OR NOT EXISTS (
      SELECT 1 FROM corrections AS c
      WHERE c.id = NEW.correccion_id
        AND c.entidad = 'stage_incidents'
        AND c.entidad_id = OLD.id
        AND NOT EXISTS (
          SELECT 1 FROM corrections AS c2
          WHERE c2.entidad = 'stage_incidents' AND c2.entidad_id = OLD.id AND c2.rowid > c.rowid
        )
        AND (
          (c.campo = 'cantidad'
            AND OLD.estado IN ('pendiente', 'rechazada')
            AND NEW.estado IS OLD.estado
            AND c.valor_anterior = CAST(OLD.cantidad AS TEXT)
            AND c.valor_nuevo = CAST(NEW.cantidad AS TEXT))
          OR (c.campo = 'estado' AND NEW.estado = 'corregida' AND NEW.cantidad = 0)
        )
    );
END;
--> statement-breakpoint
-- Conservación y, en la recepción, asignado ≤ recibido (AR-07).
CREATE TRIGGER stage_incidents_conservacion_update
AFTER UPDATE OF cantidad, estado ON stage_incidents
BEGIN
  SELECT RAISE(ABORT, 'CONSERVACION_ETAPA')
  WHERE EXISTS (
    SELECT 1 FROM stage_balance AS b WHERE b.order_id = NEW.order_id AND b.en_proceso < 0
  );
  SELECT RAISE(ABORT, 'ASIGNACION_EXCEDE_RECIBIDO')
  WHERE NEW.etapa = 'recepcion'
    AND COALESCE((SELECT sum(a.cantidad) FROM po_allocations AS a WHERE a.order_id = NEW.order_id), 0)
      > COALESCE((SELECT sum(r.buenas) FROM stage_reports AS r
                  WHERE r.order_id = NEW.order_id AND r.etapa = 'recepcion'), 0);
END;
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------
-- Fotos de las novedades de etapa (mismo contrato que `evidences`)
-- ---------------------------------------------------------------------------------------------
CREATE TRIGGER incident_photos_insercion_valida
BEFORE INSERT ON incident_photos
WHEN NEW.subido IS NOT 0 OR NEW.subido_at IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'una foto de novedad nace sin subir');
END;
--> statement-breakpoint
CREATE TRIGGER incident_photos_inmutable
BEFORE UPDATE ON incident_photos
WHEN OLD.subido <> 0
  OR NEW.subido <> 1
  OR NEW.id IS NOT OLD.id
  OR NEW.incident_id IS NOT OLD.incident_id
  OR NEW.storage_key IS NOT OLD.storage_key
  OR NEW.mime IS NOT OLD.mime
  OR NEW.tamano_bytes IS NOT OLD.tamano_bytes
  OR NEW.sha256 IS NOT OLD.sha256
  OR NEW.created_at IS NOT OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'una foto de novedad solo admite marcarse como subida');
END;
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------
-- Órdenes de compra, líneas y asignaciones (ADR 0037; AR-07)
-- ---------------------------------------------------------------------------------------------
CREATE TRIGGER purchase_orders_insercion_valida
BEFORE INSERT ON purchase_orders
WHEN NEW.pdf_subido IS NOT 0 OR NEW.pdf_subido_at IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'el PDF de una orden de compra nace sin subir');
END;
--> statement-breakpoint
-- Datos fijos; el PDF se declara una vez (NULL → valores) y se marca subido una vez (0 → 1).
CREATE TRIGGER purchase_orders_inmutable
BEFORE UPDATE ON purchase_orders
WHEN NEW.id IS NOT OLD.id
  OR NEW.numero IS NOT OLD.numero
  OR NEW.cliente IS NOT OLD.cliente
  OR NEW.fecha IS NOT OLD.fecha
  OR NEW.fecha_envio IS NOT OLD.fecha_envio
  OR NEW.observaciones IS NOT OLD.observaciones
  OR NEW.creada_por IS NOT OLD.creada_por
  OR NEW.created_at IS NOT OLD.created_at
  OR (OLD.pdf_storage_key IS NOT NULL AND (
    NEW.pdf_storage_key IS NOT OLD.pdf_storage_key
    OR NEW.pdf_tamano_bytes IS NOT OLD.pdf_tamano_bytes
    OR NEW.pdf_sha256 IS NOT OLD.pdf_sha256
  ))
  OR (OLD.pdf_subido = 1 AND (NEW.pdf_subido IS NOT 1 OR NEW.pdf_subido_at IS NOT OLD.pdf_subido_at))
BEGIN
  SELECT RAISE(ABORT, 'una orden de compra solo admite declarar y marcar subido su PDF');
END;
--> statement-breakpoint
CREATE TRIGGER purchase_order_lines_insercion_valida
BEFORE INSERT ON purchase_order_lines
WHEN NEW.correccion_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'una línea de orden de compra nace sin corrección');
END;
--> statement-breakpoint
CREATE TRIGGER purchase_order_lines_inmutable
BEFORE UPDATE ON purchase_order_lines
BEGIN
  SELECT RAISE(ABORT, 'una línea de orden de compra es inmutable')
  WHERE NEW.id IS NOT OLD.id
    OR NEW.purchase_order_id IS NOT OLD.purchase_order_id
    OR NEW.product_id IS NOT OLD.product_id
    OR NEW.descripcion IS NOT OLD.descripcion
    OR NEW.unidad IS NOT OLD.unidad
    OR NEW.precio_unitario IS NOT OLD.precio_unitario
    OR NEW.created_at IS NOT OLD.created_at;
  SELECT RAISE(ABORT, 'la cantidad de una línea solo cambia por corrección')
  WHERE (NEW.cantidad IS NOT OLD.cantidad OR NEW.correccion_id IS NOT OLD.correccion_id)
    AND (
      NEW.correccion_id IS OLD.correccion_id
      OR NOT EXISTS (
        SELECT 1 FROM corrections AS c
        WHERE c.id = NEW.correccion_id
          AND c.entidad = 'purchase_order_lines'
          AND c.entidad_id = OLD.id
          AND c.campo = 'cantidad'
          AND c.valor_anterior = CAST(OLD.cantidad AS TEXT)
          AND c.valor_nuevo = CAST(NEW.cantidad AS TEXT)
          AND NOT EXISTS (
            SELECT 1 FROM corrections AS c2
            WHERE c2.entidad = 'purchase_order_lines' AND c2.entidad_id = OLD.id
              AND c2.rowid > c.rowid
          )
      )
    );
END;
--> statement-breakpoint
CREATE TRIGGER purchase_order_lines_asignado
AFTER UPDATE OF cantidad ON purchase_order_lines
WHEN COALESCE((SELECT sum(a.cantidad) FROM po_allocations AS a WHERE a.line_id = NEW.id), 0)
  > NEW.cantidad
BEGIN
  SELECT RAISE(ABORT, 'ASIGNACION_EXCEDE_LINEA');
END;
--> statement-breakpoint
-- Inserción: cantidad > 0 (0 solo por corrección) y el producto de la línea es el de la orden.
CREATE TRIGGER po_allocations_insercion_valida
BEFORE INSERT ON po_allocations
BEGIN
  SELECT RAISE(ABORT, 'una asignación nace con piezas y sin corrección')
  WHERE NEW.cantidad < 1 OR NEW.correccion_id IS NOT NULL;
  SELECT RAISE(ABORT, 'PRODUCTO_NO_COINCIDE')
  WHERE (SELECT l.product_id FROM purchase_order_lines AS l WHERE l.id = NEW.line_id)
    IS NOT (SELECT o.product_id FROM mfg_orders AS o WHERE o.id = NEW.order_id);
END;
--> statement-breakpoint
-- Después de cada asignación (también varias en un batch): asignado ≤ recibido de la orden y
-- asignado ≤ cantidad de la línea (ADR 0037).
CREATE TRIGGER po_allocations_limites_insert
AFTER INSERT ON po_allocations
BEGIN
  SELECT RAISE(ABORT, 'ASIGNACION_EXCEDE_RECIBIDO')
  WHERE (SELECT sum(a.cantidad) FROM po_allocations AS a WHERE a.order_id = NEW.order_id)
    > COALESCE((SELECT sum(r.buenas) FROM stage_reports AS r
                WHERE r.order_id = NEW.order_id AND r.etapa = 'recepcion'), 0);
  SELECT RAISE(ABORT, 'ASIGNACION_EXCEDE_LINEA')
  WHERE (SELECT sum(a.cantidad) FROM po_allocations AS a WHERE a.line_id = NEW.line_id)
    > (SELECT l.cantidad FROM purchase_order_lines AS l WHERE l.id = NEW.line_id);
END;
--> statement-breakpoint
CREATE TRIGGER po_allocations_inmutable
BEFORE UPDATE ON po_allocations
BEGIN
  SELECT RAISE(ABORT, 'una asignación es inmutable')
  WHERE NEW.id IS NOT OLD.id
    OR NEW.line_id IS NOT OLD.line_id
    OR NEW.order_id IS NOT OLD.order_id
    OR NEW.asignada_por IS NOT OLD.asignada_por
    OR NEW.created_at IS NOT OLD.created_at;
  SELECT RAISE(ABORT, 'la cantidad de una asignación solo cambia por corrección')
  WHERE (NEW.cantidad IS NOT OLD.cantidad OR NEW.correccion_id IS NOT OLD.correccion_id)
    AND (
      NEW.correccion_id IS OLD.correccion_id
      OR NOT EXISTS (
        SELECT 1 FROM corrections AS c
        WHERE c.id = NEW.correccion_id
          AND c.entidad = 'po_allocations'
          AND c.entidad_id = OLD.id
          AND c.campo = 'cantidad'
          AND c.valor_anterior = CAST(OLD.cantidad AS TEXT)
          AND c.valor_nuevo = CAST(NEW.cantidad AS TEXT)
          AND NOT EXISTS (
            SELECT 1 FROM corrections AS c2
            WHERE c2.entidad = 'po_allocations' AND c2.entidad_id = OLD.id AND c2.rowid > c.rowid
          )
      )
    );
END;
--> statement-breakpoint
CREATE TRIGGER po_allocations_limites_update
AFTER UPDATE OF cantidad ON po_allocations
BEGIN
  SELECT RAISE(ABORT, 'ASIGNACION_EXCEDE_RECIBIDO')
  WHERE (SELECT sum(a.cantidad) FROM po_allocations AS a WHERE a.order_id = NEW.order_id)
    > COALESCE((SELECT sum(r.buenas) FROM stage_reports AS r
                WHERE r.order_id = NEW.order_id AND r.etapa = 'recepcion'), 0);
  SELECT RAISE(ABORT, 'ASIGNACION_EXCEDE_LINEA')
  WHERE (SELECT sum(a.cantidad) FROM po_allocations AS a WHERE a.line_id = NEW.line_id)
    > (SELECT l.cantidad FROM purchase_order_lines AS l WHERE l.id = NEW.line_id);
END;
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------
-- Correcciones del administrador (ADR 0037; AR-06 y AR-09)
-- ---------------------------------------------------------------------------------------------
-- Antes de insertar: corrige un admin activo; el valor anterior es el ACTUAL y el estado lo
-- permite (si no, CORRECCION_DESACTUALIZADA: otro cambio llegó antes); el valor nuevo es válido;
-- la orden sigue abierta (salvo en compras y asignaciones) y `order_id` es el de la entidad.
CREATE TRIGGER corrections_insercion_valida
BEFORE INSERT ON corrections
BEGIN
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE (NEW.entidad || '.' || NEW.campo) NOT IN (
    'mfg_orders.cantidad', 'mfg_orders.fecha_entrega', 'stage_reports.buenas',
    'stage_incidents.cantidad', 'stage_incidents.estado', 'purchase_order_lines.cantidad',
    'po_allocations.cantidad'
  );
  SELECT RAISE(ABORT, 'PERMISO_DENEGADO')
  WHERE NOT EXISTS (
    SELECT 1 FROM users AS u WHERE u.id = NEW.corregido_por AND u.rol = 'admin' AND u.activo = 1
  );
  -- Piezas: texto de un entero decimal sin ceros a la izquierda.
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE NEW.campo IN ('cantidad', 'buenas')
    AND (NEW.valor_nuevo GLOB '*[^0-9]*' OR NEW.valor_nuevo = ''
         OR CAST(CAST(NEW.valor_nuevo AS INTEGER) AS TEXT) <> NEW.valor_nuevo
         OR length(NEW.valor_nuevo) > 9);
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE NEW.entidad IN ('mfg_orders', 'purchase_order_lines') AND NEW.campo = 'cantidad'
    AND CAST(NEW.valor_nuevo AS INTEGER) < 1;
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE NEW.campo = 'fecha_entrega'
    AND NOT (length(NEW.valor_nuevo) = 10
             AND NEW.valor_nuevo GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'
             AND date(NEW.valor_nuevo) = NEW.valor_nuevo);
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE NEW.campo = 'estado' AND NOT (NEW.valor_anterior = 'rechazada' AND NEW.valor_nuevo = 'corregida');
  -- La orden de la corrección es la de la entidad corregida.
  SELECT RAISE(ABORT, 'CORRECCION_INVALIDA')
  WHERE NEW.order_id IS NOT CASE NEW.entidad
      WHEN 'mfg_orders' THEN NEW.entidad_id
      WHEN 'stage_reports' THEN (SELECT r.order_id FROM stage_reports AS r WHERE r.id = NEW.entidad_id)
      WHEN 'stage_incidents' THEN (SELECT i.order_id FROM stage_incidents AS i WHERE i.id = NEW.entidad_id)
      WHEN 'po_allocations' THEN (SELECT a.order_id FROM po_allocations AS a WHERE a.id = NEW.entidad_id)
      ELSE NULL
    END;
  SELECT RAISE(ABORT, 'ORDEN_CERRADA')
  WHERE NEW.entidad IN ('mfg_orders', 'stage_reports', 'stage_incidents')
    AND (SELECT o.estado FROM mfg_orders AS o WHERE o.id = NEW.order_id) IS NOT 'abierta';
  -- El valor anterior es el actual y el estado de la entidad lo permite.
  SELECT RAISE(ABORT, 'CORRECCION_DESACTUALIZADA')
  WHERE NOT EXISTS (
    SELECT 1 FROM mfg_orders AS o
    WHERE NEW.entidad = 'mfg_orders' AND o.id = NEW.entidad_id
      AND ((NEW.campo = 'cantidad' AND CAST(o.cantidad AS TEXT) = NEW.valor_anterior)
        OR (NEW.campo = 'fecha_entrega' AND o.fecha_entrega = NEW.valor_anterior))
    UNION ALL
    SELECT 1 FROM stage_reports AS r
    WHERE NEW.entidad = 'stage_reports' AND r.id = NEW.entidad_id
      AND CAST(r.buenas AS TEXT) = NEW.valor_anterior
    UNION ALL
    SELECT 1 FROM stage_incidents AS i
    WHERE NEW.entidad = 'stage_incidents' AND i.id = NEW.entidad_id
      AND ((NEW.campo = 'cantidad' AND i.estado IN ('pendiente', 'rechazada')
            AND CAST(i.cantidad AS TEXT) = NEW.valor_anterior)
        OR (NEW.campo = 'estado' AND i.estado = NEW.valor_anterior))
    UNION ALL
    SELECT 1 FROM purchase_order_lines AS l
    WHERE NEW.entidad = 'purchase_order_lines' AND l.id = NEW.entidad_id
      AND CAST(l.cantidad AS TEXT) = NEW.valor_anterior
    UNION ALL
    SELECT 1 FROM po_allocations AS a
    WHERE NEW.entidad = 'po_allocations' AND a.id = NEW.entidad_id
      AND CAST(a.cantidad AS TEXT) = NEW.valor_anterior
  );
END;
--> statement-breakpoint
CREATE TRIGGER corrections_no_update
BEFORE UPDATE ON corrections
BEGIN
  SELECT RAISE(ABORT, 'una corrección es inmutable');
END;
--> statement-breakpoint
-- Aplicación: un trigger por (entidad, campo) (AR-06: no hay SQL dinámico). El UPDATE pasa por los
-- triggers de inmutabilidad, conservación, asignación y cierre de cada tabla.
CREATE TRIGGER corrections_aplica_mfg_orders_cantidad
AFTER INSERT ON corrections
WHEN NEW.entidad = 'mfg_orders' AND NEW.campo = 'cantidad'
BEGIN
  UPDATE mfg_orders
  SET cantidad = CAST(NEW.valor_nuevo AS INTEGER), correccion_id = NEW.id,
      version = version + 1, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
--> statement-breakpoint
CREATE TRIGGER corrections_aplica_mfg_orders_fecha_entrega
AFTER INSERT ON corrections
WHEN NEW.entidad = 'mfg_orders' AND NEW.campo = 'fecha_entrega'
BEGIN
  UPDATE mfg_orders
  SET fecha_entrega = NEW.valor_nuevo, correccion_id = NEW.id,
      version = version + 1, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
--> statement-breakpoint
CREATE TRIGGER corrections_aplica_stage_reports_buenas
AFTER INSERT ON corrections
WHEN NEW.entidad = 'stage_reports' AND NEW.campo = 'buenas'
BEGIN
  UPDATE stage_reports
  SET buenas = CAST(NEW.valor_nuevo AS INTEGER), correccion_id = NEW.id, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
--> statement-breakpoint
CREATE TRIGGER corrections_aplica_stage_incidents_cantidad
AFTER INSERT ON corrections
WHEN NEW.entidad = 'stage_incidents' AND NEW.campo = 'cantidad'
BEGIN
  UPDATE stage_incidents
  SET cantidad = CAST(NEW.valor_nuevo AS INTEGER), correccion_id = NEW.id,
      version = version + 1, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
--> statement-breakpoint
-- AR-09: libera las piezas de una novedad rechazada cuyo autor ya no puede corregirla.
CREATE TRIGGER corrections_aplica_stage_incidents_estado
AFTER INSERT ON corrections
WHEN NEW.entidad = 'stage_incidents' AND NEW.campo = 'estado'
BEGIN
  UPDATE stage_incidents
  SET estado = 'corregida', cantidad = 0, correccion_id = NEW.id,
      version = version + 1, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
--> statement-breakpoint
CREATE TRIGGER corrections_aplica_purchase_order_lines_cantidad
AFTER INSERT ON corrections
WHEN NEW.entidad = 'purchase_order_lines' AND NEW.campo = 'cantidad'
BEGIN
  UPDATE purchase_order_lines
  SET cantidad = CAST(NEW.valor_nuevo AS INTEGER), correccion_id = NEW.id, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
--> statement-breakpoint
CREATE TRIGGER corrections_aplica_po_allocations_cantidad
AFTER INSERT ON corrections
WHEN NEW.entidad = 'po_allocations' AND NEW.campo = 'cantidad'
BEGIN
  UPDATE po_allocations
  SET cantidad = CAST(NEW.valor_nuevo AS INTEGER), correccion_id = NEW.id, updated_at = NEW.created_at
  WHERE id = NEW.entidad_id;
END;
--> statement-breakpoint
-- ---------------------------------------------------------------------------------------------
-- Importación de productos (ADR 0035; AR-04 y AR-13)
-- ---------------------------------------------------------------------------------------------
CREATE TRIGGER import_batches_insercion_valida
BEFORE INSERT ON import_batches
WHEN NEW.estado IS NOT 'validado'
BEGIN
  SELECT RAISE(ABORT, 'un lote de importación nace validado');
END;
--> statement-breakpoint
-- Solo `validado → aplicado` (con quién y cuándo); el resto es fijo.
CREATE TRIGGER import_batches_inmutable
BEFORE UPDATE ON import_batches
WHEN OLD.estado <> 'validado'
  OR NEW.estado IS NOT 'aplicado'
  OR NEW.id IS NOT OLD.id
  OR NEW.nombre_archivo IS NOT OLD.nombre_archivo
  OR NEW.huella IS NOT OLD.huella
  OR NEW.total_filas IS NOT OLD.total_filas
  OR NEW.nuevas IS NOT OLD.nuevas
  OR NEW.cambian IS NOT OLD.cambian
  OR NEW.sin_cambios IS NOT OLD.sin_cambios
  OR NEW.errores IS NOT OLD.errores
  OR NEW.creado_por IS NOT OLD.creado_por
  OR NEW.created_at IS NOT OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'IMPORTACION_YA_APLICADA');
END;
--> statement-breakpoint
-- Una fila nace en un lote validado y nunca como `conflicto`; después solo puede pasar de `nueva`
-- o `cambia` a `conflicto` (AR-04: su producto cambió entre la vista previa y la aplicación).
CREATE TRIGGER import_rows_insercion_valida
BEFORE INSERT ON import_rows
WHEN NEW.clase = 'conflicto'
  OR (SELECT b.estado FROM import_batches AS b WHERE b.id = NEW.batch_id) IS NOT 'validado'
BEGIN
  SELECT RAISE(ABORT, 'una fila de importación nace clasificada en un lote validado');
END;
--> statement-breakpoint
CREATE TRIGGER import_rows_inmutable
BEFORE UPDATE ON import_rows
WHEN NEW.id IS NOT OLD.id
  OR NEW.batch_id IS NOT OLD.batch_id
  OR NEW.numero_fila IS NOT OLD.numero_fila
  OR NEW.codigo IS NOT OLD.codigo
  OR NEW.cliente IS NOT OLD.cliente
  OR NEW.descripcion IS NOT OLD.descripcion
  OR NEW.material IS NOT OLD.material
  OR NEW.peso_kg IS NOT OLD.peso_kg
  OR NEW.product_id IS NOT OLD.product_id
  OR NEW.version_vista IS NOT OLD.version_vista
  OR NEW.errores_json IS NOT OLD.errores_json
  OR NEW.cambios_json IS NOT OLD.cambios_json
  OR NEW.created_at IS NOT OLD.created_at
  OR (NEW.clase IS NOT OLD.clase AND NOT (OLD.clase IN ('nueva', 'cambia') AND NEW.clase = 'conflicto'))
BEGIN
  SELECT RAISE(ABORT, 'una fila de importación solo puede marcarse como conflicto');
END;
