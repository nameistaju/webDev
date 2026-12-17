interface ResponsiveTabSnapshot {
  readonly url: string;
  readonly title: string;
  readonly html: string;
}

interface TabDevice {
  id: string;
  name: string;
  width: number;
  height: number;
  category: 'mobile' | 'tablet' | 'laptop';
  rotated: boolean;
}

const DEFAULT_DEVICES: readonly TabDevice[] = [
  { id: 'd1', name: 'iPhone 15 Pro', width: 390, height: 844, category: 'mobile', rotated: false },
  { id: 'd2', name: 'iPad Air', width: 768, height: 1024, category: 'tablet', rotated: false },
  {
    id: 'd3',
    name: 'MacBook Air 15"',
    width: 1440,
    height: 900,
    category: 'laptop',
    rotated: false,
  },
];

let devices: TabDevice[] = DEFAULT_DEVICES.map((d) => ({ ...d }));
let snapshot: ResponsiveTabSnapshot | null = null;
let scalePct = 46;
let nextId = 4;

const urlEl = document.getElementById('wis-tab-url');
const canvasEl = document.getElementById('wis-canvas');
const zoomLabelEl = document.getElementById('wis-zoom-label');
const addPresetEl = document.getElementById('wis-add-preset') as HTMLSelectElement | null;

function computeFitScale(): number {
  if (!canvasEl || devices.length === 0) return 46;
  const availW = Math.max(400, canvasEl.clientWidth - 64 - (devices.length - 1) * 32);
  const availH = Math.max(320, canvasEl.clientHeight - 120);
  const totalW = devices.reduce((sum, d) => sum + (d.rotated ? d.height : d.width), 0);
  const maxH = Math.max(...devices.map((d) => (d.rotated ? d.width : d.height)));
  const ratio = Math.min(availW / Math.max(1, totalW), availH / Math.max(1, maxH), 0.95);
  return Math.max(22, Math.min(100, Math.floor(ratio * 100)));
}

