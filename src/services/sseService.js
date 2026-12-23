'use strict';

function createSseService() {
  // Map<ServerResponse, { ip, device, isHost, connectedAt }>
  const sseClients = new Map();

  function getPresenceList() {
    const dedup = new Map();
    for (const info of sseClients.values()) {
      const key = `${info.ip}|${info.device}|${info.isHost ? '1' : '0'}`;
      if (!dedup.has(key)) {
        dedup.set(key, {
          ip: info.ip,
          device: info.device,
          isHost: info.isHost,
          connectedAt: info.connectedAt
        });
      }
    }
    return Array.from(dedup.values());
  }

  function broadcastEvent(event, payload) {
    const msg = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of sseClients.keys()) {
      try {
        res.write(msg);
      } catch (_) {
        sseClients.delete(res);
      }
    }
  }

  function broadcastPresence() {
    broadcastEvent('presence-updated', { devices: getPresenceList() });
  }

  function registerClient(req, res, clientInfo) {
    sseClients.set(res, clientInfo);
    res.write(`event: connected\ndata: ${JSON.stringify({ ts: Date.now(), devices: getPresenceList() })}\n\n`);
    broadcastPresence();

    req.on('close', () => {
      sseClients.delete(res);
      broadcastPresence();
    });
  }

  function closeAll() {
    for (const res of sseClients.keys()) {
      try {
        res.end();
      } catch (_) {}
    }
    sseClients.clear();
  }

  return {
    getPresenceList,
    broadcastEvent,
    broadcastPresence,
    registerClient,
    closeAll
  };
}

module.exports = {
  createSseService
};
