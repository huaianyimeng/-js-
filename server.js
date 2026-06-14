// server.js
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');
const { SerialPort } = require('serialport');
const winston = require('winston');
const axios = require('axios');
const low = require('lowdb');
const FileSync = require('lowdb/adapters/FileSync');

// ========== 1. 本地待办数据库初始化 ==========
const adapter = new FileSync('todo-db.json');
const db = low(adapter);
db.defaults({ todoList: [] }).write();

// ========== 2. 日志（仅控制台，不写文件） ==========
const logger = winston.createLogger({
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
        winston.format.printf(log => '[' + log.timestamp + '] ' + log.message)
      )
    })
  ]
});

// ========== 3. HTTP服务 + 静态文件托管 + WebSocket ==========

const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg':  'image/svg+xml',
  '.ico':  'image/x-icon',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.woff2':'font/woff2',
};

const server = http.createServer((req, res) => {
  let url = req.url;

  // Root → serve index.html
  if (url === '/' || url === '/index.html') {
    url = '/index.html';
  }

  const filePath = path.join(PUBLIC_DIR, url === '/' ? 'index.html' : url);

  // Security: prevent directory traversal
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  const ext = path.extname(filePath);
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.readFile(filePath, (err, data) => {
    if (err) {
      // Fallback to index.html for SPA-like behaviour
      fs.readFile(path.join(PUBLIC_DIR, 'index.html'), (err2, data2) => {
        if (err2) {
          res.writeHead(500);
          res.end('Internal Server Error');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(data2);
      });
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
});
const io = new Server(server);

// 全局串口实例
let serialPortInstance = null;

// 监听前端页面连接
io.on('connection', socket => {
  console.log('前端网页已连接');

  // 扫描本机所有串口
  socket.on('scan-port', async () => {
    const ports = await SerialPort.list();
    socket.emit('port-list', ports);
  });

  // 打开指定串口
  socket.on('open-port', ({ path, baudRate }) => {
    if (serialPortInstance?.isOpen) serialPortInstance.close();
    serialPortInstance = new SerialPort({ path, baudRate });

    serialPortInstance.on('open', () => {
      socket.emit('port-status', { open: true, path });
      logger.info('串口 ' + path + ' 已打开，波特率' + baudRate);
    });

    // ---------- KeyskingUart 风格接收: 5ms空闲检测判帧 ----------
    // 每次 data 事件将数据追加到接收缓冲区，同时重置 5ms 空闲定时器。
    // 5ms 内没有新数据到来，认为一帧结束，将缓冲区整体发出。
    let frameBuffer = Buffer.alloc(0);
    let frameTimer = null;
    const IDLE_MS = 5;

    function flushFrame() {
      if (frameBuffer.length === 0) return;
      const hex = frameBuffer.toString('hex').toUpperCase();
      logger.info(`接收一帧 [${path}] (${frameBuffer.length}B): ${hex}`);
      io.emit('serial-data', {
        path,
        hex,
        len: frameBuffer.length,
        raw: Array.from(frameBuffer)
      });
      frameBuffer = Buffer.alloc(0);
    }

    serialPortInstance.on('data', buf => {
      // 追加到帧缓冲区
      frameBuffer = Buffer.concat([frameBuffer, buf]);

      // 重置空闲定时器 (5ms 无新数据 → 帧结束)
      if (frameTimer) clearTimeout(frameTimer);
      frameTimer = setTimeout(flushFrame, IDLE_MS);
    });

    serialPortInstance.on('error', err => {
      logger.error('串口异常: ' + err.message);
      socket.emit('port-error', err.message);
    });

    // 关闭串口时刷出残留帧
    serialPortInstance.on('close', () => {
      if (frameTimer) {
        clearTimeout(frameTimer);
        frameTimer = null;
      }
      flushFrame();
    });
  });

  // 关闭串口
  socket.on('close-port', () => {
    if (serialPortInstance?.isOpen) serialPortInstance.close();
    socket.emit('port-status', { open: false });
    logger.info('串口已手动关闭');
  });

  // 待办新增
  socket.on('add-todo', text => {
    db.get('todoList').push({ 
      text, 
      time: new Date().toLocaleString(),
      completed: false
    }).write();
    socket.emit('todo-update', db.get('todoList').value());
  });

  // 待办勾选/取消勾选
  socket.on('toggle-todo', index => {
    const todoList = db.get('todoList').value();
    if (todoList[index]) {
      todoList[index].completed = !todoList[index].completed;
      db.set('todoList', todoList).write();
      socket.emit('todo-update', db.get('todoList').value());
    }
  });

  // 待办删除
  socket.on('delete-todo', index => {
    db.get('todoList').splice(index, 1).write();
    socket.emit('todo-update', db.get('todoList').value());
  });

  // 获取全部待办
  socket.on('get-todo-list', () => {
    socket.emit('todo-update', db.get('todoList').value());
  });

  // 请求天气（适配心知天气返回格式）
  socket.on('get-weather', async city => {
    try {
      const res = await axios.get('https://api.seniverse.com/v3/weather/now.json', {
        params: {
          key: process.env.SENIVERSE_KEY || 'SV3-x58SEYkvCV5rn',
          location: city,
          language: 'zh-Hans',
          unit: 'c'
        }
      });
      socket.emit('weather-result', res.data);
    } catch (e) {
      socket.emit('weather-result', { err: '天气接口请求失败：' + (e.message || '网络异常') });
    }
  });

  // 客户端断开连接时自动关闭串口
  socket.on('disconnect', () => {
    console.log('前端网页已断开');
    if (serialPortInstance?.isOpen) {
      serialPortInstance.close();
      logger.info('客户端断开，串口已自动关闭');
    }
  });
});

// 启动服务
const PORT = 3000;
server.listen(PORT, () => {
  console.log('本地服务启动完成，浏览器打开 http://127.0.0.1:' + PORT);
});