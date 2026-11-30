/*
  Avia Client — Local Plugin
  "Call Timer": показывает, сколько времени вы уже в голосовом канале —
  как счётчик звонка в Discord.

  Где появляется:
    рядом со статусом подключения (иконка wifi_tethering / "Connected")
    в панели звонка. Это и вид голосового канала, и плавающее окно
    звонка, если вы ушли в другой чат.

  Как считает:
    старт — момент, когда панель звонка появилась; стоп и сброс — когда
    вы вышли из канала (панель исчезла). Переподключение и F5 счётчик
    не сбрасывают, выход из звонка — сбрасывает.

  Чего не делает:
    не показывает время других участников: сервер не хранит, когда
    каждый зашёл в канал. Это счётчик вашего подключения, как в Discord.

  Установка:
    Avia -> Local Plugins -> Import -> выбрать этот файл -> включить.
    Меню Avia -> "Call Timer" включает/выключает счётчик.
    После правки кода — F5.

  @VERSION: 1.0
  @UPDATEURL: https://example.com/avia-call-timer.js
*/

(function () {
  "use strict";

  if (window.__AVIA_CALL_TIMER__) return;
  window.__AVIA_CALL_TIMER__ = true;

  const MENU_ID = "avia-call-timer";
  const STORE_KEY = "avia_call_timer";
  const ROW_ATTR = "data-avia-call-timer";
  const NODE_CLASS = "avia-call-timer";
  const ICON_FONT_CLASSES = [
    ".material-symbols-outlined",
    ".material-symbols-rounded",
    ".material-symbols-sharp"
  ];
  const STATUS_ICONS = ["wifi_tethering", "wifi_tethering_error"];

  const DEFAULTS = { enabled: true };

  function load() {
    try {
      return Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(STORE_KEY) || "{}"));
    } catch (e) {
      return { enabled: DEFAULTS.enabled };
    }
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(settings));
    } catch (e) {}
  }

  let settings = load();
  let startedAt = 0;
  let lastSeen = 0;
  let ticker = null;
  let scanTimer = null;

  /* ---------- формат времени ---------- */

  function pad(value) {
    return value < 10 ? "0" + value : String(value);
  }

  function format(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;

    return hours > 0
      ? hours + ":" + pad(minutes) + ":" + pad(seconds)
      : minutes + ":" + pad(seconds);
  }

  /* ---------- поиск панели звонка ---------- */

  // Статус подключения рисуется как <span class="material-symbols-*">
  // wifi_tethering </span>, рядом с ним — подпись Connected/Connecting.
  // Иконка уникальна для панели звонка, поэтому это надёжный якорь:
  // классы в Stoat хешированные и меняются от сборки к сборке.
  function statusRows() {
    const rows = [];
    const icons = document.querySelectorAll(ICON_FONT_CLASSES.join(", "));

    for (let i = 0; i < icons.length; i++) {
      const icon = icons[i];
      const name = (icon.textContent || "").trim();
      if (STATUS_ICONS.indexOf(name) === -1) continue;

      const row = icon.parentElement;
      if (!row || rows.indexOf(row) !== -1) continue;

      row.setAttribute(ROW_ATTR, "1");
      rows.push(row);
    }

    return rows;
  }

  function ensureNode(row) {
    const existing = row.querySelector(":scope > ." + NODE_CLASS);
    if (existing) return existing;

    const node = document.createElement("span");
    node.className = NODE_CLASS;
    node.title = "Время в звонке";
    node.style.cssText = [
      "display:inline-flex",
      "align-items:center",
      "gap:4px",
      "padding-left:8px",
      "white-space:nowrap",
      "font:500 12px/1 var(--fonts-primary,system-ui,sans-serif)",
      "font-variant-numeric:tabular-nums"
    ].join(";");

    const icon = document.createElement("span");
    icon.className = "material-symbols-outlined";
    icon.setAttribute("aria-hidden", "true");
    icon.style.cssText = "font-size:15px;line-height:1";
    icon.textContent = "timer";

    const text = document.createElement("span");
    text.className = NODE_CLASS + "-text";

    node.appendChild(icon);
    node.appendChild(text);
    row.appendChild(node);

    return node;
  }

  function removeNodes() {
    const nodes = document.querySelectorAll("." + NODE_CLASS);
    for (let i = 0; i < nodes.length; i++) nodes[i].remove();
  }

  function reset() {
    startedAt = 0;
    lastSeen = 0;
    removeNodes();
  }

  /* ---------- тик ---------- */

  function tick() {
    if (!settings.enabled) return;

    const now = Date.now();
    const rows = statusRows();

    if (rows.length > 0) {
      lastSeen = now;
      if (!startedAt) startedAt = now;

      const label = format(now - startedAt);

      for (let i = 0; i < rows.length; i++) {
        const node = ensureNode(rows[i]);
        const text = node.querySelector("." + NODE_CLASS + "-text");
        if (text && text.textContent !== label) text.textContent = label;
      }
    } else if (startedAt && now - lastSeen > 3000) {
      // Панель исчезла — вы вышли из звонка. Небольшая задержка, чтобы
      // не сбрасывать счётчик на коротком перерендере.
      reset();
    }
  }

  function scheduleTick() {
    if (scanTimer) return;
    scanTimer = setTimeout(function () {
      scanTimer = null;
      tick();
    }, 200);
  }

  function start() {
    if (ticker) return;
    tick();
    ticker = setInterval(tick, 1000);

    if (window.__aviaCallTimerObserver) return;
    const observer = new MutationObserver(scheduleTick);
    // documentElement, а не body: плагин может выполниться до появления body.
    observer.observe(document.documentElement, { childList: true, subtree: true });
    window.__aviaCallTimerObserver = observer;
  }

  function stop() {
    if (ticker) {
      clearInterval(ticker);
      ticker = null;
    }
    reset();
  }

  /* ---------- меню ---------- */

  function toast(text) {
    const el = document.createElement("div");
    el.textContent = text;

    Object.assign(el.style, {
      position: "fixed",
      left: "50%",
      bottom: "80px",
      transform: "translateX(-50%)",
      zIndex: "9999999",
      padding: "10px 16px",
      borderRadius: "8px",
      background: "var(--md-sys-color-inverse-surface, #f2f3f5)",
      color: "var(--md-sys-color-inverse-on-surface, #313338)",
      font: "500 13px/1.3 var(--fonts-primary, system-ui, sans-serif)",
      boxShadow: "0 4px 16px rgba(0,0,0,.45)",
      pointerEvents: "none",
      opacity: "0",
      transition: "opacity 150ms ease"
    });

    document.body.appendChild(el);
    requestAnimationFrame(function () { el.style.opacity = "1"; });
    setTimeout(function () {
      el.style.opacity = "0";
      setTimeout(function () { el.remove(); }, 200);
    }, 1600);
  }

  function toggle() {
    settings.enabled = !settings.enabled;
    save();

    if (settings.enabled) {
      start();
      toast("Call Timer включён");
    } else {
      stop();
      toast("Call Timer выключен");
    }
  }

  function registerMenu() {
    if (!window.AviaMenu) return false;

    window.AviaMenu.register({
      id: MENU_ID,
      name: "Call Timer",
      icon: "timer",
      onClick: toggle
    });

    return true;
  }

  if (!registerMenu()) {
    let tries = 0;
    const timer = setInterval(function () {
      if (registerMenu() || ++tries > 60) clearInterval(timer);
    }, 500);
  }

  if (settings.enabled) start();
})();
