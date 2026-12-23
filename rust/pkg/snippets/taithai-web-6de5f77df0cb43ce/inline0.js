
let detector;
export async function detect(source) {
  try {
    detector ??= new BarcodeDetector({ formats: ['qr_code'] });
    return (await detector.detect(source)).find(code => code.rawValue)?.rawValue;
  } catch {}
}
