import type { Ending, Stroke } from './point.ts'
import type { Story } from './story.ts'

export type Language = 'es' | 'en'

interface Spread {
  median: number // metres
}
/** The part of docs/evaluation.json that the page says aloud. No number of the page is written by hand. */
export interface Evidence {
  men: {
    hits: { f1: number; precision: number; recall: number; marked: number; interval: number[] }
    simple_rule_and_rules: { f1: number }
    found_and_named: number
  }
  ball: {
    real: { landing_m: { bounces: number; whole: Spread; lines: Spread } }
    simulated: {
      points: number
      error_m: { chain: Spread; chain_blind: Spread }
      error_at_hits_m: { chain: Spread; chain_blind: Spread }
    }
  }
}

const number = (l: Language, n: number, d = 0) =>
  n.toLocaleString(l === 'es' ? 'es-AR' : 'en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
const percent = (l: Language, n: number) => `${number(l, n * 100, 1)}%`
const cm = (l: Language, { median }: Spread) => number(l, median * 100)
const pair = (who: number[], and: string) => who.join(` ${and} `)

const es = {
  title: 'Miralo con sus ojos',
  how: 'Cómo funciona',
  slow: 'Cámara lenta',
  sound: 'Sonido',
  points: 'Elegí un punto',
  back: 'Volver a la tribuna',
  home: 'Tribuna',
  play: 'Reproducir',
  pause: 'Pausar',
  again: 'Ver de nuevo',
  time: 'Momento del punto',
  choose: 'Jugadores',
  eyes: 'Cambiar de ojos',
  // Right under the title of the court, which ends the sentence: «Miralo con sus ojos».
  stand: (women: boolean) => `Tocá a cualquiera de ${women ? 'las' : 'los'} cuatro`,
  loading: 'Armando la cancha',
  broken: 'No se pudo cargar el punto. Revisá la conexión.',
  unchanged: 'No se pudo cargar ese punto, así que seguís en el de antes.',
  retry: 'Probar otra vez',
  no3d: 'Tu navegador no puede dibujar en 3D. Esto es lo que verías: un punto real, desde los ojos de quien lo jugó.',
  hidden: 'Pelota tapada: la ubica la física.',
  free: 'Desde acá, la pelota sigue por física.',
  close: 'Cerrar',
  code: 'Ver el código',
  player: (women: boolean): string => (women ? 'Jugadora' : 'Jugador'),
  enter: 'ver el punto con sus ojos',
  through: (n: number, women: boolean) => `Los ojos ${women ? 'de la jugadora' : 'del jugador'} ${n}`,
  see: (n: number, women: boolean) => `Ver el punto con los ojos ${women ? 'de la jugadora' : 'del jugador'} ${n}`,
  lost: (women: boolean) => `La cámara no ve a ${women ? 'esta jugadora' : 'este jugador'} ahora.`,
  net: (m: number) => `a ${number('es', m, 1)} m de la red`,
  seconds: (s: number) => `${number('es', s, 1)} segundos`,
  serves: (n: number, women: boolean) => `Saca ${women ? 'la jugadora' : 'el jugador'} ${n}`,
  won: 'Punto',
  // On the board of the court, as large as it fits.
  pointTo: (who: number[], women: boolean) => `Punto para ${women ? 'las jugadoras' : 'los jugadores'} ${pair(who, 'y')}`,
  hit: (stroke: Stroke, n: number, women: boolean, speed: number) => {
    const who = `${women ? 'de la jugadora' : 'del jugador'} ${n}`
    return `${es.stroke[stroke]} ${who}${Number.isNaN(speed) ? '' : `, unos ${number('es', speed)} km/h`}`
  },
  stroke: { Serve: 'Saque', Smash: 'Remate', Forehand: 'Derecha', Backhand: 'Revés', Other: 'Golpe' } as Record<Stroke, string>,
  point: (women: boolean, hits: number, what: Story | null): string => {
    const final = `Final ${women ? 'femenina' : 'masculina'}`
    if (!what) return final
    const order = ['primer', 'segundo', 'tercer', 'cuarto', 'quinto']
    const ends =
      what.kind === 'smash'
        ? `lo define ${what.of === 1 ? 'un' : `el ${order[what.which - 1] ?? 'último'}`} remate`
        : {
            answer: 'devuelven un remate y ganan',
            winner: 'nadie devuelve la última',
            net: 'termina en la red',
            out: 'la última se va afuera',
            unseen: 'no se ve el final',
          }[what.kind]
    return `${final}: ${hits} golpes, ${ends}`
  },
  brief: (n: number, all: number) => `Punto ${n} de ${all}`,
  // The board says who wins, and under it, why.
  why: { net: 'Se queda en la red.', in: 'Nadie la devuelve.', out: 'Se va afuera.', unseen: 'Hasta acá lo vio la cámara.' } as Record<Ending['how'], string>,
  flat: 'Lo que hay: puntos planos sobre una imagen.',
  solid: (n: number, women: boolean) => `Lo que se calcula: lo que tenía delante ${women ? 'la jugadora' : 'el jugador'} ${n}.`,
  heading: 'De una cámara a cuatro miradas',
  intro:
    'La cámara de la tribuna ve todo plano. De cada cuadro, 25 por segundo, la página recibe doce articulaciones por persona y el lugar de la pelota en la imagen. Con eso, las medidas de la cancha y el reglamento, se calcula el resto.',
  panel: (e: Evidence) => {
    const { hits, simple_rule_and_rules: simple, found_and_named: named } = e.men
    const { landing_m: landing } = e.ball.real
    const { points, error_m: path, error_at_hits_m: contact } = e.ball.simulated
    return `
<dl>
<dt>Quién le pegó y cuándo</dt><dd>Un modelo aprendió de la final femenina y se probó en la masculina. Las reglas del pádel corrigen lo imposible.</dd>
<dt>La pelota en el aire</dt><dd>Una sola cámara no ve la distancia. Se busca, para todo el punto a la vez, el vuelo que mejor respeta la gravedad, los piques, los vidrios y lo que se vio.</dd>
<dt>Los cuerpos</dt><dd>Los huesos no cambian de largo: con eso alcanza para darles profundidad.</dd>
</dl>
<h3>Qué tan bien le sale</h3>
<ul class="proof">
<li><b>${number('es', hits.f1, 3)}</b><span>de F1, donde 1 es perfecto, para encontrar golpes en un partido que nunca había visto. Encontró el ${percent('es', hits.recall)} de los ${number('es', hits.marked)}, y el ${percent('es', hits.precision)} de lo que marcó era un golpe. Con 95% de confianza, entre ${number('es', hits.interval[0]!, 3)} y ${number('es', hits.interval[1]!, 3)}. Una regla simple llega a ${number('es', simple.f1, 3)}.</span></li>
<li><b>${number('es', named, 3)}</b><span>de F1 si además hay que decir bien qué golpe fue.</span></li>
<li><b>${cm('es', landing.whole)} cm</b><span>entre donde picó la pelota y donde la pone la página si se le tapan las marcas de ese momento. Es la mediana de ${number('es', landing.bounces)} piques del partido. Siguiendo las marcas en línea recta serían ${cm('es', landing.lines)} cm.</span></li>
<li><b>${cm('es', path.chain)} cm</b><span>de error mediano a lo largo del vuelo, y ${cm('es', contact.chain)} cm en el momento del golpe, medidos en ${number('es', points)} puntos simulados, donde se sabe la verdad. La página sabe más o menos dónde está parada cada persona: sin ese dato serían ${cm('es', path.chain_blind)} y ${cm('es', contact.chain_blind)} cm.</span></li>
</ul>
<h3>Qué no es</h3>
<ul class="limits">
<li>No sale directo del video: las marcas de cada cuadro las encontraron modelos y las corrigieron personas.</li>
<li>Solo se midió lo que pasa entre el saque y el final. Antes, la pelota se ubica por sus marcas, a la distancia de quien saca. Cuando el punto ya terminó sigue por física: pica, rueda y se frena.</li>
<li>Los videos empiezan apenas antes del saque. Para que se vea quién saca, la primera imagen queda quieta un momento: no se inventa ningún movimiento.</li>
<li>Los siete puntos se eligieron a mano, entre los que empiezan con un saque, muestran cómo terminan sin contradecir lo que marcaron personas, y no tienen vuelos imposibles. Uno al azar se vería peor.</li>
<li>Nadie anotó en los datos quién le pegó ni quién ganó cada punto. Quién le pegó se deduce, y no tiene una nota propia. Quién ganó sale del último vuelo y del reglamento.</li>
<li>Nadie registró hacia dónde miraban: acá la mirada sigue a la pelota. En el golpe propio la vista retrocede hasta 90 cm, para que la pelota no se salga de la pantalla. Las caras, la ropa y las paletas son dibujos, y las velocidades son estimaciones.</li>
</ul>
<h3>Teclado</h3>
<p>Espacio: pausar y seguir. Flechas: golpe anterior y siguiente. Coma y punto: un cuadro. 1 a 4: los ojos de cada persona. 0: la tribuna. M: el sonido.</p>
<p class="credit">Datos: <a href="https://doi.org/10.5281/zenodo.17020011" rel="noreferrer">PadelTracker100</a> (Bada-Nerin y otros, 2025), CC BY 4.0. Barcelona, 2022.</p>`
  },
  author: 'Un proyecto de Tomás Vicente, hecho con Claude Code.',
}

const en: typeof es = {
  title: 'See it through their eyes',
  how: 'How it works',
  slow: 'Slow motion',
  sound: 'Sound',
  points: 'Choose a point',
  back: 'Back to the stand',
  home: 'Stand',
  play: 'Play',
  pause: 'Pause',
  again: 'Watch again',
  time: 'Moment of the point',
  choose: 'Players',
  eyes: 'Change eyes',
  stand: () => 'Tap any of the four players',
  loading: 'Building the court',
  broken: 'The point could not be loaded. Check the connection.',
  unchanged: 'That point could not be loaded, so you are still in the one before.',
  retry: 'Try again',
  no3d: 'Your browser cannot draw in 3D. This is what you would see: a real point, through the eyes of someone who played it.',
  hidden: 'Ball hidden: physics places it.',
  free: 'From here on, the ball moves by physics.',
  close: 'Close',
  code: 'See the code',
  player: () => 'Player',
  enter: 'see the point through their eyes',
  through: (n) => `Through player ${n}’s eyes`,
  see: (n) => `See the point through player ${n}’s eyes`,
  lost: () => 'The camera cannot see this player now.',
  net: (m) => `${number('en', m, 1)} m from the net`,
  seconds: (s) => `${number('en', s, 1)} seconds`,
  serves: (n) => `Player ${n} serves`,
  won: 'Point',
  pointTo: (who) => `Point to players ${pair(who, 'and')}`,
  hit: (stroke, n, _women, speed) =>
    `${en.stroke[stroke]} by player ${n}${Number.isNaN(speed) ? '' : `, about ${number('en', speed)} km/h`}`,
  stroke: { Serve: 'Serve', Smash: 'Smash', Forehand: 'Forehand', Backhand: 'Backhand', Other: 'Shot' },
  point: (women, hits, what) => {
    const final = `${women ? 'Women’s' : 'Men’s'} final`
    if (!what) return final
    const order = ['first', 'second', 'third', 'fourth', 'fifth']
    const ends =
      what.kind === 'smash'
        ? `${what.of === 1 ? 'a' : `the ${order[what.which - 1] ?? 'last'}`} smash ends it`
        : {
            answer: 'they return a smash and win',
            winner: 'nobody gets the last one back',
            net: 'it ends in the net',
            out: 'the last one goes out',
            unseen: 'the ending was not seen',
          }[what.kind]
    return `${final}: ${hits} shots, ${ends}`
  },
  brief: (n, all) => `Point ${n} of ${all}`,
  why: { net: 'Into the net.', in: 'Nobody gets it back.', out: 'Out.', unseen: 'The camera saw it up to here.' },
  flat: 'What there is: flat dots on a picture.',
  solid: (n) => `What is worked out: what player ${n} had in front.`,
  heading: 'From one camera to four points of view',
  intro:
    'The camera in the stand sees everything flat. From each frame, 25 a second, the page gets twelve joints per person and the place of the ball in the picture. With that, the size of the court and the rules of the game, the rest is worked out.',
  panel: (e) => {
    const { hits, simple_rule_and_rules: simple, found_and_named: named } = e.men
    const { landing_m: landing } = e.ball.real
    const { points, error_m: path, error_at_hits_m: contact } = e.ball.simulated
    return `
<dl>
<dt>Who hit it, and when</dt><dd>A model learned from the women’s final and was tested on the men’s. The rules of padel correct what cannot happen.</dd>
<dt>The ball in the air</dt><dd>One camera cannot see distance. The page looks, for the whole point at once, for the flight that best respects gravity, the bounces, the glass and what was seen.</dd>
<dt>The bodies</dt><dd>Bones do not change length: that is enough to give them depth.</dd>
</dl>
<h3>How well it works</h3>
<ul class="proof">
<li><b>${number('en', hits.f1, 3)}</b><span>F1, where 1 is perfect, at finding hits in a match it had never seen. It found ${percent('en', hits.recall)} of the ${number('en', hits.marked)}, and ${percent('en', hits.precision)} of what it marked was a hit. With 95% confidence, between ${number('en', hits.interval[0]!, 3)} and ${number('en', hits.interval[1]!, 3)}. A simple rule reaches ${number('en', simple.f1, 3)}.</span></li>
<li><b>${number('en', named, 3)}</b><span>F1 when it must also name the stroke.</span></li>
<li><b>${cm('en', landing.whole)} cm</b><span>between where the ball bounced and where the page puts it when the marks of that moment are covered. It is the median of ${number('en', landing.bounces)} bounces of the match. Following the marks in a straight line it would be ${cm('en', landing.lines)} cm.</span></li>
<li><b>${cm('en', path.chain)} cm</b><span>of median error along the flight, and ${cm('en', contact.chain)} cm at the moment of the hit, measured in ${number('en', points)} simulated points, where the truth is known. The page knows roughly where each person stands: without that it would be ${cm('en', path.chain_blind)} and ${cm('en', contact.chain_blind)} cm.</span></li>
</ul>
<h3>What it is not</h3>
<ul class="limits">
<li>It does not come straight from the video: models found the marks of each frame and people corrected them.</li>
<li>Only what happens between the serve and the end was measured. Before it, the ball is placed by its marks, as far away as the server. Once the point is over it goes on by physics: it bounces, rolls and stops.</li>
<li>The videos begin just before the serve. To show who serves, the first picture is held still for a moment: no movement is made up.</li>
<li>The seven points were picked by hand, among those that begin with a serve, end as the marks made by people say, and have no impossible flights. One at random would look worse.</li>
<li>Nobody wrote down in the data who hit the ball or who won each point. Who hit it is worked out, and has no score of its own. Who won comes from the last flight and the rules.</li>
<li>Nobody recorded where the players looked: here the eyes follow the ball. At the player’s own hits the view steps back up to 90 cm, so the ball stays on the screen. Faces, clothes and rackets are drawings, and speeds are estimates.</li>
</ul>
<h3>Keyboard</h3>
<p>Space: pause and go on. Arrows: previous and next hit. Comma and full stop: one frame. 1 to 4: each person’s eyes. 0: the stand. M: the sound.</p>
<p class="credit">Data: <a href="https://doi.org/10.5281/zenodo.17020011" rel="noreferrer">PadelTracker100</a> (Bada-Nerin et al., 2025), CC BY 4.0. Barcelona, 2022.</p>`
  },
  author: 'A project by Tomás Vicente, made with Claude Code.',
}

export const COPY = { es, en }
export type Copy = typeof es
