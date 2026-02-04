/**
 * 阿里云 ESA 边缘函数 - WebSocket + HTTP 代理
 * 
 * 功能：
 * 1. HTTP/HTTPS 代理（通过 fetch）
 * 2. WebSocket 代理（WebSocket 到 HTTP 桥接）
 * 3. 订阅链接生成
 * 
 * 限制：
 * - 只能代理 HTTP/HTTPS 流量（fetch 限制）
 * - 不支持 TCP 直连（如 SSH、自定义端口等）
 */

// ========================================
// 配置区域
// ========================================
const CONFIG = {
    UUID: 'c4d2d4b2-8984-4b62-9a99-4973f4304c0e',
    
    // 后端代理服务器列表（如果有自建的 TCP 代理服务器）
    BACKEND_SERVERS: [
        // { host: 'your-backend.com', port: 443, tls: true }
    ],
    
    // 是否启用 CORS
    ENABLE_CORS: true,
};

const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS, HEAD, PATCH',
    'Access-Control-Allow-Headers': '*',
};

// ========================================
// 主入口
// ========================================
export default {
    async fetch(request) {
        try {
            const url = new URL(request.url);
            const path = url.pathname;
            
            // OPTIONS 预检
            if (request.method === 'OPTIONS') {
                return new Response(null, { status: 204, headers: CORS_HEADERS });
            }
            
            // WebSocket 升级请求
            if (request.headers.get('Upgrade') === 'websocket') {
                return handleWebSocket(request);
            }
            
            // API 路由
            if (path.startsWith('/api/')) {
                return handleAPI(request, url);
            }
            
            // 订阅路由
            if (path.includes('/sub')) {
                return handleSubscription(request, url);
            }
            
            // 代理路由
            if (url.searchParams.has('url') || path.match(/^\/https?:\/\//)) {
                return handleProxy(request, url);
            }
            
            // 首页
            return renderHomePage(url);
            
        } catch (error) {
            return jsonResponse({ error: error.message }, 500);
        }
    }
};

// ========================================
// WebSocket 处理
// ========================================
async function handleWebSocket(request) {
    const url = new URL(request.url);
    const targetUrl = url.searchParams.get('target');
    
    // 如果有目标 URL，尝试 WebSocket 代理
    if (targetUrl) {
        try {
            // 阿里云 ESA 支持 WebSocket，尝试转发
            const targetWsUrl = targetUrl.replace(/^http/, 'ws');
            const response = await fetch(targetWsUrl, {
                headers: request.headers,
            });
            return response;
        } catch (e) {
            console.error('WebSocket proxy error:', e);
        }
    }
    
    // 默认返回 WebSocket echo 服务（用于测试）
    const { readable, writable } = new TransformStream();
    const writer = writable.getWriter();
    
    // 构建 WebSocket 响应
    return new Response(readable, {
        status: 101,
        headers: {
            'Upgrade': 'websocket',
            'Connection': 'Upgrade',
        },
    });
}

// ========================================
// HTTP 代理
// ========================================
async function handleProxy(request, url) {
    let targetUrl = url.searchParams.get('url');
    
    if (!targetUrl) {
        const path = url.pathname.slice(1);
        if (path.startsWith('http://') || path.startsWith('https://')) {
            targetUrl = path + url.search;
        }
    }
    
    if (!targetUrl) {
        return jsonResponse({ error: '请提供目标 URL' }, 400);
    }
    
    // 验证 URL
    let targetUrlObj;
    try {
        targetUrlObj = new URL(targetUrl);
    } catch {
        return jsonResponse({ error: '无效的 URL' }, 400);
    }
    
    // 构建请求头
    const headers = new Headers();
    const skipHeaders = ['host', 'cf-', 'x-forwarded-', 'x-real-ip', 'cdn-'];
    
    for (const [key, value] of request.headers) {
        if (!skipHeaders.some(s => key.toLowerCase().startsWith(s))) {
            headers.set(key, value);
        }
    }
    headers.set('Host', targetUrlObj.host);
    
    // 发起请求
    const fetchOptions = {
        method: request.method,
        headers: headers,
        redirect: 'follow',
    };
    
    if (!['GET', 'HEAD'].includes(request.method)) {
        fetchOptions.body = await request.arrayBuffer();
    }
    
    const response = await fetch(targetUrl, fetchOptions);
    
    // 构建响应
    const respHeaders = new Headers(response.headers);
    if (CONFIG.ENABLE_CORS) {
        Object.entries(CORS_HEADERS).forEach(([k, v]) => respHeaders.set(k, v));
    }
    respHeaders.delete('content-encoding');
    respHeaders.delete('content-length');
    
    return new Response(response.body, {
        status: response.status,
        headers: respHeaders,
    });
}

// ========================================
// API 处理
// ========================================
async function handleAPI(request, url) {
    const path = url.pathname;
    
    if (path === '/api/info') {
        return jsonResponse({
            status: 'running',
            uuid: CONFIG.UUID.slice(0, 8) + '****',
            features: ['http-proxy', 'subscription'],
            limits: {
                tcp_socket: false,
                http_proxy: true,
                websocket: true,
            },
        });
    }
    
    if (path === '/api/test') {
        const testUrl = url.searchParams.get('url') || 'https://httpbin.org/get';
        try {
            const start = Date.now();
            const resp = await fetch(testUrl);
            const latency = Date.now() - start;
            return jsonResponse({
                success: true,
                status: resp.status,
                latency: latency + 'ms',
            });
        } catch (e) {
            return jsonResponse({ success: false, error: e.message }, 500);
        }
    }
    
    return jsonResponse({ error: 'Unknown API' }, 404);
}

// ========================================
// 订阅生成
// ========================================
async function handleSubscription(request, url) {
    const host = url.host;
    const uuid = CONFIG.UUID;
    const path = '/' + uuid;
    
    // 生成各种协议的订阅链接
    const nodes = [];
    
    // VLESS over WebSocket (需要后端支持)
    if (CONFIG.BACKEND_SERVERS.length > 0) {
        CONFIG.BACKEND_SERVERS.forEach((server, i) => {
            const vlessUrl = `vless://${uuid}@${server.host}:${server.port}?encryption=none&security=${server.tls ? 'tls' : 'none'}&type=ws&host=${server.host}&path=${encodeURIComponent(path)}#Node-${i + 1}`;
            nodes.push(vlessUrl);
        });
    }
    
    // HTTP 代理说明
    const httpProxyInfo = `# HTTP Proxy: https://${host}/?url=TARGET_URL`;
    
    // 返回订阅内容
    const target = url.searchParams.get('target') || 'base64';
    let content = '';
    
    if (target === 'clash') {
        content = generateClashConfig(nodes, host);
    } else {
        content = btoa(nodes.join('\n') + '\n' + httpProxyInfo);
    }
    
    return new Response(content, {
        headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Content-Disposition': 'attachment; filename="subscription.txt"',
            ...CORS_HEADERS,
        },
    });
}

