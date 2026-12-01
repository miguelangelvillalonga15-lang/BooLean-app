# Ñande Corrientes

Juego 3D de crimen con humor correntino, en el navegador, sobre las calles reales de Corrientes.

## Cómo jugarlo

Abrí `index.html` con un servidor local (los módulos no cargan desde `file://`):

```bash
cd nande-corrientes
python3 -m http.server 8765
# y abrí http://localhost:8765
```

Controles: `W`/`↑` acelerar o caminar · `S`/`↓` frenar · `A` `D` girar · `Espacio` derrape o correr · `F` bajar o subir al auto · `E` hablar y acciones · `Q` radio · `H` bocina · `R` reubicar · `C` cámara.

## Estructura

| Archivo | Qué hace |
|---|---|
| `index.html` | Interfaz (HUD, menús, controles táctiles) y carga de módulos |
| `js/main.js` | Arranque, pantalla de carga, recorte por distancia, bucle principal |
| `js/gfx.js` | Render, cielo, sol, reflejos, brillo nocturno, día y noche, lluvia, calidad |
| `js/textures.js` | Texturas generadas: asfalto, veredas, fachadas por estilo, agua |
| `js/world.js` | Ciudad desde `data/city.json`: suelo, calles, veredas, sendas, edificios, árboles, faroles, río, puente, colisiones y grafo de calles |
| `js/landmarks.js` | Lugares modelados a mano: Puente Belgrano, Catedral, La Merced, faro del Parque Mitre, puerto, canchas, Corsódromo, carteles |
| `js/vehicles.js` | Modelos de autos, motos y colectivos, física, tránsito, marcas de derrape |
| `js/people.js` | Personajes, peatones en las veredas, chipero en bici |
| `js/game.js` | Jugador, policía, misiones, NPCs, Flor, radio, clima, HUD, minimapa, cámara |
| `data/city.json` | Ciudad procesada (calles, edificios, parques, orilla, lugares) |
| `tools/` | Scripts para bajar y procesar los datos de OpenStreetMap |
| `v1/` | Versión anterior en un solo archivo |

## Regenerar el mapa

```bash
cd nande-corrientes/tools
./fetch.sh            # baja los tiles de api.openstreetmap.org
python3 merge.py      # une los tiles en merged.json
python3 build_city.py ../data/city.json   # requiere shapely
```

Mapa: © colaboradores de OpenStreetMap, licencia ODbL.
