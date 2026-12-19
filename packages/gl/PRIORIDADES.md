# svertikGL: prioridades

Estado a 2026-12-08, en `main`. GL pinta en Play (página Play y Play del editor): formas, rellenos, trazos,
degradados, Clone + Each en lote, Event › Sound, filtros (los diez), máscaras e imágenes.

Se marca cada punto al cerrarlo; lo que cambie de orden se mueve aquí.

## 1. Que GL pinte todo lo que pinta SVG

- [x] Modos de fusión (blend): los quince, comprobados contra SVG. Color-dodge sigue la norma; Chrome en SVG da otro resultado donde el color de encima llega al máximo.
- [x] Máscaras anidadas y dos objetos que se enmascaran entre sí: vistas, iguales que en SVG.
- [x] Copias con imagen (Clone, celdas de Voronoi): vistas, iguales que en SVG.
- [x] Documentación y web (2026-12-07, 0.0.44, rama fusionada en `main`): changelog, sección «svertikGL» en `docs/ENGINE_AND_EFFECTS.md`, README y AGENTS. Antes: Escribirlo cuando la rama se vaya a publicar; el changelog sí lleva los cambios del motor que también valen para SVG.

## 2. Comprobar donde importa

- [x] Redmi Note 15: rellenos, filtros, máscaras, imágenes, modos de fusión y burst a 55–60 fps (fusión 40–59). Se mide desde aquí con el móvil por USB (`private/gl-tests/phone.mjs`, `prof.mjs`, `shot.mjs`; ver su cabecera) o en https://www.vertik.net/demos/gl-tests/ (`sh private/gl-tests/publish.sh`).
- WebGL2 (descartado, 2026-12-08): svertikGL es solo WebGPU. Donde el navegador no lo tiene no arranca y Play pinta en SVG; se quitó el forzado `&webgl`, y los renderizadores Canvas 2D y Auto de Play.

## 3. Rendimiento conocido

- [x] **Formas que cambian en cada fotograma** (2026-12-08). En las demos de la web GL iba más lento que SVG donde la geometría cambia cada fotograma. No era triangular: cada forma rehecha estrenaba malla y material, y three los preparaba (y compilaba sus nodos) otra vez. Ahora las mallas de lo que caduca quedan de repuesto para las formas siguientes de su mismo tipo de pase y solo cambian de geometría; las formas que van a la hoja ya no crean malla propia (solo sus puntos); los colores se leen una vez; los remates y uniones redondos se cortan según el grosor en pantalla; y un relleno que cambia se triangula hasta 256 piezas de contorno (antes 64). Con la CPU 5× más lenta, GL antes → ahora (SVG): orrery 23 → 43 fps (50), plotter 10 → 16 (13), printlab 2,3 → 6 (1,8), cells 12 → 16–18 (22), shatter 51 (52), title 30 → 35 (41). Las escenas están en `private/gl-demos/`; `pair.mjs` (scratch) compara GL y SVG en el mismo instante con `?hold=`.
- cells (descartado, 2026-12-08): sigue por detrás de SVG (16–18 fps frente a 22) porque entre 5 y 22 celdas por fotograma se cruzan a sí mismas tras Blob y Spherize y van por el stencil. Caso límite de una demo que tampoco gusta como gráfico: no se optimiza ni se rehace. En title y shatter lo que pesaba era el motor (recortes de polígonos): desde el 2026-12-08 van en Rust (`packages/kernels`, i_overlay) y title pasa de 35 a 58 fps con la CPU 5× más lenta.
- [ ] Trazos sueltos rehechos cada fotograma (plotter, 1.500): lo que queda es construir la cinta de cada uno en la CPU (`ribbon`, unos 7 ms de 30) y el paso por `itemOf`.

Por orden de lo que creo que más se nota; el móvil puede cambiarlo.

