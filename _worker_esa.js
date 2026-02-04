/**
 * 阿里云 ESA 边缘函数 - 简单代理
 * 修复了兼容性问题，确保可以正常运行
 */

// 配置
const UUID = 'c4d2d4b2-8984-4b62-9a99-4973f4304c0e';

// CORS 头
const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': '*',
};

// 主入口
export default {
    async fetch(request) {
        const url = new URL(request.url);
        const path = url.pathname;
        
        try {
            // OPTIONS 请求
            if (request.method === 'OPTIONS') {
                return new Response(null, { 
                    status: 204, 
                    headers: corsHeaders 
                });
            }
            
            // 首页
            if (path === '/') {
                return homePage(url.host);
            }
            
            // API 测试
            if (path === '/api/test') {
                return new Response(JSON.stringify({
                    status: 'ok',
                    time: new Date().toISOString(),
                    message: '阿里云 ESA 边缘函数运行正常！'
                }), {
                    headers: { 
                        'Content-Type': 'application/json',
                        ...corsHeaders 
                    }
                });
            }
            
            // 代理请求
            if (path === '/proxy' || path.startsWith('/proxy/')) {
                return await handleProxy(request, url);
            }
            
            // URL 参数代理
            if (url.searchParams.has('url')) {
                const targetUrl = url.searchParams.get('url');
                return await proxyFetch(request, targetUrl);
            }
            
            // 路径中的 URL
            if (path.startsWith('/http://') || path.startsWith('/https://')) {
                const targetUrl = path.slice(1) + url.search;
                return await proxyFetch(request, targetUrl);
            }
            
            // 404
            return new Response('Not Found', { status: 404 });
            
        } catch (error) {
            return new Response(JSON.stringify({
                error: error.message,
                stack: error.stack
            }), {
                status: 500,
                headers: { 'Content-Type': 'application/json' }
            });
        }
    }
};

// 处理代理
async function handleProxy(request, url) {
    let targetUrl = url.pathname.replace('/proxy/', '').replace('/proxy', '');
    
    if (!targetUrl || targetUrl === '') {
        targetUrl = url.searchParams.get('url');
    }
    
    if (!targetUrl) {
        return new Response(JSON.stringify({
            error: '请提供目标 URL',
            usage: '/proxy/https://example.com 或 /proxy?url=https://example.com'
        }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' }
        });
    }
    
    // 确保 URL 格式正确
    if (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://')) {
        targetUrl = 'https://' + targetUrl;
    }
    
    return await proxyFetch(request, targetUrl);
}

// 执行代理请求
async function proxyFetch(request, targetUrl) {
    try {
        // 验证 URL
        const targetUrlObj = new URL(targetUrl);
        
        // 构建请求头
        const headers = new Headers();
        const skipHeaders = ['host', 'cf-', 'cdn-', 'x-forwarded', 'x-real-ip'];
        
        for (const [key, value] of request.headers) {
            const lowerKey = key.toLowerCase();
            const shouldSkip = skipHeaders.some(s => lowerKey.startsWith(s) || lowerKey === s);
            if (!shouldSkip) {
                headers.set(key, value);
            }
        }
        
        // 设置目标 Host
        headers.set('Host', targetUrlObj.host);
        headers.set('User-Agent', request.headers.get('User-Agent') || 'Mozilla/5.0');
        
        // 请求配置
        const fetchOptions = {
            method: request.method,
            headers: headers,
            redirect: 'follow',
        };
        
        // 处理请求体
        if (!['GET', 'HEAD'].includes(request.method)) {
            try {
                fetchOptions.body = await request.arrayBuffer();
            } catch (e) {
                // 忽略 body 读取错误
            }
        }
        
        // 发起请求
        const response = await fetch(targetUrl, fetchOptions);
        
        // 构建响应头
        const respHeaders = new Headers();
        for (const [key, value] of response.headers) {
            // 跳过可能导致问题的头
            if (!['content-encoding', 'content-length', 'transfer-encoding'].includes(key.toLowerCase())) {
                respHeaders.set(key, value);
            }
        }
        
        // 添加 CORS
        for (const [key, value] of Object.entries(corsHeaders)) {
            respHeaders.set(key, value);
        }
        
        respHeaders.set('X-Proxy-By', 'Aliyun-ESA');
        
        return new Response(response.body, {
            status: response.status,
            statusText: response.statusText,
            headers: respHeaders,
        });
        
    } catch (error) {
        return new Response(JSON.stringify({
            error: '代理请求失败',
            message: error.message,
            target: targetUrl
        }), {
            status: 502,
            headers: { 
                'Content-Type': 'application/json',
                ...corsHeaders 
            }
        });
    }
}

