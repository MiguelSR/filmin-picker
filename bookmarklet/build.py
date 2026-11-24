#!/usr/bin/env python3
"""Genera bookmarklet/install.html (y bookmarklet.txt) a partir de picker.js.

    python3 bookmarklet/build.py

Luego abre install.html y arrastra el botón a la barra de marcadores.
"""
import html
import re
from pathlib import Path
from urllib.parse import quote

HERE = Path(__file__).parent
src = (HERE / "picker.js").read_text(encoding="utf-8")

# Minificado conservador: quita el comentario de cabecera, líneas de comentario y sangría.
src = re.sub(r"^\s*/\*.*?\*/\s*", "", src, count=1, flags=re.S)
lines = []
for line in src.splitlines():
    s = line.strip()
    if not s or s.startswith("//"):
        continue
    lines.append(s)
code = "\n".join(lines)

bookmarklet = "javascript:" + quote(code, safe="()[]{}=;:,.!?*+-_/'~@$|^")
(HERE / "bookmarklet.txt").write_text(bookmarklet, encoding="utf-8")

page = f"""<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Filmin Picker</title>
<style>
  :root {{ color-scheme: light dark; --bg:#f6f5f2; --fg:#1c1b1f; --muted:#6b6870; --card:#fff; --line:#e3e1dc; --accent:#e8384f; }}
  @media (prefers-color-scheme: dark) {{ :root {{ --bg:#111113; --fg:#eceae6; --muted:#9a979f; --card:#1a1a1d; --line:#2c2c31; }} }}
  body {{ margin:0; background:var(--bg); color:var(--fg); font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; }}
  main {{ max-width:640px; margin:0 auto; padding:48px 16px; }}
  h1 {{ font-size:28px; margin:0 0 6px; }}
  p.lead {{ color:var(--muted); margin:0 0 28px; }}
  .drag {{ display:inline-block; padding:12px 20px; border-radius:10px; background:var(--accent); color:#fff; font-weight:650; text-decoration:none; cursor:grab; }}
  ol {{ background:var(--card); border:1px solid var(--line); border-radius:12px; padding:20px 20px 20px 40px; }}
  li + li {{ margin-top:8px; }}
  small {{ color:var(--muted); }}
  code {{ font-size:.9em; }}
</style>
</head>
<body>
<main>
  <h1>🎬 Filmin Picker</h1>
  <p class="lead">Elige algo de tu lista «Ver después» según el tiempo que tengas. Usa la sesión de Filmin de tu navegador; no guarda ni envía credenciales a ningún sitio.</p>
  <p><a class="drag" href="{html.escape(bookmarklet, quote=True)}" onclick="alert('Arrástrame a la barra de marcadores 🙂'); return false;">🎬 Filmin Picker</a></p>
  <ol>
    <li>Arrastra el botón rojo a tu barra de marcadores (⌘⇧B la muestra en Chrome).</li>
    <li>Ve a <a href="https://www.filmin.es/">filmin.es</a> con tu sesión iniciada.</li>
    <li>Pulsa el marcador. Se abre un panel: escribe el tiempo (<code>90</code>, <code>1h30</code>, <code>2h</code>…) y elige.</li>
  </ol>
  <p><small>Esc o un segundo clic en el marcador cierran el panel. La lista se guarda 1 hora en caché; «Recargar lista» fuerza la descarga.
  Tamaño del bookmarklet: {len(bookmarklet):,} caracteres.</small></p>
</main>
</body>
</html>
"""
(HERE / "install.html").write_text(page, encoding="utf-8")
print(f"OK → {HERE / 'install.html'}  ({len(bookmarklet):,} chars)")
