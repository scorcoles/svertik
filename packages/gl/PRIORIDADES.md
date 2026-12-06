# svertikGL: prioridades

Estado a 2026-12-06, rama `gl`. GL pinta en Play (página Play y Play del editor): formas, rellenos, trazos,
degradados, Clone + Each en lote, Event › Sound, filtros (los diez), máscaras e imágenes.

Se marca cada punto al cerrarlo; lo que cambie de orden se mueve aquí.

## 1. Que GL pinte todo lo que pinta SVG

- [x] Modos de fusión (blend): los quince, comprobados contra SVG. Color-dodge sigue la norma; Chrome en SVG da otro resultado donde el color de encima llega al máximo.
- [ ] Máscaras anidadas y una máscara que se enmascara a sí misma: escritas, sin ver en pantalla.
- [ ] Copias con imagen (Clone, trozos de Crack, celdas de Voronoi): sin ver en pantalla.
- [ ] Changelog, documentación y web: anotar filtros, máscaras e imágenes en GL.

## 2. Comprobar donde importa

- [ ] Redmi Note 15: rellenos, filtros, máscaras e imágenes. Aquí se ve qué pesa de verdad; decide el orden del punto 3.
- [ ] WebGL2 (navegadores sin WebGPU): filtros y máscaras sin probar.

## 3. Rendimiento conocido

Por orden de lo que creo que más se nota; el móvil puede cambiarlo.

- [ ] Each en GPU acepta dentro solo Transform (escala uniforme), un Noise y Color: con otro efecto vuelve a la CPU.
- [ ] Clone animado: las copias se colocan en la CPU (unos 10 ms por fotograma con 2.800 anillos).
- [ ] Copias con degradado o imagen: una a una, no en lote.
- [ ] Filtros: desenfoques muy grandes pierden calidad; máscara invertida o con filtros propios trabaja sobre el canvas entero.
- [ ] Noise sobre rellenos: unos 900 triángulos por copia en un donut de 34 px.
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
