/** The live line: a small WebSocket server on top of node:http. Text messages only, no extensions. */
import { createHash } from 'node:crypto';

const MAGIC = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const TEXT = 1, BINARY = 2, CLOSE = 8, PING = 9, PONG = 10;
const utf8 = new TextDecoder('utf-8', { fatal: true });

export function frame(op, data) {
  const n = data.length, head = Buffer.alloc(n < 126 ? 2 : n < 65_536 ? 4 : 10);
  head[0] = 0x80 | op;
  if (n < 126) head[1] = n;
  else if (n < 65_536) { head[1] = 126; head.writeUInt16BE(n, 2); }
  else { head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([head, data]);
}

/** Say no before the line is open. */
export function refuse(socket, status, reason) {
  socket.on('error', () => socket.destroy()); socket.resume();
  socket.end(`HTTP/1.1 ${status} ${reason}\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`); setTimeout(() => socket.destroy(), 1000).unref();
}

export const wants = req => req.method === 'GET' && /^websocket$/i.test(req.headers.upgrade ?? '') && req.headers['sec-websocket-version'] === '13'
  && Buffer.from(req.headers['sec-websocket-key'] ?? '', 'base64').length === 16;

/** Open the line. `onMessage` gets text, `onClose` comes exactly once. */
export function accept(req, socket, rest, { max = 16_384, behind = 2_000_000, onMessage, onClose }) {
  const key = createHash('sha1').update(req.headers['sec-websocket-key'] + MAGIC).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${key}\r\n\r\n`);
  socket.setNoDelay(true); socket.setTimeout(0);
  let left = rest?.length ? rest : Buffer.alloc(0), parts = [], size = 0, over = false;
  const line = { heard: Date.now(), open: true,
    send(text) {
      if (over) return;
      if (socket.writableLength > behind) return socket.destroy();     // cannot keep up: it reconnects and gets a fresh wall
      socket.write(frame(TEXT, Buffer.from(text)));
    },
    ping() { if (!over) socket.write(frame(PING, Buffer.alloc(0))); },
    close(code = 1000) {
      if (over) return; over = true; line.open = false;
      const why = Buffer.alloc(2); why.writeUInt16BE(code); socket.end(frame(CLOSE, why)); setTimeout(() => socket.destroy(), 1000).unref();
    } };

  function read() {
    while (!over && left.length >= 2) {
      const [a, b] = left, op = a & 15, last = !!(a & 128); let n = b & 127, at = 2;
      if (a & 0x70 || !(b & 128)) return line.close(1002);              // no extensions, and browsers always mask
      if (n === 126) { if (left.length < 4) return; n = left.readUInt16BE(2); at = 4; }
      else if (n === 127) { if (left.length < 10) return; const big = left.readBigUInt64BE(2); if (big > BigInt(max)) return line.close(1009); n = Number(big); at = 10; }
      if (op >= 8 && (!last || n > 125)) return line.close(1002);
      if (n > max || (op < 8 && size + n > max)) return line.close(1009);
      if (left.length < at + 4 + n) return;
      const mask = left.subarray(at, at + 4), data = Buffer.from(left.subarray(at + 4, at + 4 + n)); left = left.subarray(at + 4 + n);
      for (let i = 0; i < n; i++) data[i] ^= mask[i & 3];
      line.heard = Date.now();
      if (op === CLOSE) return line.close(1000);
      if (op === PING) { socket.write(frame(PONG, data)); continue; }
      if (op === PONG) continue;
      if (op === BINARY) return line.close(1003);
      if (op === TEXT ? parts.length : op !== 0 || !parts.length) return line.close(1002);
      parts.push(data); size += n; if (!last) continue;
      let text; try { text = utf8.decode(Buffer.concat(parts)); } catch { return line.close(1007); }
      parts = []; size = 0; onMessage(text);
    }
  }
  socket.on('data', d => { left = left.length ? Buffer.concat([left, d]) : d; read(); });
  socket.on('error', () => socket.destroy());
  socket.on('end', () => socket.end());                                 // gone without a goodbye: do not keep our half open
  socket.once('close', () => { over = true; line.open = false; onClose(); });
  if (left.length) setImmediate(read);
  return line;
}