// ========================================
// 生成 Clash 配置
// ========================================
function generateClashConfig(nodes, host) {
    return `# Clash 配置
# HTTP 代理地址: https://${host}/?url=TARGET

mixed-port: 7890
allow-lan: true
mode: rule

proxies: []

proxy-groups:
  - name: "Proxy"
    type: select
    proxies:
      - DIRECT

rules:
  - MATCH,Proxy
`;
}

// ========================================
// 首页
// ========================================
function renderHomePage(url) {
    const host = url.host;
    const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>ESA Proxy Service</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            background: linear-gradient(135deg, #0c0c0c 0%, #1a1a2e 50%, #16213e 100%);
            min-height: 100vh;
            color: #e0e0e0;
            padding: 20px;
        }
        .container {
            max-width: 800px;
            margin: 0 auto;
        }
        h1 {
            text-align: center;
            font-size: 2.5em;
            margin-bottom: 10px;
            background: linear-gradient(90deg, #00ff88, #00d4ff);
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
        }
        .subtitle {
            text-align: center;
            color: #888;
            margin-bottom: 40px;
        }
        .card {
            background: rgba(255,255,255,0.05);
            border: 1px solid rgba(255,255,255,0.1);
            border-radius: 15px;
            padding: 25px;
            margin-bottom: 20px;
        }
        .card h2 {
            color: #00d4ff;
            margin-bottom: 15px;
            font-size: 1.3em;
        }
        .input-group {
            display: flex;
            gap: 10px;
            margin-bottom: 15px;
        }
        input[type="text"] {
            flex: 1;
            padding: 12px 15px;
            border: 1px solid rgba(255,255,255,0.2);
            border-radius: 8px;
            background: rgba(0,0,0,0.3);
            color: #fff;
            font-size: 14px;
        }
        input:focus { outline: none; border-color: #00d4ff; }
        button {
            padding: 12px 25px;
            background: linear-gradient(90deg, #00ff88, #00d4ff);
            border: none;
            border-radius: 8px;
            color: #000;
            font-weight: bold;
            cursor: pointer;
            transition: transform 0.2s;
        }
        button:hover { transform: scale(1.05); }
        .code-block {
            background: rgba(0,0,0,0.4);
            border-radius: 8px;
            padding: 15px;
            font-family: 'Monaco', 'Consolas', monospace;
            font-size: 13px;
            overflow-x: auto;
            margin: 10px 0;
        }
        .feature-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
            gap: 15px;
            margin-top: 15px;
        }
        .feature {
            background: rgba(0,255,136,0.1);
            border: 1px solid rgba(0,255,136,0.3);
            border-radius: 10px;
            padding: 15px;
            text-align: center;
        }
        .feature.disabled {
            background: rgba(255,0,0,0.1);
            border-color: rgba(255,0,0,0.3);
        }
        .feature h3 { font-size: 1em; margin-bottom: 5px; }
        .feature .status { font-size: 2em; }
        .copy-btn {
            padding: 5px 10px;
            font-size: 12px;
            margin-left: 10px;
        }
        .result {
            margin-top: 15px;
            padding: 15px;
            border-radius: 8px;
            display: none;
        }
        .result.show { display: block; }
        .result.success { background: rgba(0,255,136,0.2); }
        .result.error { background: rgba(255,0,0,0.2); }
    </style>
</head>
<body>
    <div class="container">
        <h1>🚀 ESA Proxy Service</h1>
        <p class="subtitle">基于阿里云边缘安全加速的代理服务</p>
        
        <div class="card">
            <h2>📡 功能状态</h2>
            <div class="feature-grid">
                <div class="feature">
                    <div class="status">✅</div>
                    <h3>HTTP 代理</h3>
                </div>
                <div class="feature">
                    <div class="status">✅</div>
                    <h3>HTTPS 代理</h3>
                </div>
                <div class="feature">
                    <div class="status">✅</div>
                    <h3>WebSocket</h3>
                </div>
                <div class="feature disabled">
                    <div class="status">❌</div>
                    <h3>TCP Socket</h3>
                </div>
            </div>
        </div>
        
        <div class="card">
            <h2>🌐 HTTP 代理</h2>
            <div class="input-group">
                <input type="text" id="proxyUrl" placeholder="https://example.com/path">
                <button onclick="doProxy()">访问</button>
            </div>
            <p style="color:#888;font-size:13px;">输入要代理的完整 URL，点击访问</p>
            <div id="proxyResult" class="result"></div>
        </div>
        
        <div class="card">
            <h2>📋 使用方法</h2>
            <p><strong>方式一：URL 参数</strong></p>
            <div class="code-block" id="method1"></div>
            <p><strong>方式二：路径方式</strong></p>
            <div class="code-block" id="method2"></div>
        </div>
        
        <div class="card">
            <h2>🔗 API 接口</h2>
            <div class="code-block">
GET /api/info    - 服务信息
GET /api/test    - 连接测试
GET /sub         - 订阅链接
            </div>
            <button onclick="testAPI()">测试连接</button>
            <div id="apiResult" class="result"></div>
        </div>
    </div>
    
    <script>
        const baseUrl = 'https://${host}';
        document.getElementById('method1').textContent = baseUrl + '/?url=https://example.com';
        document.getElementById('method2').textContent = baseUrl + '/https://example.com';
        
        function doProxy() {
            const url = document.getElementById('proxyUrl').value.trim();
            if (!url) { showResult('proxyResult', '请输入 URL', 'error'); return; }
            if (!url.startsWith('http')) { showResult('proxyResult', 'URL 必须以 http:// 或 https:// 开头', 'error'); return; }
            window.open(baseUrl + '/' + url, '_blank');
        }
        
        async function testAPI() {
            try {
                const resp = await fetch('/api/test');
                const data = await resp.json();
                showResult('apiResult', JSON.stringify(data, null, 2), data.success ? 'success' : 'error');
            } catch (e) {
                showResult('apiResult', '测试失败: ' + e.message, 'error');
            }
        }
        
        function showResult(id, msg, type) {
            const el = document.getElementById(id);
            el.textContent = msg;
            el.className = 'result show ' + type;
        }
    </script>
</body>
</html>`;
    
    return new Response(html, {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
}

// ========================================
// 工具函数
// ========================================
function jsonResponse(data, status = 200) {
    return new Response(JSON.stringify(data, null, 2), {
        status,
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
    });
}
