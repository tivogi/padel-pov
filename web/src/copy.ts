import type { Stroke } from './point.ts'

export type Language = 'es' | 'en'
export interface Evidence {
  f1: number
  low: number
  high: number
  hits: number
  simple: number
  named: number
  ball_cm: number
  blind_cm: number
}

const number = (l: Language, n: number, d: number) =>
  n.toLocaleString(l === 'es' ? 'es-AR' : 'en-US', { minimumFractionDigits: d, maximumFractionDigits: d })

const es = {
  title: 'Miralo con sus ojos',
  how: 'Cómo funciona',
  slow: 'Cámara lenta',
  sound: 'Sonido',
  points: 'Elegí un punto',
  back: 'Volver a la tribuna',
  play: 'Reproducir',
  pause: 'Pausar',
  again: 'Ver de nuevo',
  time: 'Momento del punto',
  choose: 'Jugadores',
  eyes: 'Cambiar de ojos',
  stand: 'Esto vio la cámara. Tocá a alguien para entrar.',
  loading: 'Armando la cancha',
  broken: 'No se pudo cargar el punto. Revisá la conexión.',
  retry: 'Probar otra vez',
  no3d: 'Tu navegador no puede dibujar en 3D. Esto es lo que verías: el mismo punto, desde los ojos de una jugadora.',
  hidden: 'Pelota tapada: el lugar lo calcula la física.',
  over: 'Fin del punto.',
  close: 'Cerrar',
  player: (women: boolean): string => (women ? 'Jugadora' : 'Jugador'),
  enter: 'ver el punto con sus ojos',
  through: (n: number, women: boolean) => `Los ojos ${women ? 'de la jugadora' : 'del jugador'} ${n}`,
  see: (n: number, women: boolean) => `Ver el punto con los ojos ${women ? 'de la jugadora' : 'del jugador'} ${n}`,
  lost: (women: boolean) => `La cámara no ve a ${women ? 'esta jugadora' : 'este jugador'} por un momento.`,
  net: (m: number) => `a ${number('es', m, 1)} m de la red`,
  seconds: (s: number) => `${number('es', s, 1)} segundos`,
  hit: (stroke: Stroke, n: number, women: boolean, speed: number) => {
    const who = `${women ? 'de la jugadora' : 'del jugador'} ${n}`
    const name = { Serve: 'Saque', Smash: 'Remate', Forehand: 'Derecha', Backhand: 'Revés', Other: 'Golpe' }[stroke]
    return `${name} ${who}${Number.isNaN(speed) ? '' : `, unos ${number('es', speed, 0)} km/h`}`
  },
  stroke: { Serve: 'Saque', Smash: 'Remate', Forehand: 'Derecha', Backhand: 'Revés', Other: 'Golpe' } as Record<Stroke, string>,
  point: (women: boolean, hits: number, brief: boolean): string =>
    `${brief ? '' : 'Final '}${women ? 'femenina' : 'masculina'}, ${hits} golpes`.replace(/^./, (c) => c.toUpperCase()),
  panel: (e: Evidence) => `
<h2 id="panel-title">De una cámara a cuatro miradas</h2>
<p>La única entrada es lo que vio la cámara de la tribuna: doce articulaciones por persona y una pelota, planas, 25 veces por segundo. Todo lo demás se calcula.</p>
<dl>
<dt>Quién le pegó y cuándo</dt><dd>Un modelo aprendió de la final femenina y se probó en la masculina. Las reglas del pádel corrigen lo imposible.</dd>
<dt>La pelota en el aire</dt><dd>Una cámara no ve la distancia. Se busca el único vuelo que respeta la gravedad, los piques, el vidrio y lo que se vio, para todo el punto a la vez.</dd>
<dt>Los cuerpos</dt><dd>Los huesos no cambian de largo: eso alcanza para darles profundidad.</dd>
</dl>
<h3>Qué tan bien le sale</h3>
<ul class="proof">
<li><b>${number('es', e.f1 * 100, 1)}%</b> de acierto (F1) para encontrar ${number('es', e.hits, 0)} golpes de un partido que nunca había visto. Con 95% de confianza, entre ${number('es', e.low * 100, 1)} y ${number('es', e.high * 100, 1)}. Una regla simple llega a ${number('es', e.simple * 100, 1)}%.</li>
<li><b>${number('es', e.named * 100, 1)}%</b> si además hay que decir bien qué golpe fue.</li>
<li><b>${number('es', e.ball_cm, 0)} cm</b> de error típico de la pelota, medido en puntos simulados, donde se sabe la verdad.</li>
</ul>
<h3>Qué no es</h3>
<p>Los puntos de entrada fueron corregidos por personas: no sale directo del video. Nadie registró hacia dónde miraban: acá la mirada sigue a la pelota. Las caras, la ropa y la raqueta son dibujos. Las velocidades son estimaciones.</p>
<h3>Teclado</h3>
<p>Espacio: pausa. Flechas: golpe anterior y siguiente. Coma y punto: un cuadro. 1 a 4: ojos. 0: tribuna.</p>
<p class="credit">Datos: <a href="https://doi.org/10.5281/zenodo.17020011" rel="noreferrer">PadelTracker100</a> (Bada-Nerin y otros, 2025), CC BY 4.0. Barcelona, 2022.</p>`,
}

