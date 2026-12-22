// Frame-exact MP4 export with WebCodecs (H.264) + mp4-muxer.
// Every frame is rendered only after all imagery tiles are loaded, so the output is
// perfectly smooth regardless of how fast this machine renders.
import { Muxer, ArrayBufferTarget } from 'https://cdn.jsdelivr.net/npm/mp4-muxer@5.2.2/+esm';

async function pickCodec(width, height, fps, bitrate) {
  const candidates = ['avc1.640034', 'avc1.640033', 'avc1.640032', 'avc1.64002A', 'avc1.4D0034', 'avc1.42E034'];
  for (const codec of candidates) {
    try {
      const cfg = { codec, width, height, bitrate, framerate: fps, avc: { format: 'avc' } };
      const r = await VideoEncoder.isConfigSupported(cfg);
      if (r.supported) return cfg;
    } catch (_) { /* try next */ }
  }
  throw new Error('This browser cannot encode H.264 at ' + width + 'x' + height + '. Use Chrome or Edge.');
}

export async function exportMp4({ width, height, fps, duration, bitrate, renderFrame, onProgress, signal }) {
  if (!('VideoEncoder' in window)) throw new Error('WebCodecs is not available. Use a recent Chrome or Edge.');
  const cfg = await pickCodec(width, height, fps, bitrate);
  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width, height, frameRate: fps },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });
  let encErr = null;
  const enc = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => { encErr = e; },
  });
  enc.configure({ ...cfg, latencyMode: 'quality', bitrateMode: 'variable' });

  const total = Math.round(duration * fps);
  const t0 = performance.now();
  for (let i = 0; i < total; i++) {
    if (signal?.aborted) { enc.close(); throw new DOMException('Export cancelled', 'AbortError'); }
    if (encErr) throw encErr;
    const canvas = await renderFrame(i, i / fps);
    const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
    enc.encode(frame, { keyFrame: i % (fps * 2) === 0 });
    frame.close();
    while (enc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4));
    const el = (performance.now() - t0) / 1000;
    onProgress?.({ frame: i + 1, total, elapsed: el, eta: (el / (i + 1)) * (total - i - 1) });
  }
  await enc.flush();
  if (encErr) throw encErr;
  enc.close();
  muxer.finalize();
  return new Blob([muxer.target.buffer], { type: 'video/mp4' });
}
