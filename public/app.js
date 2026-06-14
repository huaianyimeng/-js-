/* ============================================================
   UI/UX Pro Max — 前端交互: serial-dashboard（我的百宝箱）
   ============================================================ */

(function () {
  'use strict';

  // 补零工具
  function pad(n, len) {
    len = len || 2;
    var s = String(n);
    while (s.length < len) s = '0' + s;
    return s;
  }

  // ============================================================
  // 1. Toast Notification System
  // ============================================================

  const ToastType = {
    SUCCESS: 'success',
    ERROR: 'error',
    WARNING: 'warning',
    INFO: 'info'
  };

  const toastContainer = (function createContainer() {
    const el = document.createElement('div');
    el.className = 'toast-container';
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
    return el;
  })();

  function showToast(message, type, duration) {
    type = type || ToastType.INFO;
    duration = duration || 4000;

    const icons = {
      success: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>',
      error: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
      warning: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
      info: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>'
    };

    var toast = document.createElement('div');
    toast.className = 'toast toast--' + type;
    toast.setAttribute('role', 'alert');
    toast.innerHTML =
      '<div class="toast-icon">' + (icons[type] || icons.info) + '</div>' +
      '<div class="toast-message">' + escapeHtml(message) + '</div>' +
      '<button class="toast-close" aria-label="关闭通知">' +
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
      '</button>';

    toastContainer.appendChild(toast);

    var closeBtn = toast.querySelector('.toast-close');
    closeBtn.addEventListener('click', function () {
      removeToast(toast);
    });

    var timer = setTimeout(function () {
      removeToast(toast);
    }, duration);

    function removeToast(el) {
      clearTimeout(timer);
      if (el.classList.contains('removing')) return;
      el.classList.add('removing');
      el.addEventListener('animationend', function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      });
    }
  }

  function escapeHtml(str) {
    var div = document.createElement('div');
    div.appendChild(document.createTextNode(str));
    return div.innerHTML;
  }

  // ============================================================
  // 2. Socket.IO Connection
  // ============================================================

  var socket = io();

  // ============================================================
  // Sidebar Navigation
  // ============================================================

  var sidebarLinks = document.querySelectorAll('.sidebar-link');
  var contentPanels = {
    serial: document.getElementById('section-serial'),
    'weather-todo': document.getElementById('section-weather-todo'),
    converter: document.getElementById('section-converter')
  };

  function switchSection(sectionId) {
    // Hide all panels
    for (var key in contentPanels) {
      if (contentPanels[key]) {
        contentPanels[key].style.display = (key === sectionId) ? 'flex' : 'none';
      }
    }
    // Update nav active state
    for (var i = 0; i < sidebarLinks.length; i++) {
      var link = sidebarLinks[i];
      var target = link.getAttribute('data-section');
      if (target === sectionId) {
        link.classList.add('sidebar-link--active');
      } else {
        link.classList.remove('sidebar-link--active');
      }
    }
  }

  // Click handler for nav links
  for (var i = 0; i < sidebarLinks.length; i++) {
    (function (link) {
      link.addEventListener('click', function (e) {
        e.preventDefault();
        var section = this.getAttribute('data-section');
        if (section) switchSection(section);
        // Update URL hash
        history.pushState(null, '', '#' + this.getAttribute('href').slice(1));
      });
    })(sidebarLinks[i]);
  }

  // Initialize: show section based on URL hash or default to serial
  var initialSection = 'serial';
  if (window.location.hash) {
    var hashMap = { '#serial': 'serial', '#weather-todo': 'weather-todo', '#converter': 'converter' };
    if (hashMap[window.location.hash]) initialSection = hashMap[window.location.hash];
  }
  switchSection(initialSection);

  // ============================================================
  // 3. Serial Port Module
  // ============================================================

  // 接收数据记录数组 (供导出用)
  var receivedRecords = [];

  var scanPortBtn = document.getElementById('scanPortBtn');
  var portSelect = document.getElementById('portSelect');
  var baudRateSelect = document.getElementById('baudRateSelect');
  var openPortBtn = document.getElementById('openPortBtn');
  var closePortBtn = document.getElementById('closePortBtn');
  var portStatusEl = document.getElementById('portStatus');
  var serialDataEl = document.getElementById('serialData');
  var clearSerialBtn = document.getElementById('clearSerialBtn');
  var exportSerialBtn = document.getElementById('exportSerialBtn');
  var sidebarSerialBadge = document.getElementById('sidebarSerialBadge');

  // Clear serial display (keyskingUart 风格清空接收)
  clearSerialBtn.addEventListener('click', function () {
    serialDataEl.innerHTML = '';
    receivedRecords = [];
    showToast('已清空接收', ToastType.INFO);
  });

  // Export serial records as JSON (keyskingUart 风格导出)
  exportSerialBtn.addEventListener('click', function () {
    if (receivedRecords.length === 0) {
      showToast('没有可导出的数据', ToastType.WARNING);
      return;
    }
    var now = new Date();
    var fileName = 'serial-records-' +
      now.getFullYear() + '-' +
      pad(now.getMonth() + 1) + '-' +
      pad(now.getDate()) + '-' +
      pad(now.getHours()) + '-' +
      pad(now.getMinutes()) + '-' +
      pad(now.getSeconds()) + '.json';

    var json = JSON.stringify(receivedRecords, null, 2);
    var blob = new Blob([json], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('已导出 ' + receivedRecords.length + ' 条记录', ToastType.SUCCESS);
  });

  // Scan ports
  scanPortBtn.addEventListener('click', function () {
    scanPortBtn.disabled = true;
    scanPortBtn.innerHTML = '<span class="spinner"></span> 扫描中...';
    portStatusEl.innerHTML = '<span class="status-badge status-badge--scanning"><span class="status-dot status-dot--pulse"></span> 正在扫描串口...</span>';
    socket.emit('scan-port');
  });

  socket.on('port-list', function (ports) {
    portSelect.innerHTML = '';
    scanPortBtn.disabled = false;
    scanPortBtn.textContent = '扫描串口';

    if (ports.length === 0) {
      var opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '未检测到串口';
      portSelect.appendChild(opt);
      portStatusEl.innerHTML = '<span class="status-badge status-badge--disconnected"><span class="status-dot"></span> 未检测到串口</span>';
      showToast('未检测到可用串口', ToastType.WARNING);
      return;
    }

    ports.forEach(function (port) {
      var option = document.createElement('option');
      option.value = port.path;
      option.textContent = port.path + (port.manufacturer ? ' — ' + port.manufacturer : '');
      portSelect.appendChild(option);
    });

    portStatusEl.innerHTML = '<span class="status-badge status-badge--disconnected"><span class="status-dot"></span> 已发现 ' + ports.length + ' 个串口</span>';
    showToast('扫描完成，共发现 ' + ports.length + ' 个串口', ToastType.SUCCESS);
  });

  // Open port
  openPortBtn.addEventListener('click', function () {
    var path = portSelect.value;
    var baudRate = parseInt(baudRateSelect.value);
    if (!path) {
      showToast('请先选择串口', ToastType.WARNING);
      return;
    }
    openPortBtn.disabled = true;
    openPortBtn.innerHTML = '<span class="spinner"></span> 打开中...';
    socket.emit('open-port', { path: path, baudRate: baudRate });
    portStatusEl.innerHTML = '<span class="status-badge status-badge--scanning"><span class="status-dot status-dot--pulse"></span> 正在打开串口...</span>';
  });

  closePortBtn.addEventListener('click', function () {
    socket.emit('close-port');
    portStatusEl.innerHTML = '<span class="status-badge status-badge--scanning"><span class="status-dot status-dot--pulse"></span> 正在关闭串口...</span>';
  });

  socket.on('port-status', function (status) {
    openPortBtn.disabled = false;
    openPortBtn.textContent = '打开串口';
    if (status.open) {
      portStatusEl.innerHTML = '<span class="status-badge status-badge--connected"><span class="status-dot"></span> 已连接 ' + status.path + '</span>';
      sidebarSerialBadge.className = 'sidebar-badge sidebar-badge--connected';
      showToast('串口 ' + status.path + ' 已打开', ToastType.SUCCESS);
    } else {
      portStatusEl.innerHTML = '<span class="status-badge status-badge--disconnected"><span class="status-dot"></span> 串口已关闭</span>';
      sidebarSerialBadge.className = 'sidebar-badge';
    }
  });

  socket.on('serial-data', function (data) {
    // 馈入波形解析引擎
    if (window.__waveformFeed && data.raw) {
      window.__waveformFeed(data.raw);
    }

    var now = new Date();
    var timeStr = now.getFullYear() + '-' +
      pad(now.getMonth() + 1) + '-' +
      pad(now.getDate()) + ' ' +
      pad(now.getHours()) + ':' +
      pad(now.getMinutes()) + ':' +
      pad(now.getSeconds()) + '.' +
      pad(now.getMilliseconds(), 3);

    // 字节间加空格: "FE1C67" → "FE 1C 67"
    var spacedHex = '';
    for (var i = 0; i < data.hex.length; i += 2) {
      spacedHex += data.hex.substr(i, 2) + ' ';
    }
    spacedHex = spacedHex.trim();

    var line = document.createElement('div');
    line.className = 'data-line';
    line.innerHTML =
      '<span class="data-time">[' + timeStr + ']</span> ' +
      '<span class="data-meta"># RECV HEX/' + data.len + ' &lt;&lt;&lt;</span>' +
      '<br><span class="data-hex">' + spacedHex + '</span>';
    // 存入记录数组 (供导出用)
    receivedRecords.push({
      type: 'read',
      display: 'hex',
      time: timeStr,
      timestamp: now.getTime(),
      data: data.hex,
      hexPretty: spacedHex,
      len: data.len
    });

    serialDataEl.insertBefore(line, serialDataEl.firstChild);

    // Keep max 100 lines
    var lines = serialDataEl.querySelectorAll('.data-line');
    if (lines.length > 100) {
      for (var i = 100; i < lines.length; i++) {
        lines[i].remove();
      }
    }
  });

  socket.on('port-error', function (msg) {
    openPortBtn.disabled = false;
    openPortBtn.textContent = '打开串口';
    portStatusEl.innerHTML = '<span class="status-badge status-badge--error"><span class="status-dot"></span> 错误: ' + msg + '</span>';
    showToast('串口错误: ' + msg, ToastType.ERROR);
  });

  // ============================================================
  // 4. Todo Module
  // ============================================================

  var todoInput = document.getElementById('todoInput');
  var addTodoBtn = document.getElementById('addTodoBtn');
  var todoListEl = document.getElementById('todoList');

  socket.emit('get-todo-list');

  addTodoBtn.addEventListener('click', function () {
    var text = todoInput.value.trim();
    if (!text) {
      showToast('请输入待办内容', ToastType.WARNING);
      return;
    }
    socket.emit('add-todo', text);
    todoInput.value = '';
    todoInput.focus();
  });

  todoInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      addTodoBtn.click();
    }
  });

  socket.on('todo-update', function (list) {
    if (list.length === 0) {
      todoListEl.innerHTML =
        '<div class="empty-state">' +
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4V2m0 2v2m0-2h-2m2 0h2M9 6V4m0 2v2m0-2H7m2 0h2"/><rect x="3" y="10" width="18" height="12" rx="2"/></svg>' +
          '<span class="empty-state-text">暂无待办事项</span>' +
        '</div>';
      return;
    }

    var html = '';
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var checked = item.completed ? 'checked' : '';
      var completedClass = item.completed ? 'completed' : '';
      html += '<div class="todo-item" data-index="' + i + '">'
           +   '<input type="checkbox" class="todo-checkbox" ' + checked + ' aria-label="标记待办完成">'
           +   '<span class="todo-text ' + completedClass + '">' + escapeHtml(item.text) + '</span>'
           +   '<div class="todo-actions">'
           +     '<span class="todo-time">' + item.time + '</span>'
           +     '<button class="btn-icon delete-btn" data-index="' + i + '" aria-label="删除待办">'
           +       '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>'
           +     '</button>'
           +   '</div>'
           + '</div>';
    }
    todoListEl.innerHTML = html;

    // Checkbox toggle
    var checkboxes = todoListEl.querySelectorAll('.todo-checkbox');
    for (var j = 0; j < checkboxes.length; j++) {
      checkboxes[j].addEventListener('change', function () {
        var parent = this.closest('.todo-item');
        var index = parent ? parent.dataset.index : undefined;
        if (index !== undefined) socket.emit('toggle-todo', parseInt(index));
      });
    }

    // Delete
    var delBtns = todoListEl.querySelectorAll('.delete-btn');
    for (var k = 0; k < delBtns.length; k++) {
      delBtns[k].addEventListener('click', function () {
        var index = this.dataset.index;
        if (index !== undefined) socket.emit('delete-todo', parseInt(index));
      });
    }
  });

  // ============================================================
  // 5. Weather Module
  // ============================================================

  var cityInput = document.getElementById('cityInput');
  var getWeatherBtn = document.getElementById('getWeatherBtn');
  var weatherResultEl = document.getElementById('weatherResult');

  getWeatherBtn.addEventListener('click', function () {
    var city = cityInput.value.trim();
    if (!city) {
      showToast('请输入城市名', ToastType.WARNING);
      return;
    }
    getWeatherBtn.disabled = true;
    getWeatherBtn.innerHTML = '<span class="spinner"></span> 查询中...';
    socket.emit('get-weather', city);
    weatherResultEl.innerHTML =
      '<div class="weather-loading">' +
        '<span class="spinner"></span>' +
        '<span style="font-size:13px;color:var(--text-tertiary)">正在查询 ' + escapeHtml(city) + ' 的天气...</span>' +
      '</div>';
  });

  cityInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      getWeatherBtn.click();
    }
  });

  // Weather emoji mapping
  function getWeatherEmoji(text) {
    var map = {
      '晴': '☀️',
      '多云': '⛅',
      '阴': '☁️',
      '雨': '🌧️',
      '雪': '❄️',
      '雾': '🌫️',
      '霾': '🌫️',
      '雷': '⛈️',
      '风': '💨',
      '云': '☁️',
    };
    for (var key in map) {
      if (text.includes(key)) return map[key];
    }
    return '🌤️';
  }

  socket.on('weather-result', function (data) {
    getWeatherBtn.disabled = false;
    getWeatherBtn.textContent = '查询天气';

    if (data.err) {
      weatherResultEl.innerHTML =
        '<div class="weather-result" style="border-color:rgba(239,68,68,0.2)">' +
          '<p style="color:var(--error);font-size:var(--font-size-sm)">' + escapeHtml(data.err) + '</p>' +
        '</div>';
      showToast(data.err, ToastType.ERROR);
      return;
    }

    if (!data.results || data.results.length === 0) {
      weatherResultEl.innerHTML =
        '<div class="weather-placeholder">' +
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>' +
          '<span class="empty-state-text">未查询到该城市信息</span>' +
        '</div>';
      return;
    }

    var result = data.results[0];
    var location = result.location;
    var now = result.now;
    var updateTime = result.last_update.replace('T', ' ').replace('+08:00', '');
    var emoji = getWeatherEmoji(now.text);

    weatherResultEl.innerHTML =
      '<div class="weather-result has-data">' +
        '<div class="weather-city">' + escapeHtml(location.name) + '</div>' +
        '<div class="weather-path">' + escapeHtml(location.path) + '</div>' +
        '<div class="weather-main">' +
          '<div class="weather-icon">' + emoji + '</div>' +
          '<div class="weather-temp">' + now.temperature + '°C</div>' +
        '</div>' +
        '<div class="weather-text">' + escapeHtml(now.text) + '</div>' +
        '<div class="weather-update">更新于 ' + escapeHtml(updateTime) + '</div>' +
      '</div>';
  });

  // ============================================================
  // 6. Number Base Converter (进制与数转换)
  // ============================================================

  // Tab switching (4 tabs)
  var tabs = [
    { tab: document.getElementById('tabHex2Dec'),    pane: document.getElementById('paneHex2Dec') },
    { tab: document.getElementById('tabDec2Hex'),    pane: document.getElementById('paneDec2Hex') },
    { tab: document.getElementById('tabFloat2Hex'),  pane: document.getElementById('paneFloat2Hex') },
    { tab: document.getElementById('tabHex2Float'),  pane: document.getElementById('paneHex2Float') },
  ];

  function switchConverterTab(mode) {
    for (var i = 0; i < tabs.length; i++) {
      var t = tabs[i];
      var isActive = t.tab.getAttribute('data-mode') === mode;
      if (isActive) {
        t.tab.classList.add('converter-tab--active');
        t.pane.style.display = 'flex';
      } else {
        t.tab.classList.remove('converter-tab--active');
        t.pane.style.display = 'none';
      }
    }
  }

  for (var ti = 0; ti < tabs.length; ti++) {
    (function (t) {
      t.tab.addEventListener('click', function () {
        switchConverterTab(this.getAttribute('data-mode'));
      });
    })(tabs[ti]);
  }

  // Hex → Dec
  var hexInput = document.getElementById('hexInput');
  var hexSigned = document.getElementById('hexSigned');
  var hexConvertBtn = document.getElementById('hexConvertBtn');
  var hexClearBtn = document.getElementById('hexClearBtn');
  var hexOutput = document.getElementById('hexOutput');

  function convertHexToDec() {
    var hexStr = hexInput.value.trim();
    if (!hexStr) {
      hexOutput.textContent = '等待转换…';
      hexOutput.style.color = 'var(--text-tertiary)';
      return;
    }
    try {
      var cleanHex = hexStr.replace(/^0x/i, '').replace(/^0X/i, '');
      var unsignedVal = parseInt(cleanHex, 16);
      if (isNaN(unsignedVal)) throw new Error();

      var result;
      if (hexSigned.checked) {
        var bitWidth = cleanHex.length * 4;
        var maxPositive = (1 << (bitWidth - 1)) - 1;
        var maxValue = (1 << bitWidth) - 1;
        if (unsignedVal > maxPositive) {
          result = String(unsignedVal - maxValue - 1);
        } else {
          result = String(unsignedVal);
        }
      } else {
        result = String(unsignedVal);
      }
      hexOutput.textContent = result;
      hexOutput.style.color = 'var(--accent-3)';
    } catch (e) {
      hexOutput.textContent = '无效的十六进制数';
      hexOutput.style.color = 'var(--error)';
    }
  }

  hexConvertBtn.addEventListener('click', convertHexToDec);
  hexInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') convertHexToDec(); });
  hexSigned.addEventListener('change', convertHexToDec);

  hexClearBtn.addEventListener('click', function () {
    hexInput.value = '';
    hexOutput.textContent = '等待转换…';
    hexOutput.style.color = 'var(--text-tertiary)';
    hexInput.focus();
  });

  // Dec → Hex
  var decInput = document.getElementById('decInput');
  var decSigned = document.getElementById('decSigned');
  var decConvertBtn = document.getElementById('decConvertBtn');
  var decClearBtn = document.getElementById('decClearBtn');
  var decOutput = document.getElementById('decOutput');

  function convertDecToHex() {
    var decStr = decInput.value.trim();
    if (!decStr) {
      decOutput.textContent = '等待转换…';
      decOutput.style.color = 'var(--text-tertiary)';
      return;
    }
    try {
      var decVal = parseInt(decStr, 10);
      if (isNaN(decVal)) throw new Error();

      var result;
      if (decSigned.checked) {
        var bitWidth = 16;
        var mask = (1 << bitWidth) - 1;
        result = '0x' + formatHex(decVal & mask, bitWidth / 4);
      } else {
        if (decVal < 0) {
          decOutput.textContent = '无符号模式下不允许负数';
          decOutput.style.color = 'var(--error)';
          return;
        }
        result = '0x' + decVal.toString(16).toUpperCase();
      }
      decOutput.textContent = result;
      decOutput.style.color = 'var(--accent-3)';
    } catch (e) {
      decOutput.textContent = '无效的十进制数';
      decOutput.style.color = 'var(--error)';
    }
  }

  function formatHex(val, width) {
    var s = val.toString(16).toUpperCase();
    while (s.length < width) s = '0' + s;
    return s;
  }

  decConvertBtn.addEventListener('click', convertDecToHex);
  decInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') convertDecToHex(); });
  decSigned.addEventListener('change', convertDecToHex);

  decClearBtn.addEventListener('click', function () {
    decInput.value = '';
    decOutput.textContent = '等待转换…';
    decOutput.style.color = 'var(--text-tertiary)';
    decInput.focus();
  });

  // ============================================================
  // 浮点数 → 十六进制
  // ============================================================

  var floatInput = document.getElementById('floatInput');
  var floatConvertBtn = document.getElementById('floatConvertBtn');
  var floatClearBtn = document.getElementById('floatClearBtn');
  var floatOutput = document.getElementById('floatOutput');

  function convertFloatToHex() {
    var val = parseFloat(floatInput.value.trim());
    if (isNaN(val)) {
      floatOutput.textContent = '请输入有效的浮点数';
      floatOutput.style.color = 'var(--error)';
      return;
    }

    var isDouble = document.querySelector('input[name="floatType"]:checked').value === 'float64';

    if (isDouble) {
      // Float64 → 8 bytes hex (BigUint64Array)
      var f64 = new Float64Array([val]);
      var u64 = new BigUint64Array(f64.buffer);
      var hex = u64[0].toString(16).toUpperCase().padStart(16, '0');
      // 字节间加空格
      var spaced = '';
      for (var i = 0; i < 16; i += 2) spaced += hex.substr(i, 2) + ' ';
      floatOutput.textContent = '0x' + spaced.trim() + '  (Double, 8字节)';
    } else {
      // Float32 → 4 bytes hex
      var f32 = new Float32Array([val]);
      var u32 = new Uint32Array(f32.buffer);
      var hex = u32[0].toString(16).toUpperCase().padStart(8, '0');
      var spaced = '';
      for (var i = 0; i < 8; i += 2) spaced += hex.substr(i, 2) + ' ';
      floatOutput.textContent = '0x' + spaced.trim() + '  (Float, 4字节)';
    }
    floatOutput.style.color = 'var(--accent-3)';
  }

  floatConvertBtn.addEventListener('click', convertFloatToHex);
  floatInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') convertFloatToHex(); });
  // Radio change — auto convert if input has value
  var floatRadios = document.querySelectorAll('input[name="floatType"]');
  for (var fi = 0; fi < floatRadios.length; fi++) {
    floatRadios[fi].addEventListener('change', function () {
      if (floatInput.value.trim()) convertFloatToHex();
    });
  }

  floatClearBtn.addEventListener('click', function () {
    floatInput.value = '';
    floatOutput.textContent = '等待转换…';
    floatOutput.style.color = 'var(--text-tertiary)';
    floatInput.focus();
  });

  // ============================================================
  // 十六进制 → 浮点数
  // ============================================================

  var hexFloatInput = document.getElementById('hexFloatInput');
  var hexFloatConvertBtn = document.getElementById('hexFloatConvertBtn');
  var hexFloatClearBtn = document.getElementById('hexFloatClearBtn');
  var hexFloatOutput = document.getElementById('hexFloatOutput');

  function convertHexToFloat() {
    var hexStr = hexFloatInput.value.trim().replace(/^0x/i, '').replace(/\s+/g, '');
    if (!hexStr) {
      hexFloatOutput.textContent = '等待转换…';
      hexFloatOutput.style.color = 'var(--text-tertiary)';
      return;
    }

    var isDouble = document.querySelector('input[name="hexFloatType"]:checked').value === 'float64';

    try {
      if (isDouble) {
        if (hexStr.length !== 16) {
          hexFloatOutput.textContent = '双精度需要16位十六进制 (8字节)';
          hexFloatOutput.style.color = 'var(--error)';
          return;
        }
        var u64 = new BigUint64Array([BigInt('0x' + hexStr)]);
        var f64 = new Float64Array(u64.buffer);
        hexFloatOutput.textContent = String(f64[0]);
      } else {
        if (hexStr.length !== 8) {
          hexFloatOutput.textContent = '单精度需要8位十六进制 (4字节)';
          hexFloatOutput.style.color = 'var(--error)';
          return;
        }
        var u32 = new Uint32Array([parseInt(hexStr, 16)]);
        var f32 = new Float32Array(u32.buffer);
        hexFloatOutput.textContent = String(f32[0]);
      }
      hexFloatOutput.style.color = 'var(--accent-3)';
    } catch (e) {
      hexFloatOutput.textContent = '无效的十六进制数';
      hexFloatOutput.style.color = 'var(--error)';
    }
  }

  hexFloatConvertBtn.addEventListener('click', convertHexToFloat);
  hexFloatInput.addEventListener('keydown', function (e) { if (e.key === 'Enter') convertHexToFloat(); });
  var hexFloatRadios = document.querySelectorAll('input[name="hexFloatType"]');
  for (var hfi = 0; hfi < hexFloatRadios.length; hfi++) {
    hexFloatRadios[hfi].addEventListener('change', function () {
      if (hexFloatInput.value.trim()) convertHexToFloat();
    });
  }

  hexFloatClearBtn.addEventListener('click', function () {
    hexFloatInput.value = '';
    hexFloatOutput.textContent = '等待转换…';
    hexFloatOutput.style.color = 'var(--text-tertiary)';
    hexFloatInput.focus();
  });

  // ============================================================
  // 7. Global socket error handling
  // ============================================================

  socket.on('connect_error', function () {
    showToast('无法连接到服务器', ToastType.ERROR);
  });

})();
