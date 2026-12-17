-- v3.5 (J6, I7): un material o consumible de la carga puede aplicar solo a algunas clases de su
-- familia. `clases` es una lista JSON de claves de clase; NULL = todas las clases de la familia
-- (lo que ya existía). Nada se borra: un elemento se desactiva.
ALTER TABLE catalog_items ADD COLUMN clases text CHECK (clases IS NULL OR (json_valid(clases) AND json_type(clases) = 'array'));