const en: typeof es = {
  title: 'See it through their eyes',
  how: 'How it works',
  slow: 'Slow motion',
  sound: 'Sound',
  points: 'Choose a point',
  back: 'Back to the stand',
  play: 'Play',
  pause: 'Pause',
  again: 'Watch again',
  time: 'Moment of the point',
  choose: 'Players',
  eyes: 'Change eyes',
  stand: 'This is what the camera saw. Tap a player to step in.',
  loading: 'Building the court',
  broken: 'The point could not be loaded. Check the connection.',
  retry: 'Try again',
  no3d: 'Your browser cannot draw in 3D. This is what you would see: the same point, through a player’s eyes.',
  hidden: 'Ball hidden: physics says where it is.',
  over: 'End of the point.',
  close: 'Close',
  player: () => 'Player',
  enter: 'see the point through their eyes',
  through: (n) => `Through player ${n}’s eyes`,
  see: (n) => `See the point through player ${n}’s eyes`,
  lost: () => 'The camera cannot see this player for a moment.',
  net: (m) => `${number('en', m, 1)} m from the net`,
  seconds: (s) => `${number('en', s, 1)} seconds`,
  hit: (stroke, n, _women, speed) =>
    `${en.stroke[stroke]} by player ${n}${Number.isNaN(speed) ? '' : `, about ${number('en', speed, 0)} km/h`}`,
  stroke: { Serve: 'Serve', Smash: 'Smash', Forehand: 'Forehand', Backhand: 'Backhand', Other: 'Shot' },
  point: (women, hits, brief) => `${women ? 'Women’s' : 'Men’s'}${brief ? '' : ' final'}, ${hits} shots`,
  panel: (e) => `
<h2 id="panel-title">From one camera to four points of view</h2>
<p>The only input is what the camera in the stand saw: twelve joints per person and a ball, flat, 25 times a second. Everything else is worked out.</p>
<dl>
<dt>Who hit it, and when</dt><dd>A model learned from the women’s final and was tested on the men’s. The rules of padel correct what cannot happen.</dd>
<dt>The ball in the air</dt><dd>One camera cannot see distance. The page shows the one flight that respects gravity, the bounces, the glass and what was seen, for the whole point at once.</dd>
<dt>The bodies</dt><dd>Bones do not change length: that is enough to give them depth.</dd>
</dl>
<h3>How well it works</h3>
<ul class="proof">
<li><b>${number('en', e.f1 * 100, 1)}%</b> (F1) at finding ${number('en', e.hits, 0)} hits in a match it had never seen. With 95% confidence, between ${number('en', e.low * 100, 1)} and ${number('en', e.high * 100, 1)}. A simple rule reaches ${number('en', e.simple * 100, 1)}%.</li>
<li><b>${number('en', e.named * 100, 1)}%</b> when it must also name the stroke.</li>
<li><b>${number('en', e.ball_cm, 0)} cm</b> of typical error for the ball, measured in simulated points, where the truth is known.</li>
</ul>
<h3>What it is not</h3>
<p>People corrected the input points: this does not come straight from the video. Nobody recorded where the players looked: here the eyes follow the ball. Faces, clothes and rackets are drawings. Speeds are estimates.</p>
<h3>Keyboard</h3>
<p>Space: pause. Arrows: previous and next hit. Comma and full stop: one frame. 1 to 4: eyes. 0: stand.</p>
<p class="credit">Data: <a href="https://doi.org/10.5281/zenodo.17020011" rel="noreferrer">PadelTracker100</a> (Bada-Nerin et al., 2025), CC BY 4.0. Barcelona, 2022.</p>`,
}

export const COPY = { es, en }
export type Copy = typeof es
