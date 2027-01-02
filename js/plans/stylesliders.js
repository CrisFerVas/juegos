// Grosor, tamaño de letra y atenuación con deslizadores (nº 297): los usan el visor de planos y el editor de fotos, con la anotación
// seleccionada o, si no hay ninguna, con lo siguiente que se dibuje. Qué se puede cambiar en cada caso lo dice `layer.styles()`.

const STEPS = 200;
const text = (s) => (s.key === 'fade' ? `${Math.round(s.v * 100)} %` : s.v < 10 ? (Math.round(s.v * 10) / 10).toLocaleString('es') : String(Math.round(s.v)));

/** Pinta los deslizadores en `host` y los mantiene al día con `sync()`. */
export function createStyleSliders(host, layer) {
  let rows = []; // { key, min, max, input, out }
  let shape = ''; // lo que se está mostrando: si cambia, se rehacen las filas
  let sliding = false;
  // En grosores y letras el recorrido es proporcional (de 2 a 4 se nota como de 20 a 40); la atenuación, lineal
  const toPos = (r, v) => Math.round(STEPS * (r.key === 'fade' ? (v - r.min) / (r.max - r.min) : Math.log(v / r.min) / Math.log(r.max / r.min)));
  const toValue = (r, pos) => (r.key === 'fade' ? r.min + ((r.max - r.min) * pos) / STEPS : r.min * (r.max / r.min) ** (pos / STEPS));
  const show = (r, s) => {
    r.out.textContent = text(s);
    r.input.setAttribute('aria-valuetext', text(s));
  };

  function sync() {
    const list = layer.styles();
    const next = JSON.stringify([layer.selected()?.id, layer.styleScale(), list.map((s) => s.n)]);
    if (next === shape && sliding) return; // el dedo manda
    if (next !== shape) {
      sliding = false;
      shape = next;
      host.innerHTML = list.map((s) => `<label class="style-slider"><span>${s.n}</span><input type="range" min="0" max="${STEPS}" data-style="${s.key}" /><output></output></label>`).join('');
      rows = list.map((s, i) => {
        const input = host.children[i].querySelector('input');
        // Una línea hecha con otro zoom puede salirse de lo habitual: el recorrido se alarga para poder llevarla a más y a menos
        const wide = s.key !== 'fade' && (s.v > s.max || s.v < s.min);
        const r = { key: s.key, min: wide ? Math.min(s.min, s.v / 3) : s.min, max: wide ? Math.max(s.max, s.v * 3) : s.max, input, out: host.children[i].querySelector('output') };
        input.addEventListener('input', () => {
          sliding = true;
          const v = toValue(r, Number(input.value));
          layer.setStyle(r.key, v);
          show(r, { key: r.key, v });
        });
        input.addEventListener('change', async () => {
          sliding = false;
          if (!input.matches(':focus-visible')) input.blur(); // con el dedo o el ratón: que Supr o Ctrl+Z sigan yendo al plano
          await layer.commitStyle();
        });
        return r;
      });
    }
    list.forEach((s, i) => {
      rows[i].input.value = toPos(rows[i], s.v);
      show(rows[i], s);
    });
  }
  // Arrastrar el deslizador no mueve el plano ni cierra el menú
  host.addEventListener('pointerdown', (e) => e.stopPropagation());
  return { sync };
}
