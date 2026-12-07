// JSON body parser for the /api/* layer, the JSON counterpart to server.js's
// readFormBody() (which parses application/x-www-form-urlencoded).

/** Reads and parses a JSON request body (capped at 1MB). Resolves {} on any error. */
function readJsonBody(req) {
    return new Promise((resolve) => {
        let data = "";
        let tooBig = false;
        req.on("data", (chunk) => {
            data += chunk;
            if (data.length > 1e6) { tooBig = true; req.destroy(); }
        });
        req.on("end", () => {
            if (tooBig || !data) return resolve({});
            try {
                resolve(JSON.parse(data));
            } catch {
                resolve({});
            }
        });
        req.on("error", () => resolve({}));
    });
}

/**
 * Reads a raw request body up to `maxBytes`. Resolves `null` when it is bigger, else a Buffer
 * (empty on error). By default an oversized body cuts the connection; with `drain` (a byte count)
 * the rest is read and thrown away up to that many bytes in all, so the caller can still answer
 * 413 instead of the client seeing a network error - past `drain` the connection is cut after all.
 */
function readRawBody(req, maxBytes, { drain = 0 } = {}) {
    return new Promise((resolve) => {
        const declared = Number(req.headers && req.headers["content-length"]);
        const cutAt = Math.max(maxBytes, drain);
        if (Number.isFinite(declared) && declared > cutAt) {
            req.destroy();
            return resolve(null);
        }
        const chunks = [];
        let size = 0;
        let tooBig = false;
        req.on("data", (chunk) => {
            size += chunk.length;
            if (size > cutAt) { tooBig = true; req.destroy(); return; }
            if (tooBig) return;
            if (size > maxBytes) {
                tooBig = true;
                chunks.length = 0;
                if (!drain) req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on("end", () => resolve(tooBig ? null : Buffer.concat(chunks)));
        req.on("close", () => { if (tooBig) resolve(null); });
        req.on("error", () => resolve(tooBig ? null : Buffer.alloc(0)));
    });
}

module.exports = { readJsonBody, readRawBody };