- [x] Each en GPU acepta dentro Transform (también Scale X / Scale Y), un Noise, Color (paleta por índice o Shift con fórmulas en tono, saturación y luminosidad), Opacity, Shape cuando sus valores solo estiran el dibujo y un Transform 3D (no junto con Noise). El trazo conserva su grosor en copias estiradas o inclinadas (uniones redondas o contorno sin esquinas; con esquinas vuelve al motor). Un Color antes del Each (copias de distinto color) y Color, Opacity, Tint o Paint después conservan el lote; también un grupo alrededor cuya pila son solo filtros o máscara. Estudio de cintas (30 objetos × 260 líneas con pliegue 3D, degradado y tono por fórmula): 1–5 fps → 60.
- [x] Mezcla Screen en un objeto que es un lote: la mezcla propia de la GPU, cada copia suma su luz a lo que hay (también a las copias de su mismo objeto, a diferencia de SVG, que mezcla el objeto entero). 30 cintas en Screen: 2 → 57 fps. Los demás modos siguen con un pase a pantalla completa por objeto (Multiply nativo no vale sobre fondo transparente).
- [x] Each sobre copias de varios dibujos (Clone de una Random Instance): un lote por dibujo, hasta 16. Donde se solapan copias de dibujos distintos el orden puede no ser el del motor. Las pilas de instancias también reciben `final`.
- [x] Fórmulas: `random()` y `noise()` que leen la copia y el fotograma a la vez (`noise(floor(scene.time / beat), element.index)`) son columnas que se rehacen cuando cambia su parte del fotograma. halves (112 + 112 copias con Transform 3D), CPU 5× más lenta: 9 → 60 fps (SVG, 15).
- [x] Cada valor por copia leído en el shader creaba un atributo de vértice nuevo (límite: 16): con fórmulas que leen varias columnas la malla no se pintaba. Ahora un atributo por cada cuatro valores.
- [x] Noise solo se deja a la GPU si lo que le sigue no toca los puntos (Transform, Transform 3D, Clone, Each, Event, estilos y filtros); si le sigue Trim, Rope, Spherize… corre el del motor (antes esos efectos trabajaban sobre el contorno sin ruido, y cada copia se construía con dos materiales nuevos por fotograma: chaoslens a 1 fps, ahora 40–55). El motor dice a cada efecto qué le sigue (`ctx.following`).
- [x] Los trazos sueltos se construyen con `strokeFrame` (uniones solo en esquinas reales) en lugar del `pointsToStroke` de three, que ponía un abanico redondo en cada vértice: 90 anillos pasaron de 207 ms a 4 ms por fotograma.
- [x] Event (Appear, Disappear, Color), motor: mientras se reproduce compara los fotogramas vistos entre sí; antes evaluaba la escena entera en cada fotograma que un reproductor lento se saltaba, y lo frenaba más (chaoslens con CPU 5× más lenta: 2,4 → 8 fps).
- [x] Formas sueltas que se rehacen cada fotograma: sin copias intermedias del trazo, sin colores por vértice cuando van a la hoja y sin esfera envolvente (three la medía en cada geometría nueva). chaoslens con CPU 5× más lenta: 8 → 13 fps, como SVG.
- [x] Las curvas se cortan según su curvatura (a 0,2 px de la curva, y nunca más fino que un punto cada 3 px) en vez de un punto cada 3 px siempre: un anillo de chaoslens pasa de 749 puntos a una fracción. chaoslens con CPU 5× más lenta: 13 → 22 fps (SVG, 13).
- [x] chaoslens en el Redmi Note 15 (2026-12-08): medido por USB en el Chrome del móvil, 45 fps en GL (24 ms) y 52 en SVG (21 ms); sin cable el usuario ve una bajada al arrancar y luego unos 40. Los 20 fps del día 7 no se reprodujeron. Casi todo el fotograma es CPU del motor (Each con Noise y Spherize copia a copia, unos 10 ms; trazos reconstruidos cada fotograma, 4,5 ms): GL no gana a SVG en esta escena hasta que Spherize vaya en la GPU.
- [x] Spherize en GPU (2026-12-08): un deformador que sigue a un Each o a un Clone en lote se queda en el shader (`deferredWarp` en each.ts, `warped` en batch.ts): mueve cada punto una vez colocada su copia, y el trazo conserva su ancho (se deforma el contorno y el trazo se empuja desde él). chaoslens: 22 → 52–60 fps con la CPU 5× más lenta (fotograma de 37 a 6–8 ms); en el Redmi, 45 → 60 fps (24 → 11 ms). Es la base para otros deformadores de punto a punto (cilindro, twist, bend…): cada uno añade su caso a `warped` y su entrada a `deferredWarps` con cuatro números.
- [x] Twist, Cylinder, Wave y Bend en GPU (2026-12-08), sobre la base de Spherize y encadenables en orden (hasta seis números cada uno). Seis rejillas de 120 copias deformadas: 1,3 ms por fotograma en GL frente a 12 en SVG; comparadas con SVG en `private/gl-warp/warp_003.json`, coinciden. En el Twist muy cerrado los trazos finos salen algo más ásperos que en SVG.
- [x] Los diez deformadores de punto a punto en GPU (2026-12-08): añadidos Ripple, Taper, Shear, Compress y Perspective (hasta ocho números cada uno); `warpPoint` en each.ts es el gemelo en CPU del shader y el test lo compara con el motor para los diez.
- [x] Deformadores sobre una forma suelta (2026-12-08): si nada más la lee, la forma pasa a ser un lote de una copia (hasta 16 formas, tejidas) y el deformador va en el shader. Una forma estática con un deformador animado ya no se recalcula en la CPU.
- [ ] Deformadores: siguen en la CPU sobre el stack de un grupo, sobre más de 16 formas (un texto largo), con degradados o imágenes, y tras un Noise suelto (sin Each). En un Clone en lote, las medidas salen de la caja de las copias, algo mayor que la real si están giradas.
- [x] Clone animado (2026-12-07): un Clone que nada más lee y cuyas copias son de un solo dibujo las entrega como un lote (la misma malla del Each, sin programa), en vez de una forma por copia por el documento y el pintor. 3.200 copias que cambian cada fotograma, CPU 5× más lenta: 8 → 44 fps (SVG, 5). Lo que queda es el propio Clone del motor colocando las copias (unos 8 ms de 26).
- [x] Clone + Color (2026-12-07): Color escribe el color de cada copia en el lote del Clone, sin hacer formas; su resultado se guarda mientras no cambien el Color ni el número de copias. 3.200 copias animadas con Color, CPU 5× más lenta: 8 → 46 fps (SVG, 1,4). Si Color cambia la opacidad de unas copias y no de otras, vuelve a las formas.
- [x] Clone + estilos (2026-12-08): Opacity, Tint y Paint mantienen el lote del Clone igual que Color (`deferredStyle`): los colores en el lote, el resto del estilo en la forma que representa a las copias; se pregunta al efecto del motor una vez por color distinto y se guarda mientras no cambie. 3.200 copias con Paint, Color y Tint animado, CPU 5× más lenta: 23 fps (SVG, menos de 1). Corregido de paso: la memoria del stack reutilizaba el resultado «final» de un efecto al añadirle otro detrás.
- [x] Tint en el shader (2026-12-08): cuando nada después lee los colores (solo más Tint, Opacity, deformadores y filtros), el Tint mezcla en OKLCH en el vertex shader como el motor (tono por el camino corto, croma bajado hasta caber en sRGB) y vale también para los lotes de un Each. clone-styles-3200 con la CPU 5× más lenta: 22 → 60 fps (41 → 7 ms). Un Color animado de miles de copias sigue en la CPU.
- [x] Trazo bajo deformadores (2026-12-08): el empuje del trazo gira con la jacobiana de la deformación medida a un paso corto (lo que va de través, con la transpuesta inversa), no con el punto ya empujado: el ancho se mantiene en Shear, Taper o Perspective y no depende del grosor frente a la longitud de onda.
- [ ] Un deformador que pliega un trazo sobre sí mismo (Ripple con amplitud mayor que su longitud de onda / 2π) no dibuja la unión redonda del pliegue como SVG.
- [x] Clone de varias formas (2026-12-08): un dibujo de hasta 16 formas (un texto, un SVG, las copias de un Clone anterior) da un lote por forma, tejidos en profundidad copia a copia (`weave`, uniforme `stride`), así las copias solapadas se tapan como en SVG. Una palabra de 7 letras × 420 copias animadas, con Color y Opacity, CPU 5× más lenta: 3 → 30 fps o más (medido con el refresco topado a 30 Hz; SVG, 3). Con copias translúcidas que se solapan, la forma de una copia tapada por otra posterior no se mezcla debajo: se descarta.
- [x] Fricción quitada (2026-12-08): un objeto cuyo `id` coincidía con el texto de cualquier parámetro de un efecto (`grid`, `fill`…) se tomaba por referenciado y perdía los lotes. Ahora solo cuentan los parámetros de tipo `node` y `nodes`.
- [x] Stack de un grupo (2026-12-08): los efectos de un grupo también reciben `final` (document.ts), así un Clone sobre un grupo es un lote por hijo, tejidos; y sus estilos y deformadores van detrás como en una forma.
- [x] Paint que añade o quita trazo o relleno (2026-12-08): el lote se dibuja con lo que hay después (si el relleno se puede dibujar en lote y las copias no están estiradas; no en lotes tejidos).
- [ ] Siguen copia a copia: Clone seguido de Gradient, Feather o Image Fill, copias con opacidades distintas, dibujos de más de 16 formas, Random Instance sin Each, un trazo con copias estiradas y un Paint que cambia trazo o relleno en un dibujo de varias formas.
- [x] Clone empaquetado (2026-12-07): el Clone de GL pide al del motor solo las colocaciones (`ctx.packed` → `Shape.packed`: el dibujo y seis números por copia), sin una forma por copia. 3.200 copias animadas, CPU 5× más lenta: 44 → 60 fps (el fotograma, de 26 a 6 ms; el recolector desaparece del perfil). Solo con un dibujo de una forma; con varias formas o Random Instance sigue el camino de las formas. Pendiente de confirmar en el Redmi que se van los bajones de clone-3200.
- [ ] Copias con degradado o imagen: una a una, no en lote, y cada una con su propio material (unas 90 celdas de Voronoi con imagen: 5,6 ms de pintado).
- [x] Filtros en el móvil (Redmi Note 15, 2026-12-06): de 5–6 fps a 28–50 (filters-1) y 55 (filters-2). Cada grupo trabaja en imágenes de su propio tamaño y su resultado se coloca como una malla más: el canvas se pinta de una vez. Los primeros segundos van lentos (three prepara cada malla para cada imagen en que se pinta).
- [x] Máscaras (12 → 60 fps en el móvil): las invertidas o con filtros trabajaban a pantalla completa; ahora, en la caja del objeto (`mask.within`).
- [x] Modos de fusión (10 → 40–59 fps en el móvil, 16 formas que mezclan sobre 80 objetos): el canvas se pinta directo en una pasada; lo que hay detrás de las formas que mezclan va en una imagen sin suavizar que solo se lee. Formas que mezclan y se solapan entre sí: una imagen de fondo más por cada tanda.
- [x] **Coste de three por objeto** (2026-12-06). 288 objetos sueltos con relleno y trazo, con la CPU 5 veces más lenta: three pasa de 29 ms a unos 5 ms por fotograma, y la escena de 19 a 43 fps. Tres pasos: relleno triangulado en una malla (sin stencil) cuando el contorno no se cruza; trazo opaco sin stencil también en formas sueltas; y las formas sueltas seguidas en una sola malla ("hoja") cuya geometría se queda en la GPU, con una tabla por fotograma (matriz y colores de cada forma).
- [x] Trazos translúcidos en la hoja: cada relleno y cada trazo a su propia profundidad, más cerca que lo anterior, así un trazo no pinta dos veces un píxel suyo (sin stencil). La escena de 288 objetos, CPU 5 veces más lenta: 59 fps (empezó en 19). En el Redmi Note 15: 57–59 fps (medido por el usuario, 2026-12-06).
- [ ] Lo que sigue saliendo de la hoja y la corta: degradados, imágenes, perspectiva (Transform 3D), contornos que se cruzan y formas dobladas por Noise.
- [ ] **El motor es ahora la mitad del fotograma** en escenas de muchos objetos animados (unos 11 ms de 25 con la CPU 5 veces más lenta, 288 objetos): fórmulas (`resolveTogether`, `nodes`), `evalNode`, copia de la escena, matrices, cajas. Sin un punto caliente único; vale igual para SVG.
- [ ] Medir sin el móvil: `node private/gl-tests/bench.mjs <escena> [lentitud] [segundos]` perfila en un Chrome aparte (puerto 9333) con la CPU ralentizada; `benchshot.mjs` captura. Escena: `private/gl-objects/objects_001.json`.
- [ ] Lo aprendido del móvil (GPU por baldosas): no volver a pintar sobre una imagen ya pintada, no limpiarla en una pasada aparte, y nada suavizado a pantalla completa fuera del canvas. Cada una de esas costaba decenas de ms.
- [ ] Filtros: desenfoques muy grandes pierden calidad.
- [ ] A prueba en la dirección de Play: `&glnoise=fast` (ruido sin tablas, otro dibujo que el del motor). La mitad de piezas por onda ya es el valor por defecto (`&glpieces=16` para comparar): burst pasó de 25–33 fps a 40 (tocando) – 60.
- [ ] Burst baja a 40 fps al tocar: coste de CPU por mirar (fórmulas con el puntero), por medir.
- [x] Noise en el shader de vértices era lo que más pesaba en el móvil (Redmi Note 15, 2026-12-06): 2.800 anillos con relleno iban a 15 fps con 1.252 triángulos por copia (ahora unos 260 y 60 fps), y burst con 6.000 filamentos (unos 150 triángulos cada uno, 900.000 en total) va a 25–33 fps. Cada vértice lee la tabla de ruido unas 16 veces; un ruido sin tablas sería más rápido pero no daría el mismo dibujo que el motor.
- [ ] Modos de fusión: cada forma que mezcla se pinta aparte (16 formas, unos 4 ms más por fotograma); las copias de un lote se mezclan como un todo, no una a una. Un camino rápido para Screen y Multiply sobre miles de copias está por hacer.
- [ ] Primer uso de un modo o filtro: compilar su shader da un tirón (unos cientos de ms la primera vez).
- [ ] Texturas de imagen: caché global por dirección; se sueltan las que llevan tiempo sin usarse, sin límite de memoria.

