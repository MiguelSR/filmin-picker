# 🎬 Filmin Picker

[English](README.md) · **Español**

Un bookmarklet que elige qué ver de tu lista **«Ver después»** de Filmin según el tiempo que tengas ahora mismo.

Se ejecuta dentro de `www.filmin.es` y reutiliza la sesión que ya tienes abierta en el navegador. **No guarda credenciales, no tiene ninguna hardcodeada y solo las envía a la API de Filmin.**

## Funciones

- Escribe el tiempo que tienes (`90`, `1h30`, `2h`, `1h 45min`) o pulsa un atajo.
- Elige al azar un título de tu lista que quepa en ese tiempo y que ya esté disponible. Los marcados como «próximamente» se descartan.
- Interruptores **«Incluir cortos»** e **«Incluir series»** (en las series cuenta la duración de un episodio).
- **Filtro por géneros**: elige uno o varios (p. ej. solo Comedia, o Comedia + Thriller); vale un título si coincide con cualquiera de ellos. Cada género muestra cuántos títulos tienes.
- Todos los filtros se recuerdan.
- Muestra duración, el tiempo que te sobra, nota, dirección, países, géneros, sinopsis y enlace a la ficha.
- Avisa si un título está a punto de salir del catálogo.
- «Otra sugerencia» nunca repite títulos. Si nada cabe, te dice cuál es el título más corto disponible.
- Guarda la lista 1 hora en caché, por sesión y perfil. «Recargar lista» fuerza una descarga nueva.

## Instalación (Chrome)

1. Descarga o clona este repo y abre [`bookmarklet/install.html`](bookmarklet/install.html) en Chrome.
2. Arrastra el botón rojo **🎬 Filmin Picker** a la barra de marcadores (`⌘⇧B` / `Ctrl+Mayús+B` la muestra).
3. Ve a [filmin.es](https://www.filmin.es/), comprueba que tienes la sesión iniciada y pulsa el marcador.

Para cerrar el panel, pulsa `Esc`, haz clic fuera o vuelve a pulsar el marcador.

## Cómo funciona

La web de Filmin se autentica contra `uapi.filmin.es` con headers propios, que construye a partir de datos disponibles en la página. El bookmarklet hace exactamente lo mismo al pulsarlo:

| Header | De dónde sale |
|---|---|
| `X-Authorization-Session-Id` | cookie `filmin_session` |
| `X-Authorization-Remember-Me` | cookie `remember_web_<hash>` |
| `X-User-Profile-Id` | `window.USER_PROFILE_ID` |
| `X-Client-Id`, `X-Client-Version`, URL de la API | Configuración incluida en el JS público de Filmin, que la página ya tiene cargado |

Después recorre las páginas de `GET /auth/watch-later` y hace todo lo demás en local.

Por eso **tiene que ejecutarse en filmin.es**: una página de otro dominio no puede leer las cookies de Filmin, así que nunca podría usar tu sesión.

## Desarrollo

No hay paso de compilación. Todo son dos archivos:

- [`bookmarklet/picker.js`](bookmarklet/picker.js): el código. Solo define una función `filminPicker()`.
- [`bookmarklet/install.html`](bookmarklet/install.html): carga `picker.js` y convierte esa función en el enlace `javascript:` que arrastras a la barra de marcadores.

Después de editar `picker.js`, recarga `install.html` y vuelve a arrastrar el botón para sustituir tu marcador.

## Limitaciones

- Solo se ha probado en Chrome. Algunos navegadores, como el de DuckDuckGo, puede que no ejecuten marcadores `javascript:`.
- Es una herramienta no oficial que depende de la API web privada de Filmin. Si Filmin cambia los nombres de las cookies, su bundle o la API, el bookmarklet puede dejar de funcionar.
- Proyecto personal, sin relación con Filmin.

## Licencia

[MIT](LICENSE). Cubre solo el código de este proyecto, no la API, la marca ni los contenidos de Filmin.
