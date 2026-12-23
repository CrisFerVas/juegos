// Planos sacados de un modelo 3D (nº 240): cada uno guarda de qué piso es y cómo pasar de las coordenadas del edificio a la hoja, así una
// tarea creada en el 3D aparece también en su plano. `sheet.fromModel = { modelId, storey, z: [desde, hasta], m: [ax, bx, ay, by] }`:
// x = ax·X + bx e y = ay·Y + by (0-1 en la hoja), con X, Y, Z en metros como en el IFC (Z hacia arriba).

/**
 * Dónde cae en los planos un punto del modelo: { sheetId, x, y }, o null si ningún plano lo cubre. Manda el piso al que pertenece el elemento;
 * si el punto está en otra altura (montantes, fachadas de varios pisos), el plano de esa altura.
 */
export function planSpot(sheets, modelId, pin, storey = '') {
  if (!pin?.site) return null;
  const [X, Y, Z] = pin.site;
  const mine = sheets.filter((s) => s.fromModel?.modelId === modelId);
  const at = (s, margin) => Z >= s.fromModel.z[0] - margin && Z < s.fromModel.z[1] + margin;
  const s = mine.find((x) => x.fromModel.storey === storey && at(x, 1)) || mine.find((x) => at(x, 0));
  if (!s) return null;
  const [ax, bx, ay, by] = s.fromModel.m;
  const x = ax * X + bx, y = ay * Y + by;
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { sheetId: s.id, x, y } : null;
}