## 4. Fuera de Play

- [ ] Clics sobre objetos: los fotogramas pintados por GL no detectan sobre qué objeto se hace clic.
- [x] Lienzo del editor: lo pinta svertikGL siempre, en pausa también (2026-12-07: un canvas del tamaño del escenario bajo los tiradores, con su propio motor; la región visible sale del CTM del SVG; el objeto bajo el puntero se busca en la geometría evaluada, `apps/editor/src/hit-test.ts`). SVG queda para Wire y mientras se escribe un texto.
- [x] Wire del editor en svertikGL (2026-12-07: `wire.ts`, cada forma una línea de 1 px de pantalla del color de su objeto; los lotes siguen siendo un dibujo). Falta: rayado de cuerpos de Physics y resaltado del Range seleccionado; Wire de Play sigue en SVG+CSS.
- [x] Editar no rehace shaders: un lote cuyo contorno cambia (grosor, Trim, tamaño) conserva su material y solo rehace la malla (`look`/`owner` en el pool de lotes).
  - [x] Ocultar lo de fuera recorta el canvas; el dibujo sigue a pan, zoom y reglas en pausa (2026-12-07: antes solo se repintaba al cambiar la escena).
  - [x] Un Swarm en la GPU se selecciona por donde vuelan sus copias: se leen de la GPU al quedar quieto el lienzo (`GLView.flocks`).
  - [x] Original (fantasma) y piel de cebolla van en una vista propia bajo el canvas de GL.
  - [x] Atenuar la selección al duplicar arrastrando (Alt).
  - [x] MP4 pintado por svertikGL (`createGLFrames`).
