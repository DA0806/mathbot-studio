export function measuredPulsesPerMm(pulses: number, distance: number) {
  if (
    !Number.isFinite(pulses) ||
    !Number.isFinite(distance) ||
    pulses <= 0 ||
    distance <= 0
  )
    throw Error("Pulsos y distancia deben ser positivos");
  return pulses / distance;
}
