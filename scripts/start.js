#!/usr/bin/env node

const { spawn } = require('child_process');
const http = require('http');
const path = require('path');

const projectDir = path.join(__dirname, '..');
const startPort = 5173;
const endPort = 5178;

// 检查端口是否可用
function isPortAvailable(port) {
    return new Promise((resolve) => {
        const server = http.createServer();
        
        server.once('error', (err) => {
            if (err.code === 'EADDRINUSE') {
                resolve(false);
            } else {
                resolve(false);
            }
        });
        
        server.once('listening', () => {
            server.close();
            resolve(true);
        });
        
        server.listen(port);
    });
}

// 查找可用端口
async function findAvailablePort() {
    for (let port = startPort; port <= endPort; port++) {
        const available = await isPortAvailable(port);
        if (available) {
            return port;
        }
        console.log(`端口 ${port} 被占用，尝试下一个...`);
    }
    return null;
}

// 启动开发服务器
function startDevServer(port) {
    console.log(`\n🚀 启动开发服务器，端口: ${port}\n`);
    
    const vite = spawn('npx', ['vite', '--port', port.toString(), '--host', '0.0.0.0'], {
        cwd: projectDir,
        stdio: 'inherit',
        shell: true
    });
    
    vite.on('error', (err) => {
        console.error('启动失败:', err);
        process.exit(1);
    });
    
    vite.on('exit', (code) => {
        process.exit(code);
    });
}

// 主函数
async function main() {
    console.log('🔍 检查可用端口...\n');
    
    const port = await findAvailablePort();
    
    if (port) {
        console.log(`✅ 找到可用端口: ${port}`);
        startDevServer(port);
    } else {
        console.error(`\n❌ 没有找到可用端口 (${startPort}-${endPort})`);
        console.log('\n提示: 请关闭占用端口的进程后重试');
        console.log('可以使用以下命令查看占用端口的进程:');
        console.log('  lsof -i :5173-5178');
        process.exit(1);
    }
}

main().catch(err => {
    console.error('发生错误:', err);
    process.exit(1);
});
