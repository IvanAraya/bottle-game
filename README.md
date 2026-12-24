# Juego de botellas

PWA que hace de árbitro en el juego de ordenar botellas por color. El teléfono queda fijo en horizontal con la cámara hacia las botellas; los jugadores preguntan **"¿Cuántas coinciden?"** y la app responde en voz alta cuántas están en su lugar y si el juego terminó.

## Uso (Android con Chrome)

1. Abre la app, toca **Comenzar** y permite la cámara y el micrófono.
2. Encuadra las dos filas completas. La app las localiza sola; cada marca debe quedar sobre una botella.
3. Si no las encuentra, toca **Encuadre**, arrastra las cuatro esquinas y toca **Fijar**. Para volver al modo automático, toca **Detectar**.
4. Retiren las manos y pregunten. El botón **Consultar** hace lo mismo sin voz.

En **Ajustes** se cambian la frase y la cantidad de botellas por fila. El modo diagnóstico muestra qué botellas coinciden, por lo que revela la solución.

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

- Ambas filas deben tener los mismos colores, sin repetir ninguno dentro de una fila.
- Si algo tapa una botella, la app pide repetir en lugar de dar un número. Excepción conocida: si falta la botella rosa y hay un brazo justo detrás de su puesto, puede confundir la piel con la botella.
- El reconocimiento de voz de Chrome suele enviar el audio a servidores de Google y requiere internet. La imagen de la cámara se procesa en el teléfono y no se envía.
- Android puede emitir un tono cada vez que se reanuda la escucha.
- Sin conexión, la app abre desde la caché y se usa con el botón **Consultar**.
