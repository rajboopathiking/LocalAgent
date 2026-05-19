import http from 'http';
import os from 'os';
import { getLlama, LlamaChatSession } from "node-llama-cpp";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Port for the backend server
const PORT = 3001;
const HOST = '0.0.0.0'; // Bind to all interfaces so LAN devices (phones) can connect

// Detect LAN IP for display purposes
function getLanIp() {
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
        for (const net of nets[name]) {
            if (net.family === 'IPv4' && !net.internal) return net.address;
        }
    }
    return 'unknown';
}

// Path to the model
const modelPath = join(__dirname, "models", "hf_bartowski_Llama-3.2-3B-Instruct.LLAMA-3.2-3B-INSTRUCT-IQ3_M.GGUF.gguf");

console.log("=========================================");
console.log("       LAGENT (LOCAL AGENT) BACKEND       ");
console.log("=========================================");
console.log(`[Lagent] Initializing Llama instance...`);

let llama, model, context, session;

try {
    llama = await getLlama();
    console.log(`[Lagent] Llama instance initialized.`);
    console.log(`[Lagent] Loading model from: ${modelPath}`);
    model = await llama.loadModel({ modelPath, gpuLayers: 999 });
    console.log(`[Lagent] Model loaded successfully!`);
    
    console.log(`[Lagent] Creating Llama context...`);
    context = await model.createContext({
        contextSize: 4096,
        flashAttention: true
    });
    console.log(`[Lagent] Context created (Size: 4096).`);
    
    console.log(`[Lagent] Creating Chat Session...`);
    session = new LlamaChatSession({ contextSequence: context.getSequence() });
    console.log(`[Lagent] Chat Session initialized and ready.`);
} catch (error) {
    console.error("[Lagent] ERROR initializing Llama engine:", error);
    process.exit(1);
}

const server = http.createServer(async (req, res) => {
    // Add CORS headers
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    // Preflight request handler
    if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
    }

    // Health check endpoint
    if (req.url === '/api/health' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok', model: 'Llama-3.2-3B-Instruct' }));
        return;
    }

    // Reset session history endpoint
    if (req.url === '/api/reset' && req.method === 'POST') {
        try {
            console.log(`[Lagent] Resetting chat session history...`);
            session.resetChatHistory();
            console.log(`[Lagent] Chat history reset successfully.`);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, message: 'Chat history reset successfully' }));
        } catch (error) {
            console.error("[Lagent] Error resetting history:", error);
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: error.message }));
        }
        return;
    }

    // Chat completion endpoint — SSE streaming (for Web clients)
    if (req.url === '/api/chat' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body);
                const prompt = parsed.prompt;

                if (!prompt) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'Prompt is required' }));
                    return;
                }

                console.log(`\n[Lagent] User Prompt: "${prompt}"`);
                console.log(`[Lagent] Generating SSE streaming response...`);

                // Set headers for Server-Sent Events (SSE)
                res.writeHead(200, {
                    'Content-Type': 'text/event-stream',
                    'Cache-Control': 'no-cache',
                    'Connection': 'keep-alive',
                    'Transfer-Encoding': 'identity',
                    'Access-Control-Allow-Origin': '*'
                });

                res.write(`data: ${JSON.stringify({ type: 'start' })}\n\n`);

                let fullResponse = '';
                await session.prompt(prompt, {
                    onTextChunk: (chunk) => {
                        fullResponse += chunk;
                        res.write(`data: ${JSON.stringify({ type: 'token', token: chunk })}\n\n`);
                    }
                });

                console.log(`[Lagent] Generation complete! Response length: ${fullResponse.length} chars.`);
                res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
                res.end();
            } catch (error) {
                console.error("[Lagent] Error generating response:", error);
                if (!res.headersSent) {
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: error.message }));
                } else {
                    res.write(`data: ${JSON.stringify({ type: 'error', error: error.message })}\n\n`);
                    res.end();
                }
            }
        });
        return;
    }

    // Chat completion endpoint — Full JSON response (for React Native / mobile clients)
    if (req.url === '/api/chat/complete' && req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body);
                const prompt = parsed.prompt;

                if (!prompt) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'Prompt is required' }));
                    return;
                }

                console.log(`\n[Lagent] User Prompt (native): "${prompt}"`);
                console.log(`[Lagent] Generating full response (non-streaming)...`);

                let fullResponse = '';
                await session.prompt(prompt, {
                    onTextChunk: (chunk) => {
                        fullResponse += chunk;
                    }
                });

                console.log(`[Lagent] Generation complete! Response length: ${fullResponse.length} chars.`);
                res.writeHead(200, {
                    'Content-Type': 'application/json',
                    'Access-Control-Allow-Origin': '*'
                });
                res.end(JSON.stringify({ type: 'complete', response: fullResponse }));
            } catch (error) {
                console.error("[Lagent] Error generating response:", error);
                if (!res.headersSent) {
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: error.message }));
                }
            }
        });
        return;
    }

    // Default 404 handler
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Endpoint not found' }));
});

server.listen(PORT, HOST, () => {
    const lanIp = getLanIp();
    console.log(`=========================================`);
    console.log(`[Lagent] Server running!`);
    console.log(`[Lagent] Local:   http://localhost:${PORT}`);
    console.log(`[Lagent] Network: http://${lanIp}:${PORT}  <-- use this in the app on a real device`);
    console.log(`[Lagent] Android Emulator: http://10.0.2.2:${PORT}`);
    console.log(`[Lagent] - Chat SSE API:     POST http://localhost:${PORT}/api/chat`);
    console.log(`[Lagent] - Chat Full API:    POST http://localhost:${PORT}/api/chat/complete`);
    console.log(`[Lagent] - Reset API:        POST http://localhost:${PORT}/api/reset`);
    console.log(`[Lagent] - Health API:       GET  http://localhost:${PORT}/api/health`);
    console.log(`=========================================`);
});
