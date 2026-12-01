// Acceso desde los módulos al registro de errores del dispositivo (js/core/errorlog.js, script clásico).
/** Para `.catch(logError('Contexto'))`: guarda el error en el registro (⚙ › Diagnóstico) sin interrumpir. */
export const logError = (where) => (err) => {
  self.ObraErrors?.log(where, err);
};
