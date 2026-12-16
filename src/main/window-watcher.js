'use strict';
/**
 * Vigia de janelas: lista TODAS as janelas abertas e visíveis (programa, título, posição,
 * se está minimizada) e qual está em primeiro plano. Assim cada nota fixada aparece enquanto
 * a janela dela estiver aberta, em qualquer monitor, e some só quando ela é minimizada/fechada.
 *
 * Um processo pequeno (canivete-vigia.exe, código em native/watcher.cs, já compilado no instalador)
 * chama a API do Windows. Sem ele, compila o mesmo código pelo PowerShell. Só roda enquanto alguém
 * precisa (nota fixada, Sentinela de janela ou escolhendo janela).
 */
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { screen } = require('electron');
const P = require('../shared/postit-logic');

const path = require('path');
const fs = require('fs');

const CS_FILE = path.join(__dirname, 'native', 'watcher.cs');

/** canivete-vigia.exe já compilado (vem no instalador; em desenvolvimento, build/native se existir). */
function helperExe() {
  const { app } = require('electron');
  const dir = app && app.isPackaged ? path.join(process.resourcesPath, 'native') : path.join(__dirname, '..', '..', 'build', 'native');
  const exe = path.join(dir, 'canivete-vigia.exe');
  return fs.existsSync(exe) ? exe : null;
}

/** Reserva: compila o mesmo código pelo PowerShell (mais pesado: PowerShell + compilador a cada início). */
function powershellArgs() {
  const q = (x) => "'" + String(x).replace(/'/g, "''") + "'";
  const script = [
    "$ErrorActionPreference = 'Stop'",
    `Add-Type -Path ${q(CS_FILE)} -ReferencedAssemblies UIAutomationClient, UIAutomationTypes`,
    '[CvW]::Main(@())'
  ].join('\n');
  return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
}

class WindowWatcher extends EventEmitter {
  constructor() {
    super();
    this.proc = null;
    this.users = new Set();
    this.foreground = null;
    this.windows = [];
    this.buffer = '';
    this.block = null;
    this.restarts = 0;
  }

  /** Pede o vigia ligado para um "usuário" (ex.: id de nota). Liga se for o primeiro. */
  acquire(user) {
    this.users.add(user);
    this._start();
  }

  /** Libera; desliga quando ninguém mais precisa. */
  release(user) {
    this.users.delete(user);
    if (this.users.size === 0) this._stop();
  }

  _start() {
    if (this.proc || process.platform !== 'win32') return;
    const exe = this.useExe === false ? null : helperExe();
    this.proc = exe ? spawn(exe, [], { windowsHide: true }) : spawn('powershell.exe', powershellArgs(), { windowsHide: true });
    const started = Date.now();
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk) => this._onData(chunk));
    this.proc.on('exit', () => {
      this.proc = null;
      // o .exe falhou logo de cara (antivírus, arquivo corrompido): volta para o PowerShell
      if (exe && Date.now() - started < 3000) this.useExe = false;
      // reinicia se ainda há quem precise (com limite, para não ficar em loop)
      if (this.users.size > 0 && this.restarts++ < 5) setTimeout(() => this._start(), 1000);
    });
    this.proc.on('error', () => {
      this.proc = null;
      if (exe) {
        this.useExe = false;
        if (this.users.size > 0) setTimeout(() => this._start(), 200);
      }
    });
  }

  _stop() {
    if (this.proc) {
      this.proc.removeAllListeners('exit');
      this.proc.kill();
      this.proc = null;
    }
    this.foreground = null;
    this.windows = [];
  }

  _onData(chunk) {
    this.buffer += chunk;
    let i;
    while ((i = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, i).replace(/\r$/, '');
      this.buffer = this.buffer.slice(i + 1);
      if (line === 'BEGIN') this.block = { foreground: null, windows: [] };
      else if (line === 'END' && this.block) {
        this._apply(this.block);
        this.block = null;
      } else if (this.block) {
        const info = WindowWatcher.parseLine(line.slice(2));
        if (!info) continue;
        if (line.startsWith('F|')) this.block.foreground = info;
        else if (line.startsWith('W|')) this.block.windows.push(info);
      }
    }
  }

  /** Recebe uma "foto" das janelas (também usada nos testes, que simulam o Windows). */
  _apply({ foreground, windows }) {
    const prev = this.foreground;
    this.foreground = foreground;
    this.windows = windows;
    if (foreground && (!prev || prev.hwnd !== foreground.hwnd || prev.title !== foreground.title)) {
      this.emit('foreground', foreground);
    }
    this.emit('snapshot', { foreground, windows });
  }

  /** Converte a linha do PowerShell; posição física → DIPs do Electron. */
  static parseLine(line) {
    const parts = line.split('|');
    if (parts.length < 12) return null;
    const [hwnd, pid, processName, className, min, exRaw, l, t, r, b, locRaw] = parts;
    const title = parts.slice(11).join('|');
    const ex = parseInt(exRaw, 10) || 0;
    const loc = (locRaw || '').replace(/%7C/g, '|');
    const isFolder = className === 'CabinetWClass';
    const phys = { x: +l, y: +t, width: +r - +l, height: +b - +t };
    let bounds = phys;
    try {
      if (screen.screenToDipRect) bounds = screen.screenToDipRect(null, phys);
    } catch {
      /* mantém físico */
    }
    return {
      hwnd,
      pid: +pid,
      process: (processName || '').toLowerCase(),
      className,
      minimized: min === '1',
      topmost: (ex & 0x8) !== 0, // "sempre por cima" (não conta como cobrindo a janela da nota)
      clickThrough: (ex & 0x20) !== 0, // camada transparente (sobreposições de jogos, gravadores...)
      title,
      url: isFolder ? '' : loc, // endereço da aba ativa (navegadores)
      folder: isFolder ? P.fileUrlToPath(loc) : '', // pasta da aba ativa (Explorador)
      bounds
    };
  }
}

module.exports = new WindowWatcher();