- Exportaciones: siguen por el motor de CPU (decidido, no es tarea).

## 5. Lo que aún no existe

Funciones nuevas: preguntar antes de empezar cada una.

- [ ] Fórmulas en GPU: el compilador (`formula.ts`) está escrito pero sin conectar al pintor.
- [x] Swarm en GPU (`flock.ts`, 2026-12-07): un compute shader por paso, estado (posición y rumbo) en un buffer que lee el shader de vértices del lote. 12.000 pájaros a 60 fps (en CPU, 3.600 costaban 3,3 ms por paso). Cada uno mira a todos los demás; desde 4.096 copias, una muestra uniforme distinta en cada paso.
  - [x] Arrange tras el Swarm en el shader (2026-12-08, `each.ts` `settled`, solo o dentro de Stagger/Range, sin Resize): 12.000 copias que forman una palabra y se van, 60 fps (unos 7 ms por fotograma). Un Field como efector, o Arrange con Resize, siguen devolviendo la simulación a la CPU. Pendiente: medir con la máquina en reposo que Clone → Stagger/Range (ahora `batches`) no va más lento que antes.
  - [x] Color › Field tras el Swarm en el shader (2026-12-08, `batch.ts` `fielded`, hasta 8 puntos): 12.000 copias a 59 fps con la CPU 5× más lenta. Otros efectos que necesitan el sitio de cada copia tras el Swarm siguen devolviendo la simulación a la CPU.
  - [ ] Varias decenas de miles: rejilla de vecinos en GPU en vez de mirar a todos.
