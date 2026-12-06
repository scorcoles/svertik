# svertikGL: prioridades

Estado a 2026-12-06, rama `gl`. GL pinta en Play (página Play y Play del editor): formas, rellenos, trazos,
degradados, Clone + Each en lote, Event › Sound, filtros (los diez), máscaras e imágenes.

Se marca cada punto al cerrarlo; lo que cambie de orden se mueve aquí.

## 1. Que GL pinte todo lo que pinta SVG

- [x] Modos de fusión (blend): los quince, comprobados contra SVG. Color-dodge sigue la norma; Chrome en SVG da otro resultado donde el color de encima llega al máximo.
- [x] Máscaras anidadas y dos objetos que se enmascaran entre sí: vistas, iguales que en SVG.
- [x] Copias con imagen (Clone, celdas de Voronoi): vistas, iguales que en SVG.
- [ ] Documentación y web: svertikGL no aparece en el changelog, los docs ni la web (todo describe `main`). Escribirlo cuando la rama se vaya a publicar; el changelog sí lleva los cambios del motor que también valen para SVG.

## 2. Comprobar donde importa

- [ ] Redmi Note 15: rellenos, filtros, máscaras, imágenes y modos de fusión, en https://www.vertik.net/demos/gl-tests/ (se vuelve a publicar con `sh private/gl-tests/publish.sh`). Aquí se ve qué pesa de verdad; decide el orden del punto 3.
- [ ] WebGL2 (navegadores sin WebGPU): filtros y máscaras sin probar.

## 3. Rendimiento conocido

Por orden de lo que creo que más se nota; el móvil puede cambiarlo.

- [ ] Each en GPU acepta dentro Transform (escala uniforme), un Noise, Color y Opacity: con otro efecto vuelve a la CPU. Por uso en las escenas que hay, faltan Shape (29), Wavelines (9), Transform 3D (8) y Trim (6).
- [ ] Clone animado: las copias se colocan en la CPU (unos 10 ms por fotograma con 2.800 anillos).
- [ ] Copias con degradado o imagen: una a una, no en lote, y cada una con su propio material (unas 90 celdas de Voronoi con imagen: 5,6 ms de pintado).
- [ ] Filtros en el móvil (Redmi Note 15, 2026-12-06): la escena de diez filtros iba a 5–6 fps. Cada pasada se pintaba sobre imágenes del tamaño del canvas y el canvas se pintaba a trozos, y una GPU de móvil paga la imagen entera cada vez. Ahora cada grupo trabaja en imágenes de su propio tamaño (lados en potencias de dos) y su resultado se coloca como una malla más: el canvas se pinta de una vez. Por volver a medir en el móvil. Los primeros segundos van lentos (three prepara cada malla para cada imagen en que se pinta; unos 15–20 s en el Mac hasta estabilizarse).
- [ ] Filtros: desenfoques muy grandes pierden calidad; una escena con modos de fusión sigue pintando el fotograma en una imagen del tamaño del canvas.
- [ ] A prueba en la dirección de Play: `&glnoise=fast` (ruido sin tablas, otro dibujo que el del motor) y `&glpieces=8` (la mitad de piezas por onda). Según lo que dé el móvil, se quedan o se quitan (`tuning.ts`).
- [ ] Noise en el shader de vértices es lo que más pesa en el móvil (Redmi Note 15, 2026-12-06): 2.800 anillos con relleno iban a 15 fps con 1.252 triángulos por copia (ahora unos 260: piezas de 4 px de pantalla como mínimo, interior a 8×; por volver a medir), y burst con 6.000 filamentos (unos 150 triángulos cada uno, 900.000 en total) va a 25–33 fps. Cada vértice lee la tabla de ruido unas 16 veces; un ruido sin tablas sería más rápido pero no daría el mismo dibujo que el motor.
- [ ] Modos de fusión: cada forma que mezcla se pinta aparte (16 formas, unos 4 ms más por fotograma); las copias de un lote se mezclan como un todo, no una a una. Un camino rápido para Screen y Multiply sobre miles de copias está por hacer.
- [ ] Primer uso de un modo o filtro: compilar su shader da un tirón (unos cientos de ms la primera vez).
- [ ] Texturas de imagen: caché global por dirección; se sueltan las que llevan tiempo sin usarse, sin límite de memoria.

## 4. Fuera de Play

- [ ] Clics sobre objetos: los fotogramas pintados por GL no detectan sobre qué objeto se hace clic.
- [ ] Lienzo del editor: sigue en SVG.
- Exportaciones: siguen por el motor de CPU (decidido, no es tarea).

## 5. Lo que aún no existe

Funciones nuevas: preguntar antes de empezar cada una.

- [ ] Fórmulas en GPU: el compilador (`formula.ts`) está escrito pero sin conectar al pintor.
- [ ] Física y partículas en GPU (compute shaders).
- [ ] 3D más allá de Transform 3D: el objetivo de fondo de la rama.

## Hecho

- Transform, Transform 3D, Clone, Noise en el shader de vértices.
- Clone + Each en lote (trazos y rellenos), Event › Sound sobre el lote.
- GL por defecto en los dos Play.
- Filtros: Blur, Shadow, Glow, Inner shadow, Thicken, Tone, Grain, Displace, Bevel, con Area; cada grupo limitado a su zona.
- Máscaras: Shape, Invert, Luminance.
- Imágenes: objeto imagen e Image Fill (Cover, Contain, Stretch).
- Modos de fusión: los quince de la norma.
