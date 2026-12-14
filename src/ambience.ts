export function startAmbience() {
  const audio = new AudioContext()
  const samples = Math.floor(audio.sampleRate * 8)
  const bed = audio.createBuffer(2, samples, audio.sampleRate)
  for (let channel = 0; channel < 2; channel++) {
    const values = bed.getChannelData(channel)
    let low = 0
    for (let i = 0; i < samples; i++) {
      low = (low + 0.025 * (Math.random() * 2 - 1)) / 1.025
      values[i] = low * 3.8
    }
    // Match the beginning and end of the loop to keep the sound seamless.
    for (let i = 0; i < 512; i++) {
      const amount = (i + 1) / 512
      values[samples - 512 + i] = values[samples - 512 + i] * (1 - amount) + values[0] * amount
    }
  }
  const source = audio.createBufferSource()
  const volume = audio.createGain()
  source.buffer = bed
  source.loop = true
  source.connect(volume).connect(audio.destination)
  volume.gain.value = 0
  volume.gain.linearRampToValueAtTime(0.13, audio.currentTime + 0.6)
  source.start()
  void audio.resume().catch(() => {})
  return () => {
    volume.gain.cancelScheduledValues(audio.currentTime)
    volume.gain.setTargetAtTime(0, audio.currentTime, 0.06)
    source.stop(audio.currentTime + 0.3)
    source.onended = () => { void audio.close().catch(() => {}) }
  }
}