- [x] Rope en GPU (`ropes.ts`, 2026-12-08): tras un Clone de trazos abiertos (y un Wind), cada copia es una cadena en un compute shader (una invocación por cuerda, los pasos del motor) y se pinta como cinta por sus nodos, con borde por cobertura (sin moiré). 600 hilos × 28 eslabones a 60 fps con la CPU 5× más lenta. Rope › Pinned (extremo libre) y Keep shape también en el motor.
  - [x] Trazo punteado y extremos redondos por píxel en el shader (cuentas: dash ≈ 0, gap y extremos redondos).
  - [x] Cabezas en la punta: efecto Ends (motor) y sus puntos en GPU tras un Rope (`tipNodes`), sin duplicar la simulación. bola pasa de 12 simulaciones a 2 (7,2 → 3,2 ms).
  - [x] (antes) hoy un gemelo del objeto (otra simulación igual) con trazo grueso y un hueco tan largo como la línea, que deja un punto en cada extremo. Falta una forma directa, sin duplicar la simulación.
  - [ ] Hilos de largos y ángulos irregulares (hoy el Clone radial los reparte iguales), y el antialiasing por cobertura en el resto de trazos.
- [x] Particles en GPU (`particles.ts`, 2026-12-08): un Particles al final de su pila sobre una forma de colores planos se simula en un compute shader (posición y velocidad por hueco; quién ocupa cada hueco sale del tiempo, y su azar del número de nacimiento) y se dibuja en un solo draw con la geometría de la fuente. Hasta 500.000 (antes 512). Un Wind anterior es el aire que las lleva (`air.ts`, compartido con Rope).
  - [ ] En SVG y en exportaciones siguen siendo las 512 del motor, que además no leen Wind.
  - [ ] Fuentes de varias formas, degradados, y efectos después de Particles (Color por vida, Each) siguen en CPU.
  - [x] Partículas menores que un píxel: se dibujan de un píxel y tanto más tenues (por área), así la nube no clarea ni parpadea al verse más pequeña.
- [ ] Física en GPU (compute shaders): el camino de `flock.ts` (estado en buffers, pasos antes de pintar) sirve de base.
- [ ] 3D más allá de Transform 3D: el objetivo de fondo de la rama.

## Hecho

- Transform, Transform 3D, Clone, Noise en el shader de vértices.
- Clone + Each en lote (trazos y rellenos), Event › Sound sobre el lote.
- GL por defecto en los dos Play.
- Filtros: Blur, Shadow, Glow, Inner shadow, Thicken, Tone, Grain, Displace, Emboss, con Area; cada grupo limitado a su zona.
- Máscaras: Shape, Invert, Luminance.
- Imágenes: objeto imagen e Image Fill (Cover, Contain, Stretch).
- Modos de fusión: los quince de la norma.
