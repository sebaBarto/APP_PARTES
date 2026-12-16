-- Copia del cronograma semanal para el widget de la agenda (una sola fila, se pisa entera).
CREATE TABLE IF NOT EXISTS agenda_semana (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  tareas TEXT NOT NULL DEFAULT '[]',   -- JSON: [{fecha, inicio, fin, tecnico, cliente, direccion, localidad}]
  tecnicos TEXT NOT NULL DEFAULT '[]', -- JSON: ["Torres", ...]
  actualizado_en TEXT
);
