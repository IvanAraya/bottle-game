// Reglas del juego: cuándo una lectura es fiable y qué se dice en voz alta.

export function answerFor(count, n) {
  if (count === n) return `¡Coinciden las ${n}! El juego terminó.`;
  if (count === 0) return 'No coincide ninguna botella. El juego continúa.';
  if (count === 1) return 'Coincide 1 botella. El juego continúa.';
  return `Coinciden ${count} botellas. El juego continúa.`;
}

export const UNSURE_ANSWER = 'No veo bien las botellas. Retiren las manos e intenten de nuevo.';

// Acumula lecturas y solo entrega una cuando se repite idéntica varias veces seguidas.
export function createConsensus(needed = 4) {
  let key = null, streak = 0;
  return (reading) => {
    if (!reading.ok) { key = null; streak = 0; return null; }
    const next = reading.mapping.join();
    streak = next === key ? streak + 1 : 1;
    key = next;
    return streak >= needed ? reading : null;
  };
}
