import { materialMode } from './preferences.js';
import { createOpticalRenderer } from './optical-renderer.js';
import { createOpticalScene } from './optical-scene.js';

const controllers = new WeakMap();
const glassSelector = '.profile-glass';

function settle(motion, key, target, elapsed, frequency) {
  const gap = motion[key] - target;
  const velocityKey = key + 'Velocity';
  const impulse = motion[velocityKey] + frequency * gap;
  const decay = Math.exp(-frequency * elapsed);
  motion[key] = target + (gap + impulse * elapsed) * decay;
  motion[velocityKey] = (motion[velocityKey] - frequency * impulse * elapsed) * decay;
  if (Math.abs(motion[key] - target) > .002 || Math.abs(motion[velocityKey]) > .025) return true;
  motion[key] = target;
  motion[velocityKey] = 0;
  return false;
}

function sameBackdrop(a, b) {
  return a && a.width === b.width && a.height === b.height && a.scale === b.scale
    && a.theme === b.theme && a.background === b.background && a.dark === b.dark && a.overlay === b.overlay;
}

function installOptics(target, studio = false) {
  const layer = document.createElement('div');
  layer.className = studio ? 'profile-optics studio-optics' : 'profile-optics';
  layer.setAttribute('aria-hidden', 'true');
  const canvas = document.createElement('canvas');
  canvas.className = 'profile-optics-canvas';
  layer.append(canvas);

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const opaque = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)');
  const events = new AbortController();
  const motions = new Map();
  const publicPage = target.id === 'public-profile';
  const fixed = publicPage || studio;
  const selector = studio ? '.studio-bar, .studio-bar-actions > .button, .studio-settings > summary, .home-link' : glassSelector;
  const motionOff = () => reducedMotion.matches || document.documentElement.dataset.motion === 'reduce';
  let renderer;
  let scene;
  let backdrop;
  let settings;
  let content;
  let active;
  let pressed;
  let frame = 0;
  let lastFrame = 0;
  let contextLost = false;

  function schedule() {
    if (!frame) frame = requestAnimationFrame(paint);
  }

  function paint(now) {
    frame = 0;
    if (!settings || !target.isConnected || !content?.isConnected) return;
    if (opaque.matches || contextLost || (!publicPage && materialMode() !== 'glass')) {
      target.removeAttribute('data-optical-ready');
      return;
    }
    if (renderer === undefined) renderer = createOpticalRenderer(canvas);
    if (!renderer) return;

    const bounds = layer.getBoundingClientRect();
    const width = Math.round(fixed ? bounds.width : target.clientWidth);
    const height = Math.round(fixed ? bounds.height : target.clientHeight);
    if (width < 1 || height < 1) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2, 4096 / Math.max(width, height),
      Math.sqrt(2250000 / (width * height)));
    const next = { ...settings, width, height, scale };
    const darkMode = document.documentElement.dataset.theme === 'dark';
    if (studio) {
      next.dark = darkMode;
      next.overlay = next.dark ? 0 : .12;
    }
    if (!sameBackdrop(backdrop, next)) {
      scene = null;
      backdrop = next;
      target.removeAttribute('data-optical-ready');
      canvas.style.width = width + 'px';
      canvas.style.height = height + 'px';
      createOpticalScene(next).then(surface => {
        if (backdrop !== next) return;
        scene = surface;
        if (scene) schedule();
      }).catch(() => {});
      return;
    }
    if (!scene) return;

    const elapsed = Math.min(.064, Math.max(.008, (now - lastFrame) / 1000));
    lastFrame = now;
    let moving = false;
    for (const [node, motion] of motions) {
      if (!node.isConnected) { motions.delete(node); continue; }
      const x = active === node && !motionOff() ? motion.targetX : 0;
      const y = active === node && !motionOff() ? motion.targetY : 0;
      const press = pressed === node && !motionOff() ? 1 : 0;
      const movingX = settle(motion, 'lightX', x, elapsed, 25);
      const movingY = settle(motion, 'lightY', y, elapsed, 25);
      const movingPress = settle(motion, 'press', press, elapsed, press ? 37 : 27);
      if (movingX || movingY || movingPress) moving = true;
      else if (!x && !y && !press && node !== active) motions.delete(node);
    }

    const panels = [];
    for (const node of content.querySelectorAll(selector)) {
      const identity = node.classList.contains('profile-identity');
      if (!studio && !identity && !node.classList.contains('profile-navigation-glass') && target.dataset.buttonStyle !== 'glass') continue;
      const rect = node.getBoundingClientRect();
      const x = rect.left - bounds.left;
      const y = rect.top - bounds.top;
      if (y + rect.height < -12 || y > height + 12) continue;
      const radius = parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0;
      const motion = motions.get(node);
      panels.push({ x, y, width: rect.width, height: rect.height, radius,
        kind: identity || node.classList.contains('studio-bar') ? 'identity' : 'link', tint: node.classList.contains('profile-link') ? settings.accent : undefined, press: motion?.press || 0,
        lightX: motion?.lightX || 0, lightY: motion?.lightY || 0 });
    }
    target.toggleAttribute('data-optical-ready', renderer.draw({ width, height, scale, scene, panels,
      dark: next.dark, darkMode, glass: settings.glass }) === true);
    if (moving) schedule();
  }

  function point(event, down = false) {
    if (!target.hasAttribute('data-optical-ready') || motionOff()) return;
    if (!down && event.pointerType === 'touch') return;
    const node = event.target.closest(selector);
    const eligible = node && (studio || node.matches('.profile-identity, .profile-navigation-glass') || target.dataset.buttonStyle === 'glass');
    active = eligible ? node : null;
    if (!active) { if (motions.size) schedule(); return; }
    const rect = node.getBoundingClientRect();
    const motion = motions.get(node) || { lightX: 0, lightY: 0, press: 0, lightXVelocity: 0, lightYVelocity: 0, pressVelocity: 0 };
    motion.targetX = Math.max(-1, Math.min(1, (event.clientX - rect.left) / rect.width * 2 - 1));
    motion.targetY = Math.max(-1, Math.min(1, (event.clientY - rect.top) / rect.height * 2 - 1));
    if (down) {
      pressed = node;
      motion.press = Math.max(motion.press, .35);
      motion.pressVelocity = 0;
    }
    motions.set(node, motion);
    schedule();
  }

  function release(event) {
    if (!pressed) return;
    pressed = null;
    if (event.pointerType === 'touch') active = null;
    schedule();
  }

  function listen(node, event, listener) {
    node?.addEventListener(event, listener, { passive: true, signal: events.signal });
  }
  listen(target, 'pointermove', point);
  listen(target, 'pointerdown', event => { if (event.isPrimary && event.button === 0) point(event, true); });
  listen(target, 'pointerleave', () => {
    active = null;
    if (motions.size) schedule();
  });
  listen(window, 'pointerup', release);
  listen(window, 'pointercancel', release);
  listen(window, 'blur', () => { if (motions.size) { active = null; pressed = null; schedule(); } });
  listen(target, 'scroll', schedule);
  listen(window, 'scroll', schedule);
  listen(window, 'resize', schedule);
  listen(window, 'linktree:appearance', () => {
    if (studio && backdrop?.dark !== (document.documentElement.dataset.theme === 'dark')) {
      target.removeAttribute('data-optical-ready');
    }
    schedule();
  });
  listen(window.visualViewport, 'resize', schedule);
  listen(opaque, 'change', schedule);
  listen(reducedMotion, 'change', () => {
    motions.clear();
    active = null;
    pressed = null;
    schedule();
  });
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    contextLost = true;
    target.removeAttribute('data-optical-ready');
  }, { signal: events.signal });
  listen(canvas, 'webglcontextrestored', () => {
    renderer = undefined;
    contextLost = false;
    schedule();
  });

  const resize = new ResizeObserver(schedule);
  resize.observe(target);
  resize.observe(layer);
  if (studio) {
    for (const control of target.querySelectorAll(selector)) resize.observe(control);
  }

  return {
    layer,
    update(nextContent, nextSettings) {
      if (content) resize.unobserve(content);
      content = nextContent;
      settings = nextSettings;
      active = null;
      pressed = null;
      motions.clear();
      resize.observe(content);
      schedule();
    },
    destroy() {
      events.abort();
      resize.disconnect();
      cancelAnimationFrame(frame);
      backdrop = null;
      renderer?.destroy();
      layer.remove();
      target.removeAttribute('data-optical-ready');
    },
  };
}

export function updateProfileOptics(target, wall, content, settings) {
  try {
    let optics = controllers.get(target);
    if (!optics) {
      optics = installOptics(target);
      controllers.set(target, optics);
      target.replaceChildren(wall, optics.layer, content);
    } else {
      target.querySelector(':scope > .profile-wall').replaceWith(wall);
      target.querySelector(':scope > .profile-content').replaceWith(content);
    }
    optics.update(content, settings);
  } catch {
    clearProfileOptics(target);
    target.replaceChildren(wall, content);
  }
}

export function clearProfileOptics(target) {
  controllers.get(target)?.destroy();
  controllers.delete(target);
}

export function mountStudioOptics() {
  const studio = document.querySelector('body.studio');
  if (!studio || !window.ResizeObserver) return;
  const optics = installOptics(studio, true);
  studio.prepend(optics.layer);
  optics.update(studio, { theme: 'studio', background: '', glass: .64 });
}
