/* ============================================================
   Data Waveform — 协议解析引擎 + Canvas 波形渲染
   完全解耦: 解析层不依赖DOM, 渲染层只依赖Canvas
   ============================================================ */

(function () {
  'use strict';

  // ============================================================
  // 1. ProtocolParser — 协议解析引擎
  // ============================================================

  class ProtocolParser {
    constructor() {
      this.channels = [];      // { id, name, frameHeader, offset, dataType, endian, enable, history:[] }
      this.buffer = new Uint8Array(0);
      this.onValue = null;     // callback(id, value, channel)
      this.nextId = 1;
    }

    /** 添加通道 */
    addChannel(cfg) {
      var id = this.nextId++;
      var ch = {
        id: id,
        name: cfg.name || '通道' + id,
        frameHeader: cfg.frameHeader || [],   // number[]
        offset: cfg.offset || 0,
        dataType: cfg.dataType || 'uint8',
        endian: cfg.endian || 'big',
        enable: cfg.enable !== false,
        color: cfg.color || CHANNEL_COLORS[(this.channels.length) % CHANNEL_COLORS.length],
        history: [],
        maxPoints: 1000
      };
      this.channels.push(ch);
      return id;
    }

    /** 删除通道 */
    removeChannel(id) {
      for (var i = 0; i < this.channels.length; i++) {
        if (this.channels[i].id === id) {
          this.channels.splice(i, 1);
          return true;
        }
      }
      return false;
    }

    /** 更新通道 */
    updateChannel(id, cfg) {
      var ch = this.getChannel(id);
      if (!ch) return false;
      if (cfg.name !== undefined) ch.name = cfg.name;
      if (cfg.frameHeader !== undefined) ch.frameHeader = cfg.frameHeader;
      if (cfg.offset !== undefined) ch.offset = cfg.offset;
      if (cfg.dataType !== undefined) ch.dataType = cfg.dataType;
      if (cfg.endian !== undefined) ch.endian = cfg.endian;
      if (cfg.enable !== undefined) ch.enable = cfg.enable;
      if (cfg.color !== undefined) ch.color = cfg.color;
      return true;
    }

    getChannel(id) {
      for (var i = 0; i < this.channels.length; i++) {
        if (this.channels[i].id === id) return this.channels[i];
      }
      return null;
    }

    getEnabledChannels() {
      return this.channels.filter(function (c) { return c.enable; });
    }

    /** 数据类型 → 字节长度 */
    getTypeLength(type) {
      var map = {
        'int8': 1, 'uint8': 1,
        'int16': 2, 'uint16': 2,
        'int32': 4, 'uint32': 4,
        'float32': 4, 'float64': 8
      };
      return map[type] || 1;
    }

    /** 将字节数组按指定类型和字节序解析为数值 */
    parseBytes(bytes, dataType, endian) {
      if (bytes.length === 0) return 0;
      var view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
      var le = endian === 'little';
      switch (dataType) {
        case 'int8':   return view.getInt8(0);
        case 'uint8':  return view.getUint8(0);
        case 'int16':  return view.getInt16(0, le);
        case 'uint16': return view.getUint16(0, le);
        case 'int32':  return view.getInt32(0, le);
        case 'uint32': return view.getUint32(0, le);
        case 'float32': return view.getFloat32(0, le);
        case 'float64': return view.getFloat64(0, le);
        default: return 0;
      }
    }

    /** 向引擎馈入新字节流 */
    feedData(bytes) {
      if (!bytes || bytes.length === 0) return;

      // 追加到内部缓冲区
      var tmp = new Uint8Array(this.buffer.length + bytes.length);
      tmp.set(this.buffer);
      tmp.set(bytes, this.buffer.length);
      this.buffer = tmp;

      // 逐个通道扫描解析
      this._scanAll();
    }

    /** 清空所有历史 */
    clearHistory() {
      for (var i = 0; i < this.channels.length; i++) {
        this.channels[i].history = [];
      }
    }

    /** 清空缓冲区 */
    resetBuffer() {
      this.buffer = new Uint8Array(0);
    }

    // ---- 内部: 扫描缓冲区 ---- //
    _scanAll() {
      if (this.buffer.length === 0) return;

      var channels = this.getEnabledChannels();
      if (channels.length === 0) return;

      // 对每个通道独立扫描
      // 为避免通道间相互影响，每个通道看到的是完整的 buffer
      for (var ci = 0; ci < channels.length; ci++) {
        var ch = channels[ci];
        if (!ch.frameHeader || ch.frameHeader.length === 0) continue;
        this._scanChannel(ch);
      }

      // 清理缓冲区: 保留每个通道可能需要的最大尾部长度
      // 取所有通道最大 (偏移 + 数据长度)
      var maxNeeded = 0;
      for (var i = 0; i < channels.length; i++) {
        var c = channels[i];
        var needed = c.offset + this.getTypeLength(c.dataType);
        if (needed > maxNeeded) maxNeeded = needed;
      }
      // 保留最多 maxNeeded-1 字节 (不足一帧的尾巴)
      if (maxNeeded > 0 && this.buffer.length > maxNeeded) {
        var keep = Math.min(maxNeeded - 1, this.buffer.length);
        this.buffer = this.buffer.slice(this.buffer.length - keep);
      }
    }

    _scanChannel(ch) {
      var hdr = ch.frameHeader;
      var offset = ch.offset;
      var dataLen = this.getTypeLength(ch.dataType);
      // 从帧头第1字节向后偏移 offset 字节
      var totalNeeded = offset + dataLen;
      if (pos + totalNeeded > this.buffer.length) return; // 还不够一帧

      var pos = 0;
      while (pos + totalNeeded <= this.buffer.length) {
        // 匹配帧头
        var found = true;
        for (var i = 0; i < hdr.length; i++) {
          if (this.buffer[pos + i] !== hdr[i]) {
            found = false;
            break;
          }
        }
        if (!found) {
          pos++;
          continue;
        }

        // 帧头匹配 → 提取数据字段 (偏移从帧头第1字节算起)
        var dataStart = pos + offset;
        var rawBytes = this.buffer.slice(dataStart, dataStart + dataLen);
        var value = this.parseBytes(rawBytes, ch.dataType, ch.endian);

        // 入历史队列
        ch.history.push(value);
        if (ch.history.length > ch.maxPoints) {
          ch.history.shift();
        }

        // 回调
        if (this.onValue) this.onValue(ch.id, value, ch);

        // 跳过已处理部分 (帧头 + 偏移 + 数据)
        pos += offset + dataLen;
      }
    }
  }

  // ============================================================
  // 2. WaveformRenderer — Canvas 波形绘制 (Y轴 + 悬停交互)
  // ============================================================

  var CHANNEL_COLORS = [
    '#6366f1', '#06b6d4', '#22c55e', '#f59e0b',
    '#ef4444', '#ec4899', '#8b5cf6', '#14b8a6',
    '#f97316', '#84cc16'
  ];

  var Y_AXIS_WIDTH = 55;   // 左侧Y轴预留宽度
  var TOP_MARGIN = 10;
  var BOTTOM_MARGIN = 14;
  var RIGHT_MARGIN = 10;

  class WaveformRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.channels = [];
      this._dpr = window.devicePixelRatio || 1;

      // 鼠标悬停状态
      this._mouseX = null;
      this._mouseInside = false;
      this._plotLeft = 0;
      this._plotTop = 0;
      this._plotW = 0;
      this._plotH = 0;
      this._minVal = 0;
      this._maxVal = 0;
      this._range = 1;
      this._activeChannels = [];

      // 绑定鼠标事件
      var self = this;
      canvas.addEventListener('mousemove', function (e) { self._onMouseMove(e); });
      canvas.addEventListener('mouseleave', function () { self._onMouseLeave(); });
      canvas.addEventListener('mouseenter', function (e) { self._onMouseMove(e); });

      this._resize();
    }

    _resize() {
      var rect = this.canvas.parentElement.getBoundingClientRect();
      var dpr = this._dpr;
      this.canvas.width = rect.width * dpr;
      this.canvas.height = rect.height * dpr;
      this.canvas.style.width = rect.width + 'px';
      this.canvas.style.height = rect.height + 'px';
      this._w = rect.width;
      this._h = rect.height;
    }

    /** 主绘制入口 */
    draw(channels) {
      this._resize();
      var ctx = this.ctx;
      var w = this._w;
      var h = this._h;
      var dpr = this._dpr;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 清空
      ctx.clearRect(0, 0, w, h);

      // 计算绘图区域
      this._plotLeft = Y_AXIS_WIDTH;
      this._plotTop = TOP_MARGIN;
      this._plotW = w - Y_AXIS_WIDTH - RIGHT_MARGIN;
      this._plotH = h - TOP_MARGIN - BOTTOM_MARGIN;

      // 筛选启用的通道
      this._activeChannels = [];
      var allValues = [];
      for (var i = 0; i < channels.length; i++) {
        var ch = channels[i];
        if (ch.enable && ch.history.length > 0) {
          this._activeChannels.push(ch);
          for (var j = 0; j < ch.history.length; j++) {
            allValues.push(ch.history[j]);
          }
        }
      }

      if (allValues.length === 0) {
        this._minVal = 0; this._maxVal = 1; this._range = 1;
        this._drawYAxis(ctx);
        return;
      }

      // 计算Y范围 (全局)
      this._minVal = Infinity;
      this._maxVal = -Infinity;
      for (var k = 0; k < allValues.length; k++) {
        if (allValues[k] < this._minVal) this._minVal = allValues[k];
        if (allValues[k] > this._maxVal) this._maxVal = allValues[k];
      }

      this._range = this._maxVal - this._minVal;
      if (this._range === 0) { this._range = 1; this._minVal -= 0.5; this._maxVal += 0.5; }
      var pad = this._range * 0.05;
      this._minVal -= pad;
      this._maxVal += pad;
      this._range = this._maxVal - this._minVal;

      // 绘制网格 (纵向)
      ctx.strokeStyle = 'rgba(99,102,241,0.04)';
      ctx.lineWidth = 1;
      var gridStep = 40;
      for (var x = this._plotLeft + gridStep; x < this._plotLeft + this._plotW; x += gridStep) {
        ctx.beginPath();
        ctx.moveTo(x, this._plotTop);
        ctx.lineTo(x, this._plotTop + this._plotH);
        ctx.stroke();
      }

      // 绘制 Y 轴 + 网格 + 刻度
      var ticks = this._calcTicks();
      this._drawYAxis(ctx, ticks);

      // 绘制每条通道波形
      for (var ci = 0; ci < this._activeChannels.length; ci++) {
        this._drawChannel(ctx, this._activeChannels[ci]);
      }

      // 绘制鼠标悬停线 + 数值标签
      if (this._mouseInside && this._mouseX !== null) {
        this._drawHover(ctx);
      }
    }

    // ---- Y轴刻度计算 ---- //
    _calcTicks() {
      var rawRange = this._maxVal - this._minVal;
      var rawStep = rawRange / 5;
      if (rawStep === 0) rawStep = 1;

      // 自动取整
      var mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
      var residual = rawStep / mag;
      var niceStep;
      if (residual <= 1.5) niceStep = 1 * mag;
      else if (residual <= 3.5) niceStep = 2 * mag;
      else if (residual <= 7.5) niceStep = 5 * mag;
      else niceStep = 10 * mag;

      var niceMin = Math.floor(this._minVal / niceStep) * niceStep;
      var niceMax = Math.ceil(this._maxVal / niceStep) * niceStep;

      var ticks = [];
      for (var v = niceMin; v <= niceMax; v += niceStep) {
        ticks.push(v);
      }
      return ticks;
    }

    // ---- 格式化数值 ---- //
    _formatVal(v) {
      // 整数型数据用0位小数，浮点用2位
      var isFloat = false;
      for (var i = 0; i < this._activeChannels.length; i++) {
        var dt = this._activeChannels[i].dataType;
        if (dt === 'float32' || dt === 'float64') { isFloat = true; break; }
      }
      if (isFloat) return v.toFixed(2);
      // 检查是否有小数
      if (Math.abs(v - Math.round(v)) > 0.0001) return v.toFixed(2);
      return v.toFixed(0);
    }

    // ---- 绘制 Y 轴 ---- //
    _drawYAxis(ctx, ticks) {
      var lx = this._plotLeft;
      var top = this._plotTop;
      var bot = top + this._plotH;

      // Y 轴线
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(lx, top);
      ctx.lineTo(lx, bot);
      ctx.stroke();

      // 刻度和网格
      for (var i = 0; i < ticks.length; i++) {
        var v = ticks[i];
        var y = top + this._plotH - ((v - this._minVal) / this._range) * this._plotH;
        if (y < top - 2 || y > bot + 2) continue;

        // 横向虚线网格
        ctx.strokeStyle = 'rgba(255,255,255,0.06)';
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.moveTo(lx, y);
        ctx.lineTo(lx + this._plotW, y);
        ctx.stroke();
        ctx.setLineDash([]);

        // 短刻度线
        ctx.strokeStyle = 'rgba(255,255,255,0.15)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(lx - 5, y);
        ctx.lineTo(lx, y);
        ctx.stroke();

        // 刻度文字
        ctx.fillStyle = 'rgba(147,147,168,0.7)';
        ctx.font = '9px monospace';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(this._formatVal(v), lx - 8, y);
      }

      // 底部 X轴刻度 (点数)
      var maxPts = 0;
      for (var p = 0; p < this._activeChannels.length; p++) {
        if (this._activeChannels[p].history.length > maxPts) maxPts = this._activeChannels[p].history.length;
      }
      if (maxPts > 1) {
        ctx.fillStyle = 'rgba(147,147,168,0.4)';
        ctx.font = '9px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText('0', lx, bot + 2);
        ctx.textAlign = 'center';
        ctx.fillText(String(maxPts - 1), lx + this._plotW, bot + 2);
      }
    }

    // ---- 绘制单条通道波形 ---- //
    _drawChannel(ctx, ch) {
      var data = ch.history;
      if (data.length < 2) return;

      ctx.strokeStyle = ch.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();

      var stepX = this._plotW / (data.length - 1);

      for (var di = 0; di < data.length; di++) {
        var xPos = this._plotLeft + di * stepX;
        var yPos = this._plotTop + this._plotH - ((data[di] - this._minVal) / this._range) * this._plotH;
        if (di === 0) ctx.moveTo(xPos, yPos);
        else ctx.lineTo(xPos, yPos);
      }
      ctx.stroke();
    }

    // ---- 鼠标事件 ---- //
    _onMouseMove(e) {
      var rect = this.canvas.getBoundingClientRect();
      var mx = e.clientX - rect.left;
      var my = e.clientY - rect.top;

      // 检查是否在绘图区域内
      if (mx >= this._plotLeft && mx <= this._plotLeft + this._plotW &&
          my >= this._plotTop && my <= this._plotTop + this._plotH) {
        this._mouseX = mx;
        this._mouseInside = true;
      } else {
        this._mouseInside = false;
        this._mouseX = null;
      }
      requestDraw();
    }

    _onMouseLeave() {
      this._mouseInside = false;
      this._mouseX = null;
      requestDraw();
    }

    // ---- 绘制悬停线 + 数值标签 ---- //
    _drawHover(ctx) {
      var mx = this._mouseX;
      var top = this._plotTop;
      var bot = top + this._plotH;

      // 垂直虚线
      ctx.strokeStyle = 'rgba(255,255,255,0.2)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(mx, top);
      ctx.lineTo(mx, bot);
      ctx.stroke();
      ctx.setLineDash([]);

      // 对每个通道计算交点
      var labels = [];
      for (var ci = 0; ci < this._activeChannels.length; ci++) {
        var ch = this._activeChannels[ci];
        var data = ch.history;
        if (data.length < 2) continue;

        var stepX = this._plotW / (data.length - 1);
        // 计算鼠标位置对应的数据索引
        var relX = mx - this._plotLeft;
        var idxF = relX / stepX;
        var idx0 = Math.floor(idxF);
        var idx1 = Math.min(idx0 + 1, data.length - 1);
        var frac = idxF - idx0;

        // 线性插值
        var v0 = data[idx0];
        var v1 = data[idx1];
        var val = v0 + (v1 - v0) * frac;

        var yPos = top + this._plotH - ((val - this._minVal) / this._range) * this._plotH;

        labels.push({ ch: ch, val: val, y: yPos, x: mx });
      }

      // 绘制数值标签
      for (var li = 0; li < labels.length; li++) {
        this._drawLabel(ctx, labels[li], li, labels.length);
      }
    }

    /** 绘制单个数值标签 (带边界自适应) */
    _drawLabel(ctx, label, index, total) {
      var text = label.ch.name + ': ' + this._formatVal(label.val);
      var color = label.ch.color;
      var size = 11;
      ctx.font = size + 'px sans-serif';
      var metrics = ctx.measureText(text);
      var tw = metrics.width;
      var th = size + 2;

      var padX = 6;
      var padY = 3;
      var bw = tw + padX * 2;
      var bh = th + padY * 2;
      var arrowSize = 4;

      // 基础偏移: 多通道上下错开
      var offsetY = (index - (total - 1) / 2) * (bh + 2);

      // 检查上下边界
      var aboveY = label.y - bh - arrowSize - 4 + offsetY;
      var belowY = label.y + arrowSize + 4 + offsetY;

      var placeAbove = true;
      var topBound = this._plotTop + 2;
      var botBound = this._plotTop + this._plotH - 2;

      // 上方空间充足且不超出边界 → 放上方
      if (aboveY - bh < topBound) {
        placeAbove = false;
      }
      // 如果下方也超出 → 强制放上方并往上挤
      if (belowY + bh > botBound) {
        placeAbove = true;
      }
      // 如果两边都超出 → 放在内部靠里的位置
      if (aboveY - bh < topBound && belowY + bh > botBound) {
        placeAbove = true;
        offsetY = Math.max(topBound - (label.y - bh - arrowSize), 0);
      }

      var bx, by;

      if (placeAbove) {
        by = label.y - bh - arrowSize - 4 + offsetY;
        bx = label.x - bw / 2;
      } else {
        by = label.y + arrowSize + 4 + offsetY;
        bx = label.x - bw / 2;
      }

      // 限制不超出左右边界
      var leftBound = this._plotLeft + 2;
      var rightBound = this._plotLeft + this._plotW - 2;
      if (bx < leftBound) bx = leftBound;
      if (bx + bw > rightBound) bx = rightBound - bw;

      // 背景
      ctx.fillStyle = 'rgba(10,10,15,0.78)';
      ctx.beginPath();
      this._roundRect(ctx, bx, by, bw, bh, 4);
      ctx.fill();

      // 边框 (通道颜色)
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      this._roundRect(ctx, bx, by, bw, bh, 4);
      ctx.stroke();

      // 文字
      ctx.fillStyle = color;
      ctx.font = size + 'px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + padX, by + bh / 2);
    }

    _roundRect(ctx, x, y, w, h, r) {
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    }

    /** 图例 HTML */
    renderLegend(channels, container) {
      container.innerHTML = '';
      for (var i = 0; i < channels.length; i++) {
        var ch = channels[i];
        if (!ch.enable) continue;
        var item = document.createElement('div');
        item.className = 'wf-legend-item';
        item.innerHTML =
          '<span class="wf-legend-dot" style="background:' + ch.color + '"></span> ' +
          '<span>' + escapeHtml(ch.name) + ' (' + ch.history.length + ')</span>';
        container.appendChild(item);
      }
    }
  }

  // ============================================================
  // 3. WaveformUI — 连接界面与引擎
  // ============================================================

  var parser = new ProtocolParser();
  var canvas = document.getElementById('wfCanvas');
  var renderer = new WaveformRenderer(canvas);
  var channelsContainer = document.getElementById('wfChannels');
  var wfLegend = document.getElementById('wfLegend');
  var wfEmpty = document.getElementById('wfEmpty');

  // 预设颜色选项
  var COLOR_OPTIONS = ['#6366f1','#06b6d4','#22c55e','#f59e0b','#ef4444','#ec4899','#8b5cf6','#14b8a6','#f97316','#84cc16'];

  function escapeHtml(str) {
    var div = document.createElement('div');
    div.appendChild(document.createTextNode(str));
    return div.innerHTML;
  }

  /** 渲染所有通道的配置卡片 */
  function renderChannels() {
    channelsContainer.innerHTML = '';
    for (var i = 0; i < parser.channels.length; i++) {
      var ch = parser.channels[i];
      var card = document.createElement('div');
      card.className = 'wf-channel-card';
      card.dataset.id = ch.id;

      // Color swatches
      var colorHtml = '<div class="wf-color-options">';
      for (var c = 0; c < COLOR_OPTIONS.length; c++) {
        var active = COLOR_OPTIONS[c] === ch.color ? ' wf-color-swatch--active' : '';
        colorHtml += '<span class="wf-color-swatch' + active + '" style="background:' + COLOR_OPTIONS[c] + '" data-color="' + COLOR_OPTIONS[c] + '"></span>';
      }
      colorHtml += '</div>';

      var endianHtml =
        '<div class="wf-endian">' +
          '<button class="wf-endian-btn' + (ch.endian === 'big' ? ' wf-endian-btn--active' : '') + '" data-endian="big">BE</button>' +
          '<button class="wf-endian-btn' + (ch.endian === 'little' ? ' wf-endian-btn--active' : '') + '" data-endian="little">LE</button>' +
        '</div>';

      var enabledClass = ch.enable ? ' wf-enable--on' : '';

      card.innerHTML =
        '<div class="wf-channel-header">' +
          '<span class="wf-channel-name">' + escapeHtml(ch.name) + '</span>' +
          '<div style="display:flex;align-items:center;gap:6px;">' +
            '<div class="wf-enable' + enabledClass + '" data-id="' + ch.id + '"></div>' +
            '<button class="wf-channel-remove" data-id="' + ch.id + '" title="删除通道">' +
              '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
            '</button>' +
          '</div>' +
        '</div>' +
        '<div class="wf-config-row">' +
          '<div class="wf-config-item">' +
            '<label>名称</label>' +
            '<input type="text" class="wf-name-input" value="' + escapeHtml(ch.name) + '" data-id="' + ch.id + '">' +
          '</div>' +
          '<div class="wf-config-item">' +
            '<label>帧头(HEX)</label>' +
            '<input type="text" class="wf-header-input" value="' + headerToStr(ch.frameHeader) + '" placeholder="7E" data-id="' + ch.id + '">' +
          '</div>' +
          '<div class="wf-config-item">' +
            '<label>偏移</label>' +
            '<input type="number" class="wf-offset-input" value="' + ch.offset + '" min="0" data-id="' + ch.id + '">' +
          '</div>' +
          '<div class="wf-config-item">' +
            '<label>类型</label>' +
            '<select class="wf-type-select" data-id="' + ch.id + '">' +
              typeOptions(ch.dataType) +
            '</select>' +
          '</div>' +
          '<div class="wf-config-item">' +
            '<label>字节序</label>' +
            endianHtml +
          '</div>' +
          '<div class="wf-config-item">' +
            '<label>颜色</label>' +
            colorHtml +
          '</div>' +
        '</div>';

      channelsContainer.appendChild(card);

      // 绑定事件
      bindChannelEvents(card, ch);
    }
    updateLegend();
    requestDraw();
  }

  function typeOptions(selected) {
    var types = [
      ['int8','单字节有符号(int8)'],
      ['uint8','单字节无符号(uint8)'],
      ['int16','双字节有符号(int16)'],
      ['uint16','双字节无符号(uint16)'],
      ['int32','四字节有符号(int32)'],
      ['uint32','四字节无符号(uint32)'],
      ['float32','单精度浮点(float32)'],
      ['float64','双精度浮点(float64)']
    ];
    var html = '';
    for (var i = 0; i < types.length; i++) {
      var sel = types[i][0] === selected ? ' selected' : '';
      html += '<option value="' + types[i][0] + '"' + sel + '>' + types[i][1] + '</option>';
    }
    return html;
  }

  function headerToStr(arr) {
    var s = '';
    for (var i = 0; i < arr.length; i++) {
      if (i > 0) s += ' ';
      s += arr[i].toString(16).toUpperCase().padStart(2, '0');
    }
    return s;
  }

  function strToHeader(str) {
    var trimmed = str.trim();
    if (!trimmed) return [];
    var parts = trimmed.split(/[\s,]+/);
    var result = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].replace(/^0x/i, '');
      if (p) result.push(parseInt(p, 16));
    }
    // 过滤 NaN
    return result.filter(function (v) { return !isNaN(v); });
  }

  function bindChannelEvents(card, ch) {
    // 名称
    var nameInput = card.querySelector('.wf-name-input');
    nameInput.addEventListener('change', function () {
      parser.updateChannel(ch.id, { name: this.value || ('通道' + ch.id) });
      renderChannels();
    });

    // 帧头
    var headerInput = card.querySelector('.wf-header-input');
    headerInput.addEventListener('change', function () {
      var hdr = strToHeader(this.value);
      parser.updateChannel(ch.id, { frameHeader: hdr });
    });

    // 偏移
    var offsetInput = card.querySelector('.wf-offset-input');
    offsetInput.addEventListener('change', function () {
      parser.updateChannel(ch.id, { offset: parseInt(this.value) || 0 });
    });

    // 类型
    var typeSelect = card.querySelector('.wf-type-select');
    typeSelect.addEventListener('change', function () {
      parser.updateChannel(ch.id, { dataType: this.value });
    });

    // 字节序
    var endianBtns = card.querySelectorAll('.wf-endian-btn');
    for (var e = 0; e < endianBtns.length; e++) {
      endianBtns[e].addEventListener('click', function () {
        var endian = this.dataset.endian;
        parser.updateChannel(ch.id, { endian: endian });
        // 更新 UI
        var parent = this.parentElement;
        var btns = parent.querySelectorAll('.wf-endian-btn');
        for (var b = 0; b < btns.length; b++) btns[b].classList.remove('wf-endian-btn--active');
        this.classList.add('wf-endian-btn--active');
      });
    }

    // 颜色
    var swatches = card.querySelectorAll('.wf-color-swatch');
    for (var s = 0; s < swatches.length; s++) {
      swatches[s].addEventListener('click', function () {
        var color = this.dataset.color;
        parser.updateChannel(ch.id, { color: color });
        renderChannels();
      });
    }

    // 启用开关
    var toggle = card.querySelector('.wf-enable');
    toggle.addEventListener('click', function () {
      var newEnable = !ch.enable;
      parser.updateChannel(ch.id, { enable: newEnable });
      renderChannels();
    });

    // 删除
    var removeBtn = card.querySelector('.wf-channel-remove');
    removeBtn.addEventListener('click', function () {
      parser.removeChannel(ch.id);
      renderChannels();
    });
  }

  function updateLegend() {
    renderer.renderLegend(parser.channels, wfLegend);
  }

  var drawPending = false;
  function requestDraw() {
    if (drawPending) return;
    drawPending = true;
    requestAnimationFrame(function () {
      drawPending = false;
      var enabled = parser.getEnabledChannels();
      var hasData = false;
      for (var i = 0; i < enabled.length; i++) {
        if (enabled[i].history.length > 0) { hasData = true; break; }
      }
      wfEmpty.style.display = hasData ? 'none' : 'flex';
      renderer.draw(enabled);
      updateLegend();
    });
  }

  // ============================================================
  // 4. 值变化回调 → 触发重绘
  // ============================================================

  parser.onValue = function (id, value, ch) {
    requestDraw();
  };

  // ============================================================
  // 5. UI 事件绑定
  // ============================================================

  // 添加通道
  document.getElementById('wfAddChannelBtn').addEventListener('click', function () {
    var id = parser.addChannel({
      name: '通道' + (parser.channels.length + 1),
      frameHeader: [0xAA, 0xBB],
      offset: 0,
      dataType: 'uint16',
      endian: 'big',
      enable: true,
      color: CHANNEL_COLORS[parser.channels.length % CHANNEL_COLORS.length]
    });
    renderChannels();
  });

  // 清空数据
  document.getElementById('wfClearBtn').addEventListener('click', function () {
    parser.clearHistory();
    requestDraw();
  });

  // ============================================================
  // 6. 接入串口数据流
  // ============================================================

  // 全局 socket 对象在 app.js 中已定义，这里通过事件配合
  // 由 app.js 中的 serial-data 事件触发 feedData
  // 暴露全局接口供 app.js 调用
  window.__waveformFeed = function (rawArray) {
    if (!rawArray || rawArray.length === 0) return;
    parser.feedData(new Uint8Array(rawArray));
  };

  // 窗口 resize 重绘
  window.addEventListener('resize', function () {
    requestDraw();
  });

  // 初始渲染
  renderChannels();

  console.log('[Waveform] 协议解析 & 波形渲染模块已加载');

})();
