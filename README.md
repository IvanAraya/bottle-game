# Juego de botellas

PWA que hace de árbitro en el juego de ordenar botellas por color. El teléfono queda fijo en horizontal con la cámara hacia las botellas; los jugadores preguntan **"¿Cuántas coinciden?"** y la app responde en voz alta cuántas están en su lugar y si el juego terminó.

## Uso (Android con Chrome)

1. Abre la app, toca **Comenzar** y permite la cámara y el micrófono.
2. Pongan el teléfono **detrás de la caja**, del lado abierto, con la pantalla hacia los jugadores.
3. Muévanlo hasta que el borde superior de la caja quede sobre la línea. Al localizar las botellas aparecen siluetas iguales; entonces toquen **Iniciar juego**.
4. Retiren las manos y pregunten. El botón **Consultar** hace lo mismo sin voz.

La pantalla nunca muestra la imagen de la cámara: solo contornos por encima de la línea, y nada real de la fila secreta. Si no localiza las botellas, **Ajuste manual** permite marcar la primera y la última de arriba.

En **Ajustes** se cambian la cámara, la frase y la cantidad de botellas por fila.

### Con árbitro

La cámara **trasera** muestra la imagen en color, así que quien sostiene el teléfono ve la solución. **Encuadre** permite arrastrar las cuatro esquinas, y el modo diagnóstico indica qué botellas coinciden.

## Publicación

1. En GitHub: *Settings → Pages → Source → GitHub Actions*.
2. Integra los cambios en `main`. El flujo ejecuta las pruebas y publica el sitio.

## Desarrollo

Sin dependencias ni compilación. Requiere Node 22 para las pruebas.

```
npm start   # http://localhost:8080
npm test
```

La cámara y el micrófono solo funcionan en `localhost` o con HTTPS.

## Límites

- Quien coloca la fila secreta conoce la solución, salvo que lo haga sin mirar.
- La cámara frontal suele tener menor calidad: conviene buena luz sobre las botellas.
- La cámara permanece encendida durante la partida.
- Ambas filas deben tener los mismos colores, sin repetir ninguno dentro de una fila.
- Si algo tapa una botella, la app pide repetir en lugar de dar un número. Excepción conocida: si falta la botella rosa y hay un brazo justo detrás de su puesto, puede confundir la piel con la botella.
- El reconocimiento de voz de Chrome suele enviar el audio a servidores de Google y requiere internet. La imagen de la cámara se procesa en el teléfono y no se envía.
- Android puede emitir un tono cada vez que se reanuda la escucha.
- Sin conexión, la app abre desde la caché y se usa con el botón **Consultar**.