function render(): void {
  if (zoomLabelEl) zoomLabelEl.textContent = `${scalePct}%`;
  if (!canvasEl) return;

  if (!snapshot || !snapshot.html) {
    canvasEl.innerHTML =
      '<div class="empty">No active responsive snapshot found.<br/>Open Responsive in Web Inspector Studio on any webpage and click <strong>Full Tab</strong>.</div>';
    return;
  }

  if (devices.length === 0) {
    canvasEl.innerHTML =
      '<div class="empty">No device frames active. Use <strong>+ Add device</strong> or <strong>Reset Trio</strong> above.</div>';
    return;
  }

  canvasEl.innerHTML = '';
  const row = document.createElement('div');
  row.className = 'devices-row';
  const scale = scalePct / 100;

  for (const device of devices) {
    const w = device.rotated ? device.height : device.width;
    const h = device.rotated ? device.width : device.height;
    const scaledW = Math.round(w * scale);
    const scaledH = Math.round(h * scale);

    const wrap = document.createElement('div');
    wrap.className = 'device-wrap';

    const head = document.createElement('div');
    head.className = 'device-head';

    const left = document.createElement('div');
    const titleSpan = document.createElement('span');
    titleSpan.className = 'device-title';
    titleSpan.textContent = device.name;
    const dimsSpan = document.createElement('span');
    dimsSpan.className = 'device-dims';
    dimsSpan.textContent = `${w} × ${h}`;
    left.append(titleSpan, dimsSpan);

    const actions = document.createElement('div');
    actions.className = 'device-actions';

    const rotBtn = document.createElement('button');
    rotBtn.type = 'button';
    rotBtn.textContent = '↻';
    rotBtn.title = 'Rotate device';
    rotBtn.addEventListener('click', () => {
      device.rotated = !device.rotated;
      render();
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.textContent = '✕';
    delBtn.title = 'Remove device';
    delBtn.addEventListener('click', () => {
      devices = devices.filter((d) => d.id !== device.id);
      render();
    });

    actions.append(rotBtn, delBtn);
    head.append(left, actions);

    const bezel = document.createElement('div');
    bezel.className =
      device.category === 'mobile'
        ? 'bezel-mobile'
        : device.category === 'tablet'
          ? 'bezel-tablet'
          : 'bezel-laptop';

    if (device.category === 'mobile') {
      const island = document.createElement('div');
      island.className = 'island';
      bezel.append(island);
    } else if (device.category === 'laptop') {
      const chromeBar = document.createElement('div');
      chromeBar.className = 'laptop-chrome';
      for (const color of ['#ff5f57', '#febc2e', '#28c840']) {
        const dot = document.createElement('span');
        dot.className = 'dot';
        dot.style.background = color;
        chromeBar.append(dot);
      }
      bezel.append(chromeBar);
    }

    const screen = document.createElement('div');
    screen.className = 'screen';
    screen.style.width = `${scaledW}px`;
    screen.style.height = `${scaledH}px`;

    const iframe = document.createElement('iframe');
    iframe.title = `${device.name} (${w}×${h})`;
    iframe.setAttribute('sandbox', 'allow-same-origin');
    iframe.srcdoc = snapshot.html;
    iframe.style.width = `${w}px`;
    iframe.style.height = `${h}px`;
    iframe.style.transform = `scale(${scale})`;

    screen.append(iframe);
    bezel.append(screen);

    if (device.category === 'mobile') {
      const bar = document.createElement('div');
      bar.className = 'home-bar';
      bezel.append(bar);
    }

    wrap.append(head, bezel);
    if (device.category === 'laptop') {
      const base = document.createElement('div');
      base.className = 'laptop-base';
      wrap.append(base);
    }

    row.append(wrap);
  }

  canvasEl.append(row);
}

document.getElementById('wis-zoom-out')?.addEventListener('click', () => {
  scalePct = Math.max(20, scalePct - 8);
  render();
});

document.getElementById('wis-zoom-in')?.addEventListener('click', () => {
  scalePct = Math.min(110, scalePct + 8);
  render();
});

document.getElementById('wis-zoom-fit')?.addEventListener('click', () => {
  scalePct = computeFitScale();
  render();
});

document.getElementById('wis-clear-all')?.addEventListener('click', () => {
  devices = [];
  render();
});

document.getElementById('wis-reset-trio')?.addEventListener('click', () => {
  devices = DEFAULT_DEVICES.map((d) => ({ ...d }));
  scalePct = computeFitScale();
  render();
});

addPresetEl?.addEventListener('change', () => {
  const val = addPresetEl.value;
  if (!val) return;
  const [name, wStr, hStr, cat] = val.split('|');
  const width = Number(wStr);
  const height = Number(hStr);
  if (name && Number.isFinite(width) && Number.isFinite(height)) {
    devices.push({
      id: `d${nextId++}`,
      name,
      width,
      height,
      category: cat === 'mobile' || cat === 'tablet' ? cat : 'laptop',
      rotated: false,
    });
    scalePct = computeFitScale();
    render();
  }
  addPresetEl.value = '';
});

async function bootstrap(): Promise<void> {
  try {
    const response = await chrome.runtime.sendMessage<
      { type: string },
      { ok?: boolean; snapshot?: ResponsiveTabSnapshot | null } | undefined
    >({
      type: 'WIS_GET_RESPONSIVE_SNAPSHOT',
    });
    snapshot = response?.snapshot ?? null;
    if (urlEl) {
      urlEl.textContent = snapshot?.url || 'No snapshot loaded';
    }
    if (snapshot?.title) {
      document.title = `Responsive — ${snapshot.title}`;
    }
    scalePct = computeFitScale();
    render();
  } catch {
    if (urlEl) urlEl.textContent = 'Unable to load snapshot';
    render();
  }
}

void bootstrap();
