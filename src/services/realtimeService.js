/**
 * Lightweight Server-Sent Events (SSE) hub for zero-delay live broadcasting.
 */
const clients = new Set();

function subscribe(res) {
  clients.add(res);
  res.on('close', () => {
    clients.delete(res);
  });
}

function broadcast(event, payload = {}) {
  const frame = `event: ${event}\ndata: ${JSON.stringify({ ...payload, ts: Date.now() })}\n\n`;
  for (const res of clients) {
    try {
      res.write(frame);
    } catch {
      clients.delete(res);
    }
  }
}

module.exports = {
  subscribe,
  broadcast,
};