// 首页
function homePage(host) {
    const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>ESA Proxy</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body {
            font-family: system-ui, -apple-system, sans-serif;
            background: #0a0a1a;
            color: #fff;
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 20px;
        }
        .container {
            background: linear-gradient(145deg, #1a1a2e, #16213e);
            border-radius: 20px;
            padding: 40px;
            max-width: 600px;
            width: 100%;
            box-shadow: 0 20px 60px rgba(0,0,0,0.5);
        }
        h1 {
            text-align: center;
            font-size: 2em;
            margin-bottom: 10px;
            background: linear-gradient(90deg, #00ff88, #00d4ff);
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
        }
        .subtitle {
            text-align: center;
            color: #666;
            margin-bottom: 30px;
        }
        .status {
            background: rgba(0,255,136,0.1);
            border: 1px solid rgba(0,255,136,0.3);
            border-radius: 10px;
            padding: 15px;
            text-align: center;
            margin-bottom: 20px;
        }
        .status .dot {
            display: inline-block;
            width: 10px;
            height: 10px;
            background: #00ff88;
            border-radius: 50%;
            margin-right: 10px;
            animation: pulse 2s infinite;
        }
        @keyframes pulse {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.5; }
        }
        .input-group {
            display: flex;
            gap: 10px;
            margin-bottom: 20px;
        }
        input {
            flex: 1;
            padding: 15px;
            border: 1px solid #333;
            border-radius: 10px;
            background: rgba(0,0,0,0.3);
            color: #fff;
            font-size: 14px;
        }
        input:focus {
            outline: none;
            border-color: #00d4ff;
        }
        button {
            padding: 15px 30px;
            background: linear-gradient(90deg, #00ff88, #00d4ff);
            border: none;
            border-radius: 10px;
            color: #000;
            font-weight: bold;
            cursor: pointer;
            transition: transform 0.2s;
        }
        button:hover {
            transform: scale(1.05);
        }
        .examples {
            background: rgba(0,0,0,0.2);
            border-radius: 10px;
            padding: 20px;
        }
        .examples h3 {
            color: #00d4ff;
            margin-bottom: 15px;
        }
        .example {
            background: rgba(0,0,0,0.3);
            padding: 10px 15px;
            border-radius: 5px;
            margin: 10px 0;
            font-family: monospace;
            font-size: 13px;
            word-break: break-all;
        }
        .result {
            margin-top: 20px;
            padding: 15px;
            border-radius: 10px;
            display: none;
        }
        .result.show { display: block; }
        .result.success { background: rgba(0,255,136,0.2); }
        .result.error { background: rgba(255,68,68,0.2); }
    </style>
</head>
<body>
    <div class="container">
        <h1>🚀 ESA Proxy</h1>
        <p class="subtitle">阿里云边缘安全加速 HTTP 代理</p>
        
        <div class="status">
            <span class="dot"></span>
            服务运行中
        </div>
        
        <div class="input-group">
            <input type="text" id="url" placeholder="输入要访问的网址，如 https://example.com">
            <button onclick="go()">访问</button>
        </div>
        
        <div id="result" class="result"></div>
        
        <div class="examples">
            <h3>📖 使用方法</h3>
            <p>方式一：路径代理</p>
            <div class="example">https://${host}/proxy/https://example.com</div>
            <p>方式二：参数代理</p>
            <div class="example">https://${host}/?url=https://example.com</div>
            <p>方式三：直接路径</p>
            <div class="example">https://${host}/https://example.com</div>
        </div>
    </div>
    
    <script>
        function go() {
            const url = document.getElementById('url').value.trim();
            if (!url) {
                showResult('请输入网址', 'error');
                return;
            }
            let targetUrl = url;
            if (!url.startsWith('http')) {
                targetUrl = 'https://' + url;
            }
            window.open('/proxy/' + targetUrl, '_blank');
        }
        
        function showResult(msg, type) {
            const el = document.getElementById('result');
            el.textContent = msg;
            el.className = 'result show ' + type;
        }
        
        document.getElementById('url').addEventListener('keypress', (e) => {
            if (e.key === 'Enter') go();
        });
        
        // 测试连接
        fetch('/api/test')
            .then(r => r.json())
            .then(d => console.log('Service status:', d))
            .catch(e => console.error('Service error:', e));
    </script>
</body>
</html>`;
    
    return new Response(html, {
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
}
