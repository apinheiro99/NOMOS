/** The toolbar icon: the NOMOS N in colour when wake-ups are on, plain grey when they are off. */
export function iconImages(on: boolean): Record<string, ImageData> {
  const images: Record<string, ImageData> = {};
  for (const size of [16, 32]) {
    const canvas = new OffscreenCanvas(size, size);
    const g = canvas.getContext("2d")!;
    const k = size / 24;
    g.fillStyle = on ? "#6c5ce7" : "#5b6075";
    g.beginPath();
    g.roundRect(0, 0, size, size, 6 * k);
    g.fill();
    g.strokeStyle = on ? "#ffffff" : "#aeb3c6";
    g.lineWidth = 2.4 * k;
    g.lineJoin = "round";
    g.stroke(new Path2D(`M${7 * k} ${17 * k}V${7 * k}l${10 * k} ${10 * k}V${7 * k}`));
    images[String(size)] = g.getImageData(0, 0, size, size);
  }
  return images;
}
